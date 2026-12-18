import './startup.mjs?v=1.6.1'
import {normalize,revise,painter,loadFonts,timeline} from './captions.mjs?v=1.5'
import {placement} from './placement.mjs?v=1.3'
import {project} from './manual.mjs?v=1.5'
import {loadTitleFonts,drawTitle} from './titles.mjs?v=1.6.5'
import {plan} from './pace.mjs'

export function autoSegments(clip){
  const {cuts}=plan(clip.levels,clip.duration)
  const segments=[]
  let from=0
  for(const c of cuts){
    if(c.from>from)segments.push([from,c.from])
    from=c.to
  }
  if(clip.duration>from)segments.push([from,clip.duration])
  return segments
}

function gaps(clip){
  const cuts=[]
  let from=0
  for(const [s,e] of clip.segments){
    if(s>from)cuts.push({from,to:s})
    from=e
  }
  if(from<clip.duration)cuts.push({from,to:clip.duration})
  return cuts
}

const $=id=>document.getElementById(id)
export function captions({history,clips,settings,refresh,renderTotals,openSheet,closeSheet,toast}){
  let worker=null,working=null,edit=null,watchdog=null
  const toggle=$('captions'),headline=$('headline')
  toggle.checked=settings.captions
  const enabled=()=>toggle.checked
  const speechCuts=()=>settings.autoCut&&(settings.last||settings.speech)
  const ready=c=>c.status==='ready'&&c.hasAudio&&(enabled()||speechCuts())
  const silent=c=>c.spoken?.length===0&&!c.words?.length
  const burn=c=>enabled()&&c.hasAudio&&!c.omit&&!silent(c)&&(!c.baked||c.overprint)
  const needsWords=c=>(speechCuts()||burn(c))&&!c.bypass
  const missing=c=>ready(c)&&needsWords(c)&&!c.words?.length&&!silent(c)
  const options=()=>({headline:headline.value.trim(),delay:0})
  function display(c){
    const root=document.querySelector('[data-clip="'+c.id+'"]')
    if(!root)return
    const panel=root.querySelector('.cc')
    panel.hidden=!ready(c)
    if(panel.hidden)return
    let status=c.issue||c.message||'Waiting for speech…'
    if(c.words?.length){
      status=(c.keptWords?.length||0)+' words kept'
      if(c.retakes?.length)status+=' · Earlier takes cut'
      if(!c.segments.length)status=c.retakes?.length?'Earlier take removed':'No matching speech in frame'
      else if(c.baked&&!c.overprint)status='Captions already embedded. Use the original to move them.'
      else if(!burn(c))status+=' · Captions off'
      else if(!c.keptWords?.length)status='No captions in this cut. Edit the words.'
    }else if(c.bypass)status='Speech checks skipped'
    else if(silent(c))status='No speech detected'
    if(c.userRemoved)status='Removed on the timeline'
    panel.querySelector('span').textContent=status
    const button=panel.querySelector('button')
    button.hidden=!c.words?.length&&!c.issue&&!c.omit&&!c.spoken
    button.textContent=c.words?.length?'Edit words':'Add words'
    button.onclick=()=>editText(c)
  }
  function reset(){
    clearTimeout(watchdog)
    if(working)working.message=''
    worker?.terminate()
    worker=working=null
  }
  function finish(error,words,spoken){
    if(!working)return
    const target=working
    clearTimeout(watchdog)
    target.message=''
    if(error){
      target.issue=error
      reset()
    }else{
      target.spoken=spoken
      target.original=normalize(words)
      target.words=target.original
      if(!target.words.length)target.issue='No words found. Add text or retry.'
      working=null
    }
    refresh();run()
  }
  function renew(){
    clearTimeout(watchdog)
    watchdog=setTimeout(()=>finish('Captioning timed out. Retry or enter the words.'),150000)
  }
  function run(){
    if(working&&(!clips.includes(working)||!missing(working)))reset()
    if(working){renderTotals();return}
    const c=clips.find(c=>missing(c)&&!c.issue)
    if(!c){reset();renderTotals();return}
    working=c
    c.message='Loading speech model…'
    display(c);renderTotals()
    try{
      if(!worker)worker=new Worker(new URL('./asr/worker.mjs?v=1.3',import.meta.url),{type:'module'})
      const w=worker
      w.onerror=e=>{
        if(w!==worker)return
        console.warn('Caption worker',e.message)
        finish('Could not start captions. Retry or enter the words.')
      }
      w.onmessage=({data})=>{
        if(w!==worker||working!==c)return
        if(data.error){console.warn('Caption model',data.error);finish('Could not caption this clip. Retry or enter the words.');return}
        if(data.words){finish(null,data.words,data.spoken);return}
        if(data.status){
          c.message=data.status+' · '+Math.round(data.progress*100)+'%'
          display(c);renew()
        }
      }
      renew()
      const pcm=c.pcm.slice()
      w.postMessage({pcm},[pcm.buffer])
    }catch(e){finish('Could not start captions. Retry or enter the words.')}
  }
  // Caption corrections stay local to this sheet until Apply. Keep one
  // history step for a continuous timing adjustment or burst of typing.
  const transcript=$('transcript'),delay=$('delay')
  const readDraft=()=>({text:transcript.value,delay:delay.value})
  const prior=[],later=[]
  let lastDraft,gesture='',typed=0
  function syncDraft(){
    lastDraft=readDraft()
    if($('undoWords'))$('undoWords').disabled=!prior.length
    if($('redoWords'))$('redoWords').disabled=!later.length
    const v=+delay.value
    $('delayText').textContent=v?Math.abs(v)+' ms '+(v>0?'later':'earlier'):'As spoken'
  }
  function reviseDraft(e){
    const key=e.target.id,now=performance.now()
    if(key!==gesture||key==='transcript'&&now-typed>700){
      prior.push(lastDraft)
      if(prior.length>100)prior.shift()
    }
    later.length=0
    gesture=key;typed=now
    syncDraft()
  }
  function draftStep(from,to){
    if(!from.length)return
    gesture=''
    to.push(readDraft())
    const state=from.pop()
    transcript.value=state.text
    delay.value=state.delay
    syncDraft()
  }
  if($('undoWords'))$('undoWords').onclick=()=>draftStep(prior,later)
  if($('redoWords'))$('redoWords').onclick=()=>draftStep(later,prior)
  for(const field of [transcript,delay]){
    field.oninput=reviseDraft
    field.onchange=field.onblur=()=>{gesture=''}
  }
  $('wordsSheet').onkeydown=e=>{
    const key=e.key.toLowerCase()
    if(!(e.metaKey||e.ctrlKey)||!['z','y'].includes(key))return
    e.stopPropagation();e.preventDefault()
    if(key==='z'&&!e.shiftKey)draftStep(prior,later)
    else draftStep(later,prior)
  }
  function editText(c){
    edit=c
    $('transcript').value=(c.words||[]).map(w=>w.text).join(' ')
    $('editName').textContent=c.name
    $('retryWords').hidden=!c.issue
    $('editHelp').textContent=c.original?.length?'Correct names, numbers or phrases. The timing follows your edits.':'Paste the spoken words for estimated timing, retry, or skip captions for this clip.'
    if(c.baked&&!c.overprint)$('editHelp').textContent='Existing captions are part of this video. Use the original for moving captions. Adding a second layer leaves both visible.'
    $('skipWords').textContent=c.baked&&!c.overprint?'Add second layer':c.omit?'Enable captions':c.issue?'Keep without speech checks':'Skip this clip’s captions'
    $('delay').value=c.delay||0
    prior.length=later.length=0;gesture=''
    syncDraft()
    openSheet('wordsSheet')
  }
  $('retryWords').onclick=()=>{
    history?.record()
    edit.issue=null;edit.omit=false;edit.bypass=false;edit.spoken=null;edit.manual=false
    closeSheet('wordsSheet');run()
  }
  $('skipWords').onclick=()=>{
    history?.record()
    if(edit.baked&&!edit.overprint){edit.overprint=true;edit.omit=false}
    else {edit.omit=!edit.omit;edit.bypass=edit.omit&&!edit.words?.length}
    closeSheet('wordsSheet');refresh();run()
  }
  $('applyWords').onclick=()=>{
    const next=revise(edit.original||[],$('transcript').value,edit)
    if(!next.length){toast('Enter the words or skip captions for this clip.');return}
    history?.record()
    edit.manual=!edit.original?.length;edit.bypass=false;edit.words=next;edit.delay=+$('delay').value;edit.omit=false;edit.issue=null
    closeSheet('wordsSheet');refresh();run()
  }
  function sync(){
    $('ccHint').textContent=enabled()?'One word at a time, just below your chin':'No new captions on this export'
  }
  toggle.onchange=()=>{
    history?.record()
    settings.captions=enabled()
    sync();refresh();run()
  }
  // The interactive preview and the encoder share one coordinate system.
  // Keep the captions separate from titles for the final MP4 pixel check.
  function compose(list,aspect,model=project(list)){
    let offset=0
    return list.map((clip,index)=>{
      const start=offset
      offset+=clip.segments.reduce((s,[a,b])=>s+b-a,0)
      const cfg=options()
      if(index)cfg.headline=''
      cfg.delay=(clip.delay||0)/1000
      const cuts=gaps(clip),show=burn(clip)
      const source=show?clip.finalWords||[]:[]
      const position=placement(clip.chins,cuts,clip.aspect)
      const kx=Math.min(1,clip.aspect/aspect)||1,ky=Math.min(1,aspect/clip.aspect)||1
      cfg.position=t=>{
        const time=start+t,manual=model.caption(time)
        if(manual&&!manual.auto)return {x:manual.x,y:manual.y}
        const p=position(t),m=model.zoom(time)
        const x=.5+(p.x*m.scale+m.x-.5)*kx,y=.5+(p.y*m.scale+m.y-.5)*ky
        return {x:Math.max(0,Math.min(1,x)),y:Math.max(.06,Math.min(.94,y))}
      }
      const draw=painter(source,cfg,cuts,clip.duration)
      function overlay(ctx,w,h,t){
        const titles=[]
        for(const item of model.titles(start+t)){
          const bounds=drawTitle(ctx,w,h,item,item.progress,item.duration)
          if(bounds)titles.push({...bounds,item})
        }
        return {titles,caption:draw(ctx,w,h,t)}
      }
      return {offset:start,position:cfg.position,expected:show&&(!clip.edits?.some(e=>e.kind==='delete')||!!clip.keptWords?.length),
        words:timeline(source,cuts,clip.duration,cfg.delay),kx,ky,draw,overlay}
    })
  }
  async function output(list,width,height){
    if(list.some(missing))throw Error('Review unfinished captions before exporting.')
    const model=project(list)
    const hasText=options().headline||list.some(burn)
    if(!hasText&&!model.items.some(item=>item.kind==='text'||item.kind==='zoom'))return null
    if(hasText){
      try{await loadFonts()}catch{throw Error('The caption font did not load. Reconnect and try again.')}
    }
    if(model.items.some(item=>item.kind==='text'))await loadTitleFonts()
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)throw Error('Try 720p output to reduce memory use.')
    ctx.imageSmoothingQuality='high'
    const tracks=compose(list,width/height,model)
    if(tracks.some(t=>t.expected&&!t.words.length))throw Error('No captions overlap this cut. Review the words and timing.')
    let index=0
    const paint=sample=>{
      const t=sample.timestamp
      while(index+1<tracks.length&&t>=tracks[index+1].offset-1e-6)index++
      const track=tracks[index],time=Math.max(0,t-track.offset)
      const {x,y,scale}=model.zoom(t)
      const w=track.kx*width,h=track.ky*height
      const sw=sample.displayWidth/scale,sh=sample.displayHeight/scale
      if(w<width||h<height){
        ctx.fillStyle='black'
        ctx.fillRect(0,0,width,height)
      }
      // Decode at source resolution, crop and scale once. The sample handles
      // iPhone rotation. Fit into the same rectangle even for mixed aspect ratios.
      sample.draw(ctx,-x*sw,-y*sh,sw,sh,(width-w)/2,(height-h)/2,w,h)
      track.overlay(ctx,width,height,time)
      return canvas
    }
    paint.tracks=tracks
    paint.release=()=>{canvas.width=canvas.height=0}
    return paint
  }
  return {sync,display,run,compose,output,missing,burn}
}
