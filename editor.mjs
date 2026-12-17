import {normalize,revise,painter,loadFonts,timeline} from './captions.mjs?v=1.3'
import {placement} from './placement.mjs?v=1.3'
import {plan,timeMap} from './pace.mjs'

export function pinehurst(clip){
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
export function captions({clips,settings,refresh,renderTotals,openSheet,closeSheet,toast}){
  let worker=null,working=null,edit=null,watchdog=null
  const toggle=$('captions'),headline=$('headline')
  toggle.checked=settings.captions
  const enabled=()=>toggle.checked
  const ready=c=>c.status==='ready'&&c.hasAudio&&(enabled()||settings.last||settings.speech)
  const burn=c=>enabled()&&c.hasAudio&&!c.omit&&(!c.baked||c.overprint)
  const needsWords=c=>(settings.last||settings.speech||burn(c))&&!c.bypass
  const missing=c=>ready(c)&&needsWords(c)&&!c.words?.length&&!(settings.speech&&c.spoken?.length===0)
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
    else if(c.spoken?.length===0&&settings.speech)status='No speech detected'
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
  function editText(c){
    edit=c
    $('transcript').value=(c.words||[]).map(w=>w.text).join(' ')
    $('editName').textContent=c.name
    $('retryWords').hidden=!c.issue
    $('editHelp').textContent=c.original?.length?'Correct names, numbers or phrases. The timing follows your edits.':'Paste the spoken words for estimated timing, retry, or skip captions for this clip.'
    if(c.baked&&!c.overprint)$('editHelp').textContent='Existing captions are part of this video. Use the original for moving captions. Adding a second layer leaves both visible.'
    $('skipWords').textContent=c.baked&&!c.overprint?'Add second layer':c.omit?'Enable captions':c.issue?'Keep without speech checks':'Skip this clip’s captions'
    $('delay').value=c.delay||0
    $('delay').oninput()
    openSheet('wordsSheet')
  }
  $('delay').oninput=()=>{
    const v=+$('delay').value
    $('delayText').textContent=v?Math.abs(v)+' ms '+(v>0?'later':'earlier'):'As spoken'
  }
  $('retryWords').onclick=()=>{
    edit.issue=null;edit.omit=false;edit.bypass=false;edit.spoken=null;edit.manual=false
    closeSheet('wordsSheet');run()
  }
  $('skipWords').onclick=()=>{
    if(edit.baked&&!edit.overprint){edit.overprint=true;edit.omit=false}
    else {edit.omit=!edit.omit;edit.bypass=edit.omit&&!edit.words?.length}
    closeSheet('wordsSheet');refresh();run()
  }
  $('applyWords').onclick=()=>{
    const next=revise(edit.original||[],$('transcript').value,edit)
    if(!next.length){toast('Enter the words or skip captions for this clip.');return}
    edit.manual=!edit.original?.length;edit.bypass=false;edit.words=next;edit.delay=+$('delay').value;edit.omit=false;edit.issue=null
    closeSheet('wordsSheet');refresh();run()
  }
  toggle.onchange=()=>{
    settings.captions=enabled()
    $('ccHint').textContent=enabled()?'One word at a time, just below your chin':'No new captions on this export'
    refresh();run()
  }
  function makeTrack(clip,index,trim=true,aspect=clip.aspect||9/16){
    const cfg=options()
    if(index)cfg.headline=''
    cfg.delay=(clip.delay||0)/1000
    const cuts=trim?gaps(clip):[]
    const show=burn(clip)
    const source=show?(trim?clip.finalWords:clip.words)||[]:[]
    const position=placement(clip.chins,cuts,clip.aspect)
    // Reproject into the same contain rectangle used for mixed orientations.
    const kx=Math.min(1,clip.aspect/aspect)||1,ky=Math.min(1,aspect/clip.aspect)||1
    cfg.position=t=>{
      const p=position(t)
      return {x:.5+(p.x-.5)*kx,y:.5+(p.y-.5)*ky}
    }
    return {position:cfg.position,expected:show,words:timeline(source,cuts,clip.duration,cfg.delay),
      draw:painter(source,cfg,cuts,clip.duration)}
  }
  function preview(c){
    const v=$('previewVideo'),canvas=$('capLayer'),ctx=canvas.getContext('2d')
    const map=timeMap(gaps(c))
    let last=null,skip,draw,cache
    loadFonts().then(()=>last=null).catch(()=>toast('Caption font unavailable. Try again online.'))
    return ()=>{
      if(!v.videoWidth||!v.clientHeight)return
      const s=Math.min(v.clientWidth/v.videoWidth,v.clientHeight/v.videoHeight)
      const width=Math.round(s*v.videoWidth),height=Math.round(s*v.videoHeight)
      const key=[width,height,$('skipCuts').checked,c.words?.length].join(',')
      if(cache!==key){
        skip=$('skipCuts').checked
        draw=makeTrack(c,clips.filter(x=>x.status==='ready'&&x.segments.length).indexOf(c),skip).draw
        canvas.width=width*2;canvas.height=height*2
        canvas.style.width=width+'px';canvas.style.height=height+'px'
        cache=key;last=null
      }
      const time=v.currentTime
      if(last===time)return
      last=time;ctx.clearRect(0,0,canvas.width,canvas.height)
      draw(ctx,canvas.width,canvas.height,skip?map(time):time)
    }
  }
  async function output(list,width,height){
    if(list.some(missing))throw Error('Review unfinished captions before exporting.')
    if(!options().headline&&!list.some(burn))return null
    try{await loadFonts()}catch{throw Error('The caption font did not load. Reconnect and try again.')}
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)throw Error('Try 720p output to reduce memory use.')
    const tracks=[]
    let offset=0
    for(let i=0;i<list.length;i++){
      const clip=list[i]
      const track=makeTrack(clip,i,true,width/height)
      if(track.expected&&!track.words.length)throw Error('No captions overlap this cut. Review the words and timing.')
      tracks.push({offset,...track})
      offset+=clip.segments.reduce((s,[a,b])=>s+b-a,0)
    }
    let index=0
    const paint=sample=>{
      const t=sample.timestamp
      while(index+1<tracks.length&&t>=tracks[index+1].offset-1e-6)index++
      sample.draw(ctx,0,0,width,height)
      tracks[index].draw(ctx,width,height,Math.max(0,t-tracks[index].offset))
      return canvas
    }
    paint.tracks=tracks
    paint.release=()=>{canvas.width=canvas.height=0}
    return paint
  }
  return {display,run,preview,output,missing,burn}
}
