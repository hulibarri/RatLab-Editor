import {project,addRange,removeItem,split,zoomAt} from './manual.mjs?v=1.5'
import {styles,fonts,animations,loadTitleFonts,drawTitle} from './titles.mjs?v=1.6.5'
import {waveform} from './wave.mjs?v=1.6.8'
import {playbackCache} from './playback.mjs?v=1.6.4'
import {runAt} from './projection.mjs?v=1.6.4'

const $=id=>document.getElementById(id)
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const sec=t=>t.toFixed(2)
const button=(s,fn)=>{
  const el=document.createElement('button')
  el.type='button';el.textContent=s;el.onclick=fn
  return el
}
function pressed(b,on){
  if(b.getAttribute('aria-pressed')!==String(on))b.setAttribute('aria-pressed',String(on))
}
const label=item=>item.kind==='caption'?(item.auto?'Follow chin':'Caption position'):
  item.kind==='text'?item.text:(item.ramp?'Slow zoom':'Fixed zoom')+' · '+item.scale.toFixed(2)+'×'

export function studio({encode,history,clips,cc,refresh,toast,openSheet,closeSheet,outputSize}){
  if(!history||!encode||!$('moreDetail')){
    return {open:()=>toast('Open the current editor in a new tab.'),reset(){},prepare(){},suspend(){}}
  }
  const modal=$('studio'),v=$('footage'),canvas=$('graphics'),ctx=canvas.getContext('2d')
  const timeField=$('gotoTime'),screen=$('screen'),frame=$('picture')
  // A single preview decoder keeps memory down on mobile. Hold its last
  // picture while the next file opens. This never enters the encoder.
  const hold=document.createElement('canvas')
  hold.style.cssText='position:absolute;inset:0;width:100%;height:100%;background:black;pointer-events:none'
  hold.hidden=true
  frame.append(hold)
  function releaseFrame(){
    if(hold.hidden)return
    hold.hidden=true;hold.width=hold.height=0
  }
  function holdFrame(){
    if(!activeClip||v.readyState<2||v.seeking||!v.videoWidth||!canvas.width||!canvas.height)return
    try{
      const clipAspect=activeClip.aspect||v.videoWidth/v.videoHeight
      const m=view.zoom(frameTime(time))
      hold.width=canvas.width;hold.height=canvas.height
      const w=hold.width*Math.min(1,clipAspect/aspect),h=hold.height*Math.min(1,aspect/clipAspect)
      const c=hold.getContext('2d')
      const sw=v.videoWidth/m.scale,sh=v.videoHeight/m.scale
      c.drawImage(v,-m.x*sw,-m.y*sh,sw,sh,(hold.width-w)/2,(hold.height-h)/2,w,h)
      c.drawImage(canvas,0,0)
      hold.hidden=false
    }catch{releaseFrame()}
  }
  function reveal(){
    if(!openNow||v.currentSrc!==sourceUrl||v.readyState<2||v.seeking)return
    releaseFrame()
  }
  // The native decoder can take longer than one touch event to seek.
  // Keep the latest target instead of restarting it for every pixel.
  let pendingScrub=null
  function finishScrub(){
    const pending=pendingScrub
    pendingScrub=null
    if(pending&&openNow&&sourceUrl===pending.url&&Math.abs(v.currentTime-pending.target)>.0005)
      v.currentTime=pending.target
  }
  v.onseeked=()=>{finishScrub();reveal()}
  v.onloadeddata=v.onplaying=v.oncanplay=reveal
  let list,model,tracks,aspect,part,activeClip,playing=false,openNow=false
  let time=0,a=null,b=null,draft=null,mode='',drag=null,hits={},raf=0,stopAt=0
  const pair=()=>a!==null&&b!==null
  // A missing mark stays visibly unset. Tools preview from the beginning
  // or to the end in that case. A destructive trim always needs both.
  const startTime=()=>a??0
  const endTime=()=>b??model.duration
  const span=()=>endTime()-startTime()
  const active=t=>draft&&t>=startTime()-1e-7&&t<endTime()-1e-7
  // A draft is visible on the canvas without mutating the saved instructions.
  const view={
    zoom:t=>active(t)&&draft.kind==='zoom'?zoomAt(draft,(t-startTime())/span()):model.zoom(t,draft?.id),
    caption:t=>active(t)&&draft.kind==='caption'?draft:model.caption(t,draft?.id),
    titles(t){
      const visible=model.titles(t,draft?.id)
      if(active(t)&&draft.kind==='text'){
        visible.push({...draft,text:draft.text||'Your text',duration:span(),
          progress:playing?(t-startTime())/span():sampleProgress})
      }
      return visible
    }
  }
  let sourceUrl=null,joined=false,mapped=null,magnification=1,preparing=false
  const cache=playbackCache({encode,changed(job){
    status(job)
    // Do not interrupt native playback when a background copy finishes.
    // The next seek, gap or press of Play adopts the new file.
    if(!preparing&&!job.busy&&openNow&&model&&!playing){
      if(job.error)console.warn('Continuous preview unavailable',job.error)
      if((job.url||part?.clip.url)!==sourceUrl)position(time,true)
    }
  }})
  function status(job=cache.job){
    const hint=$('waveHint')
    const joining=job?.busy&&!job.url
    const mappedCuts=job?.runs?.length>1
    const preparingText=job?.compact?'Smaller preview':'Joining clips'
    const tip=job?.url?'Hold to scrub':magnification>1?'Hold to scrub · Swipe to pan':'Hold to scrub · Pinch to zoom'
    hint.dataset.state=joining?'busy':job?.error?'error':job?.url?'joined':''
    hint.textContent=joining?'Play now · '+preparingText+' '+job.progress+'%':job?.error?'Original playback · cuts may pause':tip
    if(job?.url){
      const label=document.createElement('strong')
      label.textContent=mappedCuts?'Quick preview':'Joined preview'
      hint.prepend(label)
    }
    if(joining)$('editCaption').textContent=preparingText+' · '+job.progress+'%. You can play and edit now.'
    else if(!$('editMovie').disabled)$('editCaption').textContent=job?.error?'Using originals. Playback may pause at cuts.':
      'Mark two points to cut, zoom or add text. Drag captions to move them.'
  }
  function prepare(kept){
    preparing=true
    try{
      const job=cache.prepare(kept)
      if(!clips.length){time=0;a=b=null;wave.fit()}
      status(job)
    }finally{preparing=false}
  }
  const cutActions=$('cutActions')
  let cutTime=null,cutFocus=null
  const wave=waveform($('wave'),{seek:t=>seek(t,true),mark,unmark,onCut:cutActions?chooseCut:null,onZoom(scale,limit){
    magnification=scale
    $('detailValue').value=Number(scale.toFixed(scale<10?1:0))+'×'
    $('fitWave').disabled=$('lessDetail').disabled=scale<=1
    $('moreDetail').disabled=scale>=limit
    status()
  }})
  $('lessDetail').onclick=()=>wave.zoomBy(.5)
  $('moreDetail').onclick=()=>wave.zoomBy(2)
  $('fitWave').onclick=()=>wave.fit()
  // While a tool is open, each gesture is reversible. Apply commits all
  // its changes as one project operation, so Cancel leaves no stray steps.
  const past=[],future=[]
  let opening=null,group='',lastInput=0
  function snapshot(){return {time,a,b}}
  function draftState(){return {...snapshot(),draft:draft&&{...draft}}}
  function endTool(){
    past.length=future.length=0
    opening=null;group=''
  }
  function updateHistory(){
    $('undo').disabled=!past.length&&!history.canUndo()
    $('redo').disabled=!future.length&&(!!draft||!history.canRedo())
  }
  function restore(state,editable=true){
    endTool()
    drag=draft=null
    ;({time,a,b}=state)
    if(!openNow)return
    pause()
    if(!editable||!build()){close();return}
    panel('')
    seek(time)
  }
  history.register({snapshot,restore,update:updateHistory})
  function remember(before=draftState(),key=''){
    if(!opening){history.record();return}
    const now=performance.now()
    // One undo per slider gesture or short burst of typing.
    if(!key||key!==group||(key==='words'&&now-lastInput>700)){
      past.push(before)
      if(past.length>100)past.splice(1,1)
    }
    group=key;lastInput=now
    future.length=0
    updateHistory()
  }
  function step(back){
    if(drag)return
    pause()
    const [from,to]=back?[past,future]:[future,past]
    if(!from.length){
      if(!back&&draft)return
      if(back)history.undo()
      else history.redo()
      return
    }
    group=''
    to.push(draftState())
    const state=from.pop()
    ;({time,a,b,draft}=state)
    if(draft?.kind==='text')$('titleWords').value=draft.text
    $('applyEdit').disabled=false
    if(mode!==(draft?.kind||''))panel(draft?.kind||'')
    else controls()
    seek(time)
    updateProps()
    if(mode==='text'){
      if(state.a!==to.at(-1).a||state.b!==to.at(-1).b)setTextTiming(true)
      revealChoice()
    }
  }
  function rememberSelection(){
    if(draft)remember()
    else{endTool();history.record()}
  }
  function reset(){
    if(!clips.some(c=>c.edits?.length))return
    endTool();history.record()
    for(const c of clips)c.edits=[]
    a=b=null;time=0
    refresh()
    toast('Manual edits cleared. Undo in Edit video to restore.')
  }
  function build(){
    list=clips.filter(c=>c.status==='ready'&&c.segments.length)
    model=project(list)
    if(!list.length)return false
    const [w,h]=outputSize(list[0])
    aspect=w/h
    tracks=cc.compose(list,aspect,view)
    $('totalSec').textContent='/ '+sec(model.duration)+'s'
    if(a!=null)a=clamp(a,0,model.duration)
    if(b!=null)b=clamp(b,0,model.duration)
    if(pair()&&b-a<.045)a=b=null
    resize()
    return true
  }
  function rebuild(t,refreshed=false){
    if(!refreshed)refresh()
    if(!build()){
      close();toast('No footage left. Reset timeline edits to restore.')
      return
    }
    seek(t)
    controls()
  }
  function open(clip){
    if(openNow)return
    if(!build())return
    openSheet('studio')
    for(const el of document.querySelectorAll('body>.wrap,body>.dock'))el.inert=true
    openNow=true
    modal.querySelector('.desk').scrollTop=0
    panel('')
    a=b=null
    resize()
    seek(clip?model.toTime(clip,clip.segments[0][0])??0:time)
    controls()
    loadTitleFonts().then(()=>{if(openNow){if(mode==='text')gallery();draw()}}).catch(e=>toast(e.message))
    if(clip)play()
    $('finishEdit').focus({preventScroll:true})
  }
  function close(){
    dismissCut()
    wave.cancelGesture()
    pendingScrub=null
    pause()
    endTool()
    stopGallery()
    openNow=false;drag=null;activeClip=null;part=null;sourceUrl=null;joined=false;mapped=null
    cancelAnimationFrame(raf)
    releaseFrame()
    v.removeAttribute('src');v.load()
    closeSheet('studio')
    for(const el of document.querySelectorAll('body>.wrap,body>.dock'))el.inert=false
    modal.querySelector('.desk').scrollTop=0
    $('editMovie').focus({preventScroll:true})
  }
  function resize(){
    if(!openNow||!screen.clientHeight)return
    const w=Math.min(screen.clientWidth,screen.clientHeight*aspect)
    frame.style.width=w+'px';frame.style.height=w/aspect+'px'
    const res=Math.min(1200,Math.round(w*Math.min(3,window.devicePixelRatio||2)*1.5))
    if(res>0&&(canvas.width!==res||canvas.height!==Math.round(res/aspect))){
      canvas.width=res;canvas.height=Math.round(res/aspect)
      draw()
    }
  }
  new ResizeObserver(resize).observe(screen)
  function draw(){
    if(!openNow||!part||!tracks[part.index])return
    const track=tracks[part.index],t=frameTime(time)
    const m=view.zoom(t)
    v.style.transform='translate('+m.x*100+'%,'+m.y*100+'%) scale('+m.scale+')'
    const w=canvas.width,h=canvas.height
    ctx.clearRect(0,0,w,h)
    hits=track.overlay(ctx,w,h,Math.max(0,t-track.offset))
    const box=mode==='caption'?hits.caption:mode==='text'?hits.titles.at(-1):null
    if(box&&!playing&&active(t)){
      ctx.save()
      ctx.strokeStyle='#fff3d0';ctx.lineWidth=Math.max(1,w*.004)
      ctx.setLineDash([w*.018,w*.01])
      ctx.strokeRect((box.x-box.width/2-.014)*w,(box.y-box.height/2)*h, (box.width+.028)*w,box.height*h)
      ctx.restore()
    }
  }
  function frameTime(t){
    // B is exclusive. Show the last selected frame at that boundary.
    const end=(draft||pair())&&b!==null&&Math.abs(t-b)<.0001&&!playing?b:model.duration
    return Math.max(0,Math.min(t,end-.0002))
  }
  function position(t,force,scrubbing=false){
    const target=clamp(t,0,model.duration)
    const next=model.at(frameTime(target))
    // Pin the native clock for the duration of a continuous run, including
    // all the automatic cuts that have already been joined.
    const preview=force?cache.job?.url:joined?sourceUrl:null
    if(force)mapped=preview?runAt(cache.job.runs,frameTime(target)):null
    const url=preview||next.clip.url
    if(url!==sourceUrl)holdFrame()
    const switched=activeClip!==next.clip
    time=target
    part=next
    activeClip=part.clip
    joined=!!preview
    if(url!==sourceUrl){
      pendingScrub=null
      sourceUrl=url;v.src=url
      force=true
    }
    if(switched||force){
      const track=tracks[part.index]
      $('matte').style.width=track.kx*100+'%'
      $('matte').style.height=track.ky*100+'%'
    }
    if(force){
      if(scrubbing&&v.seeking&&v.currentSrc===sourceUrl){
        pendingScrub={url:sourceUrl,target:videoTime()}
      }else{
        pendingScrub=null
        v.currentTime=videoTime()
      }
    }
    if(document.activeElement!==timeField)timeField.value=sec(time)
    wave.update(model,time,a,b,playing);draw()
  }
  function videoTime(){
    if(mapped)return clamp(mapped.from+frameTime(time)-mapped.start,mapped.from,mapped.to-.0002)
    return joined?Math.max(0,Math.min(frameTime(time),model.duration-.001)):
      Math.max(part.from,Math.min(part.source,part.to-.001))
  }
  function seek(t,scrubbing=false){
    dismissCut()
    pause()
    position(t,true,scrubbing)
  }
  function playerIcon(){
    $('run').setAttribute('aria-label',playing?'Pause':'Play')
    $('playIcon').setAttribute('d',playing?'M6 5h4v14H6zM14 5h4v14h-4z':'m7 4 13 8-13 8Z')
  }
  function pause(){
    stopSample()
    playing=false
    cancelAnimationFrame(raf)
    if(!v.paused)v.pause()
    playerIcon()
  }
  function resume(){
    const url=sourceUrl
    v.play().catch(e=>{
      if(playing&&sourceUrl===url&&e.name!=='AbortError'){
        pause()
        if(joined&&e.name==='NotSupportedError'&&cache.job?.url===url){cache.fail(e);return}
        toast('Tap Play to resume this clip.')
      }
    })
  }
  // Throttled tabs sometimes deliver fewer animation frames than media
  // events. Keep the live words, playhead and selection end on video time.
  let lastTick=0
  function advance(){
    if(!openNow||!playing||v.seeking||v.readyState<2)return
    lastTick=performance.now()
    const raw=v.currentTime
    // A remuxed file already has the edited timeline's timestamps.
    if(joined&&!mapped){
      if(raw>=stopAt-.003||v.ended)seek(stopAt)
      else position(raw,false)
      return
    }
    // Until the new file is ready, use only the surviving parts of the old
    // one. Crossing an existing joined cut requires no seek or source swap.
    const run=mapped||part
    const next=run.start+Math.max(0,raw-run.from)
    if(stopAt<=run.end+.00001&&(next>=stopAt-.003||v.ended)){
      seek(stopAt);return
    }
    if(raw>=run.to-1e-6||v.ended){
      const old=sourceUrl
      position(run.end,true)
      if(old!==sourceUrl||v.paused)resume()
    }else position(Math.min(next,run.end-.00001),false)
  }
  v.ontimeupdate=()=>{if(performance.now()-lastTick>70)advance()}
  function tick(){
    if(!openNow||!playing)return
    advance()
    if(playing)raf=requestAnimationFrame(tick)
  }
  function play(){
    dismissCut()
    if(playing){pause();draw();return}
    stopAt=draft?endTime():model.duration
    if(draft&&(time<startTime()||time>=stopAt-.04))seek(startTime())
    if(time>=stopAt-.01)seek(draft?startTime():0)
    if(cache.job?.url&&sourceUrl!==cache.job.url)position(time,true)
    finishScrub()
    stopSample()
    playing=true;playerIcon();resume()
    raf=requestAnimationFrame(tick)
  }
  v.onloadedmetadata=()=>{
    if(!openNow||!part||v.currentSrc!==sourceUrl)return
    if((!playing||time>0&&v.currentTime===0)&&Math.abs(v.currentTime-videoTime())>.08)v.currentTime=videoTime()
  }
  v.onerror=()=>{
    if(!openNow||v.currentSrc!==sourceUrl)return
    releaseFrame();pause()
    if(joined){
      if(cache.job?.url===sourceUrl)cache.fail(new Error('Cannot play preview codec'))
      return
    }
    toast('Could not preview this video in the browser.')
  }
  $('run').onclick=play
  $('startEdge').onclick=()=>seek(0)
  $('endEdge').onclick=()=>seek(model.duration)
  $('earlier').onclick=()=>seek(time-.05)
  $('later').onclick=()=>seek(time+.05)
  timeField.onfocus=()=>{pause();timeField.select()}
  timeField.onchange=()=>{
    const t=Number(timeField.value.trim().replace(',','.'))
    if(Number.isFinite(t))seek(t)
    timeField.value=sec(time)
  }
  timeField.onkeydown=e=>{if(e.key==='Enter')timeField.blur()}
  function section(here=time){
    const marks=model.boundaries
    const right=marks.findIndex(t=>t>here+.0001)
    const k=right>0?right:marks.length-1
    return [marks[k-1],marks[k]]
  }
  // Preview the cut immediately. Only assigning a flag should add an undo
  // step. Never read the rounded time label back into the selection.
  function dismissCut(){
    if(cutTime===null)return
    cutTime=null
    cutActions.hidden=true
    $('markControls').hidden=false
    cutFocus?.focus({preventScroll:true})
    cutFocus=null
  }
  function chooseCut({time:t,kind},keyboard=false){
    seek(t)
    cutTime=t
    const join=kind==='boundary'&&model.parts.some((p,i)=>i>0&&
      Math.abs(p.start-t)<1e-7&&p.clip!==model.parts[i-1].clip)
    $('cutKind').textContent=kind==='auto'?'Auto cut':join?'Clip join':'Manual cut'
    $('cutTime').textContent=sec(t)+'s'
    for(const [side,point] of [['a',a],['b',b]]){
      const letter=side.toUpperCase(),btn=$('cut'+letter)
      const same=point!==null&&Math.abs(point-t)<1e-7
      btn.textContent=(same?'Clear ':'Set ')+letter
      // Reject a reversed or too short range instead of silently moving
      // the requested cut or discarding its other endpoint.
      btn.disabled=!same&&(side==='a'?(b??model.duration)-t:t-(a??0))<.05-1e-7
      btn.onclick=()=>{
        if(cutTime!==t)return
        if(same)unmark(side)
        else mark(side,t)
      }
    }
    $('markControls').hidden=true
    cutActions.hidden=false
    if(keyboard){
      cutFocus=document.activeElement
      cutActions.querySelector('button:enabled').focus({preventScroll:true})
    }
  }
  if(cutActions){
    $('closeCut').onclick=dismissCut
    modal.addEventListener('pointerdown',e=>{
      if(cutTime!==null&&!cutActions.contains(e.target))dismissCut()
    },true)
  }
  function mark(side,t,first=true){
    const left=side==='a'
    const value=left?clamp(t,0,Math.max(0,(b??model.duration)-.05)):
      clamp(t,(a??0)+.05,model.duration)
    if(first)rememberSelection()
    if(left)a=value
    else b=value
    seek(value)
    controls()
    if(draft)updateProps()
  }
  function unmark(side){
    const clearA=side!=='b',clearB=side!=='a'
    if(!(clearA&&a!==null||clearB&&b!==null))return
    rememberSelection()
    if(clearA)a=null
    if(clearB)b=null
    seek(time)
    controls()
    if(draft)updateProps()
  }
  function toggleMark(side){
    const left=side==='a'
    if((left?a:b)!==null)return unmark(side)
    // Placing a new flag on the wrong side must never erase its partner.
    if(left&&b!==null&&time>=b)return toast('Move before B to set A.')
    if(!left&&a!==null&&time<=a)return toast('Move after A to set B.')
    mark(side,time)
  }
  $('markA').onclick=()=>toggleMark('a')
  $('markB').onclick=()=>toggleMark('b')
  $('clearMarks').onclick=()=>unmark('both')
  $('undo').onclick=()=>step(true)
  $('redo').onclick=()=>step(false)
  function controls(){
    const selected=pair()
    for(const [id,t,name] of [['markA',a,'Start'],['markB',b,'End']]){
      const btn=$(id),letter=id.slice(-1)
      btn.classList.toggle('on',t!==null)
      pressed(btn,t!==null)
      btn.querySelector('span').textContent=t===null?name:sec(t)
      btn.setAttribute('aria-label',t===null?letter+' '+name:'Clear '+letter+' at '+sec(t)+' seconds')
      btn.title=t===null?'Set '+letter:'Clear '+letter
    }
    updateHistory()
    $('clearMarks').disabled=a===null&&b===null
    $('splitHere').disabled=!!mode
    $('trimOut').disabled=!selected||model.duration-(b-a)<.05
    $('captionTool').disabled=!tracks.some(t=>t.words.length)
    $('showLayers').hidden=!model.items.length
    $('showLayers').textContent='Edits ('+model.items.length+')'
    $('instructions').textContent=selected?sec(b-a)+'s selected. Tap a flag to clear it or drag to move it.':
      a!==null?'Tap B to set the end. Tap A again to clear it.':
      b!==null?'Tap A to set the start. Tap B again to clear it.':
      model.parts.length>1||model.boundaries.length>2?
        'Tap a triangle or line to set A or B. Hold and slide to scrub.':
        'Hold and slide to scrub. Tap A and B to select a section.'
    const row=$('sections')
    row.hidden=model.boundaries.length<=2
    if(!row.hidden){
      const pos=row.scrollLeft
      row.replaceChildren()
      model.boundaries.slice(1).forEach((end,i)=>{
        const start=model.boundaries[i]
        const el=button('Part '+(i+1)+' · '+sec(end-start)+'s',()=>{
          if(a!==start||b!==end)rememberSelection()
          a=start;b=end;seek(a);controls()
        })
        pressed(el,selected&&Math.abs(a-start)<.001&&Math.abs(b-end)<.001)
        row.append(el)
      })
      row.scrollLeft=pos
    }
    wave.update(model,time,a,b,playing)
  }
  $('splitHere').onclick=()=>{
    pause()
    const prev=history.capture(),[left]=section()
    if(!split(model,time))return toast('Move at least 0.05s from an existing split.')
    endTool();history.record(prev)
    a=left;b=time
    rebuild(time)
    $('sections').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  $('trimOut').onclick=()=>{
    if(!pair())return
    pause()
    const prev=history.capture(),target=a,old=clips.map(c=>c.edits)
    if(!addRange(model,a,b,{kind:'delete'}))return
    refresh()
    if(!clips.some(c=>c.status==='ready'&&c.segments.length)){
      clips.forEach((c,i)=>c.edits=old[i])
      refresh()
      return toast('Keep at least one part of the video.')
    }
    endTool();history.record(prev);a=b=null;rebuild(target,true)
    toast('Section deleted. Tap Undo to restore.')
  }
  function setTextTiming(show){
    dismissCut()
    $('timeControls').hidden=$('rangeControls').hidden=!show
    $('textTiming').setAttribute('aria-expanded',String(show))
    modal.classList.toggle('browseText',!show)
  }
  $('textTiming').onclick=()=>{
    setTextTiming($('timeControls').hidden)
    revealChoice()
  }
  function panel(name){
    mode=name
    if(!name)draft=null
    modal.classList.toggle('editingText',name==='text')
    $('textTiming').hidden=name!=='text'
    setTextTiming(name!=='text')
    $('baseTools').hidden=!!name
    $('properties').hidden=!name
    for(const id of ['zoom','caption','text'])$(id+'Fields').hidden=name!==id
    $('layers').hidden=name!=='list'
    $('propertyName').textContent=({zoom:'Zoom',caption:'Captions',text:'Add text',list:'Your edits'})[name]||''
    $('applyEdit').hidden=name==='list'
    const remove=$('removeLayer')
    remove.hidden=!draft?.id&&name!=='text'
    remove.textContent=name==='text'?'Delete text':name==='zoom'?'Delete zoom':'Delete position'
    $('abandon').textContent=name==='list'?'Back':'Cancel'
    modal.querySelector('.propBody').scrollTop=0
    stopGallery()
    if(name==='text'){
      if(!$('styleRail').children.length)gallery()
      textPane('styleRail')
    }
    controls()
  }
  function updateProps(){
    if(!draft)return
    const scope=startTime()===0&&endTime()===model.duration?'the whole video':
      a===null?'the beginning to '+sec(b)+'s':b===null?sec(a)+'s to the end':sec(a)+'s to '+sec(b)+'s'
    if(mode==='zoom'){
      $('zoomFields').querySelector('p').textContent='Zoom covers '+scope+'. Drag the picture to frame your shot.'
      $('amount').value=draft.scale
      $('amountValue').textContent=draft.scale.toFixed(2)+'×'
      pressed($('fixedZoom'),!draft.ramp);pressed($('slowZoom'),!!draft.ramp)
    }
    if(mode==='caption'){
      pressed($('autoPos'),!!draft.auto);pressed($('customPos'),!draft.auto)
      const instruction=a!==null&&b===null?'Tap B to set the end.':a===null&&b!==null?'Tap A to set the start.':
        draft.auto?'Drag a word to move it.':'Drag a word to adjust it.'
      $('captionHelp').textContent=(draft.auto?'Follow chin':'Fixed position')+' · '+scope+'. '+instruction
    }
    if(mode==='text'){
      $('textFields').querySelector('p').textContent=scope[0].toUpperCase()+scope.slice(1)+' · Drag text on the video to move it.'
      $('titleWords').classList.toggle('multi',draft.text.includes('\n'))
      $('textSize').value=draft.size
      $('sizeValue').value=Math.round(draft.size*100)+'%'
      $('applyEdit').disabled=!draft.text.trim()
      for(const [id,key] of [['styleRail','style'],['textFont','font'],['motionGrid','animation']]){
        for(const el of $(id).children)pressed(el,el.dataset[key]===(draft[key]||'auto'))
      }
    }
    draw()
  }
  // Audition the title on the current frame without moving the playhead.
  // Replay uses the real selection and original audio instead.
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
  let sampleProgress=.5,sampleFrame=0
  function stopSample(){
    cancelAnimationFrame(sampleFrame)
    sampleFrame=0;sampleProgress=.5
  }
  function audition(props){
    pause()
    if(!active(frameTime(time)))seek((startTime()+endTime())/2)
    change(props)
    if(draft.animation==='still'||reduceMotion.matches)return
    const began=performance.now(),duration=span()
    function preview(now){
      const elapsed=(now-began)/1000
      if(elapsed>=Math.min(.5*duration,.85))stopSample()
      else{
        sampleProgress=Math.max(0,elapsed/duration)
        sampleFrame=requestAnimationFrame(preview)
      }
      draw()
    }
    sampleFrame=requestAnimationFrame(preview)
  }
  $('replayText').onclick=()=>{seek(startTime());play()}

  const pane=modal.querySelector('.textPane')
  const tabs=modal.querySelectorAll('[data-pane]')
  function revealChoice(){
    const selected=pane.querySelector(':scope > :not([hidden]) [aria-pressed=true]')
    if(!selected)return
    const top=selected.offsetTop-(selected.parentElement.id==='textFont'?43:0)
    const bottom=selected.offsetTop+selected.offsetHeight
    if(top<pane.scrollTop)pane.scrollTop=top
    else if(bottom>pane.scrollTop+pane.clientHeight)pane.scrollTop=bottom-pane.clientHeight
  }
  function textPane(id){
    for(const tab of tabs){
      const on=tab.dataset.pane===id
      pressed(tab,on)
      $(tab.dataset.pane).hidden=!on
    }
    pane.scrollTop=0
    updateProps();revealChoice()
    stopGallery()
    if(id==='styleRail'&&!reduceMotion.matches)galleryClock=setInterval(animateCards,80)
  }
  for(const tab of tabs)tab.onclick=()=>textPane(tab.dataset.pane)

  // Only animate one visible row at a time. Keep the decoder and canvas
  // free for playback, dragging, text entry and the large title preview.
  let galleryClock=0,cycle=0
  const cards=[]
  function paintCard(card,p=.5){
    const {ctx,item}=card,{width,height}=ctx.canvas
    ctx.clearRect(0,0,width,height)
    drawTitle(ctx,width,height,item,p,2)
    card.moving=p!==.5
  }
  function stopGallery(){
    clearInterval(galleryClock);galleryClock=0;cycle=0
    for(const card of cards)if(card.moving)paintCard(card)
  }
  function animateCards(){
    if(document.hidden||playing||sampleFrame||drag||document.activeElement===$('titleWords')||reduceMotion.matches){
      for(const card of cards)if(card.moving)paintCard(card)
      cycle=0;return
    }
    const n=cycle++
    if(n%20<9)return
    const visible=cards.filter(({el})=>el.offsetTop+el.offsetHeight>pane.scrollTop&&
      el.offsetTop<pane.scrollTop+pane.clientHeight)
    const row=Math.floor(n/20)%Math.max(1,Math.ceil(visible.length/4))
    const active=visible.slice(row*4,row*4+4)
    for(const card of cards){
      if(active.includes(card))paintCard(card,n%20===19 ? .5 : (n%20-8)/23)
      else if(card.moving)paintCard(card)
    }
  }
  function gallery(){
    const rail=$('styleRail')
    rail.replaceChildren();cards.length=0
    for(const style of styles){
      const el=button('',()=>audition({style:style.id,font:style.font}))
      el.dataset.style=style.id
      el.setAttribute('aria-label',style.label)
      el.title=style.label
      const c=document.createElement('canvas')
      c.width=256;c.height=160
      c.setAttribute('aria-hidden','true')
      const item={thumbnail:true,text:style.sample||style.label,style:style.id,font:style.font,x:.5,y:.5,size:1.6}
      const card={el,item,ctx:c.getContext('2d')}
      paintCard(card);cards.push(card)
      el.append(c);rail.append(el)
    }
    if(mode==='text'){updateProps();revealChoice()}
  }
  for(const font of fonts){
    const el=button(font.label,()=>change({font:font.id}))
    el.dataset.font=font.id
    $('textFont').append(el)
  }
  for(const [id,name] of animations){
    const el=button(name,()=>audition({animation:id}))
    el.dataset.animation=id
    $('motionGrid').append(el)
  }
  function edit(kind,existing=null,keepFrame=false){
    pause()
    endTool()
    opening=history.capture()
    remember()
    if(existing){
      a=existing.start;b=existing.end
    }else if(a===null&&b===null&&kind!=='caption'){
      if(kind==='text'){
        a=time>=model.duration-.1?Math.max(0,model.duration-2.5):time
        b=Math.min(a+2.5,model.duration)
      }else [a,b]=section()
    }
    const start=startTime(),end=endTime()
    const p=hits.caption||{x:.5,y:.43}
    const defaults={
      zoom:{ramp:false,x:.5,y:.35,scale:1.35},
      text:{text:'',animation:'auto',style:styles[0].id,font:styles[0].font,x:.5,y:.19,size:1},
      caption:{auto:true,x:p.x,y:p.y}
    }
    if(!existing&&kind==='caption'){
      const current=model.caption(frameTime(time))
      if(current&&Math.abs(start-current.start)<.001&&Math.abs(end-current.end)<.001)existing=current
    }
    draft={kind,...defaults[kind],...existing}
    $('applyEdit').disabled=false
    // Keep the video fixed under a finger. Open the settings only on a
    // tap, and commit a direct drag on release without resizing the frame.
    if(keepFrame)mode=kind
    else panel(kind)
    let target=time
    if(!keepFrame){
      if(kind==='zoom')target=draft.ramp?end:(start+end)/2
      if(kind==='text')target=(start+end)/2
      if(kind==='caption'&&(time<start||time>end||!hits.caption)){
        const cue=tracks.flatMap(t=>t.words.map(w=>[t.offset+w.start,t.offset+w.end]))
          .find(([s,e])=>e>start&&s<end)
        target=cue?(Math.max(cue[0],start)+Math.min(cue[1],end))/2:start
      }
    }
    if(kind==='text')$('titleWords').value=draft.text
    seek(target)
    updateProps()
  }
  function save(){
    if(!draft)return true
    if(mode==='text'&&!draft.text.trim()){
      toast('Type a title or tap Cancel.')
      return false
    }
    // Add first, so a bad range cannot destroy the previous layer.
    const id=addRange(model,startTime(),endTime(),draft)
    if(!id){
      toast('Choose a longer section.')
      return false
    }
    if(draft.id)removeItem(clips,draft.id)
    history.record(opening)
    endTool()
    pause();panel('')
    rebuild(time)
    return true
  }
  $('finishEdit').onclick=()=>{if(save())close()}
  $('applyEdit').onclick=save
  function abandon(){
    pause()
    const start=past[0]
    if(draft&&start)({time,a,b}=start)
    endTool();panel('');seek(time)
  }
  $('abandon').onclick=abandon
  function removeLayer(item){
    if(!item)return
    pause()
    if(!item.id){
      // Deleting an unsaved text box can itself be undone.
      remember()
      ;({time,a,b}=past[0])
      panel('');seek(time)
    }else{
      history.record(draft?opening:history.capture())
      removeItem(clips,item.id)
      endTool()
      panel('');rebuild(time)
    }
    toast((item.kind==='text'?'Text deleted.':'Edit removed.')+' Tap Undo to restore.')
  }
  $('removeLayer').onclick=()=>removeLayer(draft)
  $('zoomTool').onclick=()=>edit('zoom')
  $('textTool').onclick=()=>edit('text')
  $('captionTool').onclick=()=>edit('caption')
  for(const id of ['amount','textSize','titleWords']){
    $(id).onblur=$(id).onchange=()=>{group=''}
  }
  $('amount').oninput=e=>{
    remember(draftState(),'amount')
    if(!playing&&(!active(frameTime(time))||draft.ramp&&time<startTime()+.01))seek(endTime())
    draft.scale=Number(e.target.value);updateProps()
  }
  function change(props,target){
    if(Object.entries(props).some(([k,v])=>draft[k]!==v))remember()
    Object.assign(draft,props)
    if(target!=null)seek(target)
    updateProps()
  }
  $('slowZoom').onclick=()=>change({ramp:true},endTime())
  $('fixedZoom').onclick=()=>change({ramp:false},(startTime()+endTime())/2)
  $('titleWords').oninput=e=>{
    pause()
    if(!active(frameTime(time)))seek((startTime()+endTime())/2)
    remember(draftState(),'words')
    draft.text=e.target.value;updateProps()
  }
  $('textSize').oninput=e=>{
    remember(draftState(),'size')
    draft.size=Number(e.target.value);updateProps()
  }
  $('autoPos').onclick=()=>change({auto:true})
  $('customPos').onclick=()=>{
    const point=draft.auto&&hits.caption||draft
    change({auto:false,x:point.x,y:point.y})
  }
  for(const button of $('captionFields').querySelectorAll('[data-y]')){
    button.onclick=()=>change({x:.5,y:+button.dataset.y,auto:false})
  }
  $('showLayers').onclick=()=>{
    pause()
    const box=$('layers')
    box.replaceChildren()
    for(const item of model.items){
      const btn=button('',()=>edit(item.kind,item))
      const text=document.createElement('span'),range=document.createElement('small')
      text.textContent=label(item)
      range.textContent=sec(item.start)+'s to '+sec(item.end)+'s  ›'
      const row=document.createElement('div')
      row.className='layerRow'
      const del=button(item.kind==='text'?'Delete text':'Delete',()=>removeLayer(item))
      del.className='deleteLayer'
      del.setAttribute('aria-label',del.textContent+' · '+label(item)+' at '+sec(item.start)+'s')
      btn.append(text,range);row.append(btn,del);box.append(row)
    }
    panel('list')
  }

  // Touch the actual rendered bounds. Preserve the finger offset so the
  // first movement does not snap a word to the center of the pointer.
  function hit(box,x,y,rect){
    return box&&Math.abs(box.x-x)<Math.max(box.width/2,22/rect.width)&&
      Math.abs(box.y-y)<Math.max(box.height/2,20/rect.height)
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag||mode==='list')return
    e.preventDefault()
    const r=canvas.getBoundingClientRect()
    const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height
    let box,item,kind=mode
    if(!mode){
      box=hits.titles?.slice().reverse().find(t=>hit(t,x,y,r))
      if(box){kind='text';item=box.item}
      else if(hit(hits.caption,x,y,r)){box=hits.caption;kind='caption'}
      if(!kind){play();return}
      // A drag outside the highlighted range is ambiguous. Bring the
      // selection back into view before allowing a placement change.
      if(kind==='caption'&&(time<startTime()-.001||time>endTime()+.001)){
        seek((startTime()+endTime())/2);toast('Clear A and B or mark a new section to move other captions.')
        return
      }
    }else if(mode==='text')box=hits.titles?.at(-1)
    else if(mode==='caption')box=hits.caption
    const direct=!mode
    pause()
    if(direct){
      if(item)item=model.items.find(i=>i.id===item.id&&i.start<=time+.001&&i.end>=time-.001)
      edit(kind,item,true)
    }
    if(!active(frameTime(time)))seek(kind==='zoom'?endTime():(startTime()+endTime())/2)
    const on=hit(box,x,y,r)
    const base=kind==='zoom'?draft:on?box:{x,y}
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:base.x,top:base.y,w:r.width,h:r.height,
      direct,moved:!on&&kind!=='zoom',before:draftState()}
    canvas.setPointerCapture(e.pointerId)
    if(drag.moved)move(e)
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id||!draft)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!drag.moved&&Math.hypot(dx,dy)<3)return
    drag.moved=true
    if(mode==='zoom'){
      const k=Math.max(.05,view.zoom(frameTime(time)).scale-1)
      draft.x=clamp(drag.left-dx/(drag.w*k*tracks[part.index].kx),0,1)
      draft.y=clamp(drag.top-dy/(drag.h*k*tracks[part.index].ky),0,1)
    }else{
      draft.x=clamp(drag.left+dx/drag.w,.025,.975)
      draft.y=clamp(drag.top+dy/drag.h,.06,.94)
      if(mode==='caption')draft.auto=false
    }
    updateProps()
  }
  canvas.onpointermove=move
  canvas.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.id)return
    const {direct,moved,before}=drag
    drag=null
    if(direct&&moved)save()
    else if(direct){panel(mode);updateProps()}
    else if(moved)remember(before)
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return
    const direct=drag.direct
    draft=drag.before.draft;drag=null
    if(direct)abandon()
    else updateProps()
  }
  modal.onkeydown=e=>{
    const key=e.key.toLowerCase()
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&(key==='z'||key==='y')&&e.target!==timeField){
      e.preventDefault();e.stopPropagation()
      step(key==='z'&&!e.shiftKey)
    }else if((key==='delete'||key==='backspace')&&draft&&
      !e.target.matches('input,textarea,select,[contenteditable]')){
      e.preventDefault()
      removeLayer(draft)
    }else if(e.key==='Escape'){
      e.preventDefault()
      if(cutTime!==null)dismissCut()
      else if(mode)$('abandon').click()
      else close()
    }
  }
  return {open,reset,prepare,suspend:cache.suspend}
}
