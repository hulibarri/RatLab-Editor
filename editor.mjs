import {normalize,revise,painter,loadFonts} from './captions.mjs'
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
export function captions({clips,settings,store,renderTotals,openSheet,closeSheet,toast}){
  let worker=null,working=null,edit=null,watchdog=null
  const toggle=$('captions'),headline=$('headline')
  toggle.checked=settings.captions
  const enabled=()=>toggle.checked
  const ready=c=>enabled()&&c.status==='ready'&&c.hasAudio&&c.segments.length>0
  const missing=c=>ready(c)&&!c.words?.length&&!c.omit
  const options=()=>({headline:headline.value.trim(),position:.85,delay:0})
  function display(c){
    const root=document.querySelector('[data-clip="'+c.id+'"]')
    if(!root)return
    const panel=root.querySelector('.cc')
    panel.hidden=!ready(c)
    if(panel.hidden)return
    let status=c.omit?'Captions off for this clip':c.words?.length?c.words.length+' words · Check the text':c.issue||c.message||'Waiting for captions…'
    panel.querySelector('span').textContent=status
    const button=panel.querySelector('button')
    button.hidden=!c.words?.length&&!c.issue&&!c.omit
    button.textContent=c.words?.length?'Edit words':'Add words'
    button.onclick=()=>editText(c)
  }
  function reset(){
    clearTimeout(watchdog)
    if(working)working.message=''
    worker?.terminate()
    worker=working=null
  }
  function finish(error,words){
    if(!working)return
    const target=working
    clearTimeout(watchdog)
    target.message=''
    if(error){
      target.issue=error
      reset()
    }else{
      target.original=normalize(words)
      target.words=target.original
      if(!target.words.length)target.issue='No words found. Add text or skip this clip.'
      working=null
    }
    display(target);run()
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
      if(!worker)worker=new Worker(new URL('./asr/worker.mjs',import.meta.url),{type:'module'})
      const w=worker
      w.onerror=e=>{
        if(w!==worker)return
        console.warn('Caption worker',e.message)
        finish('Could not start captions. Retry or enter the words.')
      }
      w.onmessage=({data})=>{
        if(w!==worker||working!==c)return
        if(data.error){console.warn('Caption model',data.error);finish('Could not caption this clip. Retry or enter the words.');return}
        if(data.words){finish(null,data.words);return}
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
    $('skipWords').textContent=c.omit?'Enable captions':'Skip this clip’s captions'
    $('delay').value=c.delay||0
    $('delay').oninput()
    openSheet('wordsSheet')
  }
  $('delay').oninput=()=>{
    const v=+$('delay').value
    $('delayText').textContent=v?Math.abs(v)+' ms '+(v>0?'later':'earlier'):'As spoken'
  }
  $('retryWords').onclick=()=>{
    edit.issue=null;edit.omit=false
    closeSheet('wordsSheet');run()
  }
  $('skipWords').onclick=()=>{
    edit.omit=!edit.omit
    closeSheet('wordsSheet');display(edit);run()
  }
  $('applyWords').onclick=()=>{
    const next=revise(edit.original||[],$('transcript').value,edit)
    if(!next.length){toast('Enter the words or skip captions for this clip.');return}
    edit.words=next;edit.delay=+$('delay').value;edit.omit=false;edit.issue=null
    closeSheet('wordsSheet');display(edit);run()
  }
  toggle.onchange=()=>{
    settings.captions=enabled();store.set('settings',settings)
    $('ccHint').textContent=enabled()?'English · One word at a time':'Export without spoken captions'
    for(const c of clips)display(c)
    run()
  }
  if(!enabled())$('ccHint').textContent='Export without spoken captions'
  function paint(clip,index,trim=true){
    const cfg=options()
    if(index)cfg.headline=''
    cfg.delay=(clip.delay||0)/1000
    const cuts=trim?gaps(clip):[]
    return painter(enabled()&&!clip.omit?clip.words||[]:[],cfg,cuts,clip.duration)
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
        draw=paint(c,clips.filter(x=>x.status==='ready'&&x.segments.length).indexOf(c),skip)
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
    if(!options().headline&&!list.some(c=>enabled()&&c.words?.length&&!c.omit))return null
    try{await loadFonts()}catch{throw Error('The caption font did not load. Reconnect and try again.')}
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)throw Error('Try 720p output to reduce memory use.')
    const tracks=[]
    let offset=0
    for(let i=0;i<list.length;i++){
      const clip=list[i]
      tracks.push({offset,draw:paint(clip,i)})
      offset+=clip.segments.reduce((s,[a,b])=>s+b-a,0)
    }
    let index=0
    return sample=>{
      const t=sample.timestamp
      while(index+1<tracks.length&&t>=tracks[index+1].offset-1e-6)index++
      sample.draw(ctx,0,0,width,height)
      tracks[index].draw(ctx,width,height,Math.max(0,t-tracks[index].offset))
      return canvas
    }
  }
  return {display,run,preview,output,missing}
}
