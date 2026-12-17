import {project,addRange,removeItem,split,zoomAt} from './manual.mjs?v=1.5'
import {styles,fonts,loadTitleFonts,drawTitle} from './titles.mjs?v=1.5'
import {waveform} from './wave.mjs?v=1.5'

const $=id=>document.getElementById(id)
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const sec=t=>t.toFixed(2)
const button=(s,fn)=>{
  const el=document.createElement('button')
  el.type='button';el.textContent=s;el.onclick=fn
  return el
}
const pressed=(b,on)=>b.setAttribute('aria-pressed',String(on))
const label=item=>item.kind==='caption'?(item.auto?'Follow chin':'Caption position'):
  item.kind==='text'?item.text:(item.ramp?'Slow zoom':'Fixed zoom')+' · '+item.scale.toFixed(2)+'×'

export function studio({clips,cc,refresh,toast,openSheet,closeSheet,outputSize}){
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
      const clipAspect=v.videoWidth/v.videoHeight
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
    if(!openNow||v.currentSrc!==activeClip?.url||v.readyState<2||v.seeking)return
    releaseFrame()
  }
  v.onloadeddata=v.onseeked=v.onplaying=v.oncanplay=reveal
  const undos=[],redos=[]
  let list,model,tracks,aspect,part,activeClip,playing=false,openNow=false
  let time=0,a=null,b=null,draft=null,mode='',drag=null,hits={},raf=0,stopAt=0
  const pair=()=>a!==null&&b!==null
  const active=t=>draft&&pair()&&t>=a-1e-7&&t<b-1e-7
  // A draft is visible on the canvas without mutating the saved instructions.
  const view={
    zoom:t=>active(t)&&draft.kind==='zoom'?zoomAt(draft,(t-a)/(b-a)):model.zoom(t,draft?.id),
    caption:t=>active(t)&&draft.kind==='caption'?draft:model.caption(t,draft?.id),
    titles(t){
      const visible=model.titles(t,draft?.id)
      if(active(t)&&draft.kind==='text'){
        visible.push({...draft,text:draft.text||'Your text',duration:b-a,
          progress:playing?(t-a)/(b-a):.5})
      }
      return visible
    }
  }
  const wave=waveform($('wave'),{seek,mark})
  function snapshot(){
    return {time,a,b,entries:new Map(clips.map(c=>[c.id,c.edits||[]]))}
  }
  function record(before){
    undos.push(before)
    if(undos.length>100)undos.shift()
    redos.length=0
  }
  function restore(from,to){
    if(!from.length)return
    pause()
    const before=from.pop()
    to.push(snapshot())
    for(const clip of clips)clip.edits=before.entries.get(clip.id)||[]
    a=before.a;b=before.b
    panel('')
    rebuild(before.time)
  }
  function reset(){
    if(!clips.some(c=>c.edits?.length))return
    record(snapshot())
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
  function rebuild(t){
    refresh()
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
    loadTitleFonts().then(()=>{gallery();draw()}).catch(e=>toast(e.message))
    if(clip)play()
    $('finishEdit').focus({preventScroll:true})
  }
  function close(){
    pause()
    openNow=false;drag=null;activeClip=null;part=null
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
    const end=pair()&&Math.abs(t-b)<.0001&&!playing?b:model.duration
    return Math.max(0,Math.min(t,end-.0002))
  }
  function position(t,force){
    const target=clamp(t,0,model.duration)
    const next=model.at(frameTime(target))
    if(next.clip!==activeClip)holdFrame()
    time=target
    part=next
    if(activeClip!==part.clip){
      activeClip=part.clip
      v.src=activeClip.url
      force=true
    }
    const track=tracks[part.index]
    $('matte').style.width=track.kx*100+'%'
    $('matte').style.height=track.ky*100+'%'
    if(force){
      // Avoid landing on the following source frame at an exclusive end.
      v.currentTime=Math.max(part.from,Math.min(part.source,part.to-.001))
    }
    if(document.activeElement!==timeField)timeField.value=sec(time)
    wave.update(model,time,a,b);draw()
  }
  function seek(t){
    pause()
    position(t,true)
  }
  function playerIcon(){
    $('run').setAttribute('aria-label',playing?'Pause':'Play')
    $('playIcon').setAttribute('d',playing?'M6 5h4v14H6zM14 5h4v14h-4z':'m7 4 13 8-13 8Z')
  }
  function pause(){
    playing=false
    cancelAnimationFrame(raf)
    if(!v.paused)v.pause()
    playerIcon()
  }
  function resume(){
    const clip=activeClip
    v.play().catch(e=>{
      if(playing&&activeClip===clip&&e.name!=='AbortError'){
        pause();toast('Tap Play to resume this clip.')
      }
    })
  }
  function tick(){
    if(!openNow||!playing)return
    if(v.readyState>=2&&!v.seeking){
      const raw=v.currentTime
      const next=part.start+Math.max(0,raw-part.from)
      if(next>=stopAt-.003||(v.ended&&part.end>=stopAt-.001)){
        seek(stopAt);return
      }
      if(raw>=part.to-1e-6||v.ended){
        const old=part
        position(part.end,true)
        if(old.clip!==part.clip||v.paused)resume()
      }else{
        position(Math.min(next,part.end-.00001),false)
      }
    }
    raf=requestAnimationFrame(tick)
  }
  function play(){
    if(playing){pause();draw();return}
    const selected=pair()&&!!draft
    stopAt=selected?b:model.duration
    if(selected&&(time<a||time>=b-.04))seek(a)
    if(time>=stopAt-.01)seek(selected?a:0)
    playing=true;playerIcon();resume()
    raf=requestAnimationFrame(tick)
  }
  v.onloadedmetadata=()=>{
    if(!openNow||!part||v.currentSrc!==activeClip?.url)return
    if(Math.abs(v.currentTime-part.source)>.08)v.currentTime=part.source
  }
  v.onerror=()=>{if(openNow){releaseFrame();pause();toast('Could not preview this video in the browser.')}}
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
  function mark(side,t){
    if(side==='a')a=clamp(t,0,Math.max(0,(b??model.duration)-.05))
    else b=clamp(t,(a??0)+.05,model.duration)
    seek(side==='a'?a:b)
    controls()
    if(draft)updateProps()
  }
  function clear(){
    a=b=null;seek(time);controls()
  }
  $('markA').onclick=()=>{
    if(!mode&&b!==null&&time>=b-.001)b=null
    mark('a',time)
  }
  $('markB').onclick=()=>{
    if(!mode&&a!==null&&time<=a+.001)a=null
    mark('b',time)
  }
  $('clearMarks').onclick=clear
  $('undo').onclick=()=>restore(undos,redos)
  $('redo').onclick=()=>restore(redos,undos)
  function controls(){
    const selected=pair()
    for(const [id,t,name] of [['markA',a,'Start'],['markB',b,'End']]){
      $(id).classList.toggle('on',t!==null)
      $(id).querySelector('span').textContent=t===null?name:sec(t)
    }
    $('undo').disabled=!!mode||!undos.length
    $('redo').disabled=!!mode||!redos.length
    $('clearMarks').disabled=!!mode||(a===null&&b===null)
    $('splitHere').disabled=!!mode
    $('trimOut').disabled=!selected||model.duration-(b-a)<.05
    $('captionTool').disabled=!tracks.some(t=>t.words.length)
    $('showLayers').hidden=!model.items.length
    $('showLayers').textContent='Edits ('+model.items.length+')'
    $('instructions').textContent=selected?sec(b-a)+'s selected. Drag A or B to adjust.':
      a!==null?'Move to the end of your selection and tap B.':
      b!==null?'Move to the start of your selection and tap A.':
      'Move the playhead and tap A, then B. Drag a green word to move captions.'
    const row=$('sections')
    row.hidden=model.boundaries.length<=2
    if(!row.hidden){
      const pos=row.scrollLeft
      row.replaceChildren()
      model.boundaries.slice(1).forEach((end,i)=>{
        const start=model.boundaries[i]
        const el=button('Part '+(i+1)+' · '+sec(end-start)+'s',()=>{
          a=start;b=end;seek(a);controls()
        })
        pressed(el,selected&&Math.abs(a-start)<.001&&Math.abs(b-end)<.001)
        row.append(el)
      })
      row.scrollLeft=pos
    }
    wave.update(model,time,a,b)
  }
  $('splitHere').onclick=()=>{
    pause()
    const prev=snapshot(),[left]=section()
    if(!split(model,time))return toast('Move at least 0.05s from an existing split.')
    record(prev)
    a=left;b=time
    rebuild(time)
    $('sections').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  $('trimOut').onclick=()=>{
    if(!pair())return
    pause()
    const prev=snapshot(),target=a
    if(!addRange(model,a,b,{kind:'delete'}))return
    refresh()
    if(!clips.some(c=>c.status==='ready'&&c.segments.length)){
      for(const c of clips)c.edits=prev.entries.get(c.id)
      refresh()
      return toast('Keep at least one part of the video.')
    }
    record(prev);a=b=null;rebuild(target)
    toast('Section deleted. Tap Undo to restore.')
  }
  function panel(name){
    mode=name
    if(!name)draft=null
    $('baseTools').hidden=!!name
    $('properties').hidden=!name
    for(const id of ['zoom','caption','text'])$(id+'Fields').hidden=name!==id
    $('layers').hidden=name!=='list'
    $('propertyName').textContent=({zoom:'Zoom',caption:'Captions',text:'Add text',list:'Your edits'})[name]||''
    $('applyEdit').hidden=name==='list'
    $('removeLayer').hidden=!draft?.id
    $('abandon').textContent=name==='list'?'Back':'Cancel'
    modal.querySelector('.propBody').scrollTop=0
    controls()
  }
  function updateProps(){
    if(!draft)return
    if(mode==='zoom'){
      $('amount').value=draft.scale
      $('amountValue').textContent=draft.scale.toFixed(2)+'×'
      pressed($('fixedZoom'),!draft.ramp);pressed($('slowZoom'),!!draft.ramp)
    }
    if(mode==='caption'){
      pressed($('autoPos'),!!draft.auto);pressed($('customPos'),!draft.auto)
      const scope=a===0&&b===model.duration?'the whole video':sec(a)+'s to '+sec(b)+'s'
      $('captionHelp').textContent=draft.auto?'Captions follow your chin for '+scope+'. Drag a word to move it.':
        'Drag a green word or tap the picture to position captions for '+scope+'.'
    }
    if(mode==='text'){
      $('textFont').value=draft.font
      $('textSize').value=draft.size
      $('applyEdit').disabled=!draft.text.trim()
      for(const el of $('styleRail').children)pressed(el,el.dataset.style===draft.style)
    }
    draw()
  }
  function gallery(){
    const rail=$('styleRail')
    rail.replaceChildren()
    for(const style of styles){
      const el=button(style.label,()=>{
        draft.style=style.id;draft.font=style.font
        updateProps()
        el.scrollIntoView({block:'nearest',inline:'nearest'})
      })
      const c=document.createElement('canvas')
      c.width=240;c.height=99
      c.setAttribute('aria-hidden','true')
      drawTitle(c.getContext('2d'),c.width,c.height,{thumbnail:true,text:'Rat Lab',style:style.id,font:style.font,x:.5,y:.5,size:1.5},.5)
      el.prepend(c);el.dataset.style=style.id
      rail.append(el)
    }
    if(mode==='text')updateProps()
  }
  for(const font of fonts)$('textFont').add(new Option(font.label,font.id))
  function edit(kind,existing=null,keepFrame=false){
    pause()
    if(existing){
      a=existing.start;b=existing.end
    }else if(!pair()){
      if(a!==null)b=model.duration
      else if(b!==null)a=0
      else if(kind==='caption'){a=0;b=model.duration}
      else if(kind==='text'){
        a=time>=model.duration-.1?Math.max(0,model.duration-2.5):time
        b=Math.min(a+2.5,model.duration)
      }else [a,b]=section()
    }
    const p=hits.caption||{x:.5,y:.43}
    const defaults={
      zoom:{ramp:false,x:.5,y:.35,scale:1.35},
      text:{text:'',style:styles[0].id,font:styles[0].font,x:.5,y:.19,size:1},
      caption:{auto:true,x:p.x,y:p.y}
    }
    if(!existing&&kind==='caption'){
      const current=model.caption(frameTime(time))
      if(current&&Math.abs(a-current.start)<.001&&Math.abs(b-current.end)<.001)existing=current
    }
    draft={kind,...defaults[kind],...existing}
    $('applyEdit').disabled=false
    // Keep the video fixed under a finger. Open the settings only on a
    // tap, and commit a direct drag on release without resizing the frame.
    if(keepFrame)mode=kind
    else panel(kind)
    let target=time
    if(!keepFrame){
      if(kind==='zoom')target=draft.ramp?b:a+(b-a)*.5
      if(kind==='text')target=a+(b-a)*.5
      if(kind==='caption'&&(time<a||time>b||!hits.caption)){
        const cue=tracks.flatMap(t=>t.words.map(w=>[t.offset+w.start,t.offset+w.end]))
          .find(([s,e])=>e>a&&s<b)
        target=cue?(Math.max(cue[0],a)+Math.min(cue[1],b))/2:a
      }
    }
    if(kind==='text'){
      $('titleWords').value=draft.text
      if(!$('styleRail').children.length)gallery()
      const selected=[...$('styleRail').children].find(el=>el.dataset.style===draft.style)
      $('styleRail').scrollLeft=selected?Math.max(0,selected.offsetLeft-$('styleRail').offsetLeft-8):0
    }
    seek(target)
    updateProps()
  }
  function save(){
    if(!draft)return true
    if(mode==='text'&&!draft.text.trim()){
      toast('Type a title or tap Cancel.')
      return false
    }
    const before=snapshot()
    if(draft.id)removeItem(clips,draft.id)
    const id=addRange(model,a,b,draft)
    if(!id){
      for(const c of clips)c.edits=before.entries.get(c.id)
      toast('Choose a longer section.')
      return false
    }
    record(before)
    pause();panel('')
    rebuild(time)
    return true
  }
  $('finishEdit').onclick=()=>{if(save())close()}
  $('applyEdit').onclick=save
  $('abandon').onclick=()=>{pause();panel('');seek(time)}
  $('removeLayer').onclick=()=>{
    if(!draft?.id)return
    record(snapshot());removeItem(clips,draft.id)
    pause();panel('');rebuild(time)
  }
  $('zoomTool').onclick=()=>edit('zoom')
  $('textTool').onclick=()=>edit('text')
  $('captionTool').onclick=()=>edit('caption')
  $('amount').oninput=e=>{
    if(!playing&&(!active(frameTime(time))||draft.ramp&&time<a+.01))seek(b)
    draft.scale=Number(e.target.value);updateProps()
  }
  $('slowZoom').onclick=()=>{draft.ramp=true;seek(b);updateProps()}
  $('fixedZoom').onclick=()=>{draft.ramp=false;seek((a+b)/2);updateProps()}
  $('titleWords').oninput=e=>{draft.text=e.target.value;updateProps()}
  $('textSize').oninput=e=>{draft.size=Number(e.target.value);updateProps()}
  $('textFont').onchange=e=>{draft.font=e.target.value;updateProps()}
  $('autoPos').onclick=()=>{draft.auto=true;updateProps()}
  $('customPos').onclick=()=>{
    if(draft.auto&&hits.caption){draft.x=hits.caption.x;draft.y=hits.caption.y}
    draft.auto=false;updateProps()
  }
  for(const button of $('captionFields').querySelectorAll('[data-y]')){
    button.onclick=()=>{draft.x=.5;draft.y=+button.dataset.y;draft.auto=false;updateProps()}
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
      btn.append(text,range);box.append(btn)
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
      if(hit(hits.caption,x,y,r)){
        box=hits.caption;kind='caption'
      }else{
        box=hits.titles?.slice().reverse().find(t=>hit(t,x,y,r))
        if(box){kind='text';item=box.item}
      }
      if(!kind){play();return}
      // A drag outside the highlighted range is ambiguous. Bring the
      // selection back into view before allowing a placement change.
      if(kind==='caption'&&pair()&&(time<a-.001||time>b+.001)){
        seek((a+b)/2);toast('Clear A and B or mark a new section to move other captions.')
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
    if(!active(frameTime(time)))seek(kind==='zoom'?b:(a+b)/2)
    const on=hit(box,x,y,r)
    const base=kind==='zoom'?draft:on?box:{x,y}
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:base.x,top:base.y,w:r.width,h:r.height,
      direct,moved:!on&&kind!=='zoom',before:{...draft}}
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
    const {direct,moved}=drag
    drag=null
    if(direct&&moved)save()
    else if(direct){panel(mode);updateProps()}
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return
    const direct=drag.direct
    draft=drag.before;drag=null
    if(direct){panel('');draw()}
    else updateProps()
  }
  modal.onkeydown=e=>{
    if(e.key==='Escape'){
      e.preventDefault()
      if(mode)$('abandon').click()
      else close()
    }
  }
  return {open,reset}
}
