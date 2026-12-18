import './startup.mjs?v=1.6.2'
// All times are on the joined, retained timeline. Magnification only changes
// the visible window, never the underlying video, time or selection.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const H=76, railHeight=16, inset=8, cream='#fff3d0', red='#e92329'
const lanes={text:[62,'#e9be7d'],zoom:[66,'#9ebffb'],caption:[70,'#00ff99']}
const pad=v=>String(v).padStart(2,'0')

function stamp(t,step){
  const n=Math.round(t*100)
  const whole=Math.floor(n/6000)+':'+pad(Math.floor(n/100)%60)
  return step>=1?whole:whole+'.'+pad(n%100).slice(0,step<.1?2:1)
}

// Stitch the measured 10 ms levels once. Use a common scale across views so
// panning through quiet sections doesn't make background noise look louder.
function levels(project){
  const n=Math.ceil(project.duration*100)
  const peaks=new Float32Array(n).fill(-100)
  let loud=-100
  for(const {clip,from,to,start,end} of project.parts){
    const data=clip.levels
    if(!data?.length)continue
    for(let i=Math.floor(start*100);i<Math.ceil(end*100);i++){
      const s=Math.floor(100*from+Math.max(0,i-100*start))
      const e=Math.min(data.length,Math.ceil(100*to),Math.ceil(100*from+i+1-100*start))
      for(let j=s;j<e;j++){
        if(data[j]>peaks[i])peaks[i]=data[j]
        if(data[j]>loud)loud=data[j]
      }
    }
  }
  const floor=Math.max(-76,loud-42)
  for(let i=0;i<n;i++)peaks[i]=2+30*clamp((peaks[i]-floor)/42,0,1)**1.3
  return peaks
}

// Anchor the same instant under the fingers while their distance and
// midpoint change. Clamp the window at the ends of the recording.
export function windowAt(duration,scale,anchor,fraction){
  const max=Math.max(1,Math.min(2048,duration/.5))
  const zoom=clamp(scale,1,max)
  const span=duration/zoom
  return {zoom,max,span,left:clamp(anchor-span*fraction,0,duration-span)}
}

export function waveform(root,{seek,mark,unmark,onCut,onZoom=()=>{}}){
  const box=document.createElement('div')
  box.style.cssText='width:100%;height:76px;position:relative;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden;border-radius:11px;background:#0b0a08'
  box.style.webkitTouchCallout='none'
  box.oncontextmenu=box.onselectstart=e=>e.preventDefault()
  const c=document.createElement('canvas'),ctx=c.getContext('2d')
  c.setAttribute('aria-hidden','true')
  c.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:crosshair'
  box.append(c)
  root.append(box)
  let project,d=0,w=0,h=H,ratio=1,peaks,bars,notches=[],lines=[],values={},handles=[],drag=null,focus=null
  let view=windowAt(0,1,0,0),playing=false
  let holdTimer=null,edgeFrame=null
  const fingers=new Map()
  const length=()=>w-inset*2
  const x=t=>inset+(t-view.left)/view.span*length()
  const fraction=px=>clamp((px-inset)/length(),0,1)
  const timeAt=px=>view.left+fraction(px)*view.span
  const send=(key,t,first=true)=>key==='seek'?seek(clamp(t,0,d)):mark(key,clamp(t,0,d),first)

  function setView(scale,at,where){
    const next=windowAt(d,scale,at,where)
    if(next.left!==view.left||next.span!==view.span)bars=null
    const notify=next.zoom!==view.zoom||next.max!==view.max||next.span!==view.span
    view=next
    if(notify)onZoom(view.zoom,view.max)
  }
  function zoomBy(factor){
    if(!d||!w||!(factor>0))return
    const t=values.seek
    const f=(t-view.left)/view.span
    setView(view.zoom*factor,t,f<0||f>1 ? .5 : f)
    resize();paint()
  }
  function fit(){
    setView(1,0,0)
    resize();paint()
  }
  const inputs={}
  for(const [key,label] of [['seek','Timeline position'],['a','Point A'],['b','Point B']]){
    const el=document.createElement('input')
    el.type='range';el.step='0.01';el.min='0';el.hidden=true
    el.setAttribute('aria-label',label)
    if(key==='seek'&&onCut){
      el.setAttribute('aria-keyshortcuts','Alt+ArrowLeft Alt+ArrowRight')
      el.setAttribute('aria-description','Alt and arrow left or right selects the previous or next visible cut.')
    }
    el.style.cssText='position:absolute;left:0;top:0;width:100%;height:76px;margin:0;opacity:0;pointer-events:none'
    el.oninput=()=>send(key,Number(el.value))
    el.onfocus=()=>{focus=key;paint()}
    el.onblur=()=>{focus=null;paint()}
    el.onkeydown=e=>{
      const v=values[key],step=e.shiftKey?1:.01
      if(key==='seek'&&onCut&&e.altKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
        e.preventDefault();e.stopPropagation()
        const dir=e.key==='ArrowLeft'?-1:1
        const next=[...notches,...lines].filter(p=>(p.time-v)*dir>1e-7)
          .sort((a,b)=>(a.time-b.time)*dir)[0]
        if(next)onCut(next,true)
        return
      }
      const move={Home:0,End:d,ArrowLeft:v-step,ArrowRight:v+step,ArrowUp:v+step,ArrowDown:v-step,PageUp:v+1,PageDown:v-1}
      if(!Object.hasOwn(move,e.key))return
      e.preventDefault();e.stopPropagation()
      send(key,move[e.key])
    }
    box.append(el);inputs[key]=el
  }
  function resize(){
    const width=box.clientWidth,r=Math.min(3,window.devicePixelRatio||1)
    const height=view.zoom>1?H+railHeight:H
    if(width<2*inset+42||w===width&&r===ratio&&height===h)return
    w=width;ratio=r;h=height
    box.style.height=h+'px'
    c.width=Math.round(w*r);c.height=Math.round(h*r)
    ctx.setTransform(c.width/w,0,0,c.height/h,0,0)
    bars=null;paint()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(box)
  function pill(left,top,width,height,r,fill){
    ctx.fillStyle=fill
    if(!ctx.roundRect){ctx.fillRect(left,top,width,height);return}
    ctx.beginPath();ctx.roundRect(left,top,width,height,r);ctx.fill()
  }
  function flags(){
    handles=['a','b'].filter(k=>values[k]!=null).map(k=>{
      const pos=x(values[k])
      return {k,pos,cx:clamp(pos,18,w-18)}
    }).filter(h=>h.pos>=inset-.01&&h.pos<=w-inset+.01).sort((a,b)=>a.pos-b.pos)
    if(handles.length===2&&handles[1].cx-handles[0].cx<32){
      const center=clamp((handles[0].cx+handles[1].cx)/2,34,w-34)
      handles[0].cx=center-16;handles[1].cx=center+16
    }
  }
  function rail(){
    const size=Math.max(26,length()/view.zoom),travel=length()-size
    const pos=inset+travel*view.left/(d-view.span)
    return {size,travel,pos}
  }
  function ruler(){
    ctx.font='600 10px Inter, sans-serif'
    ctx.textBaseline='middle';ctx.textAlign='center'
    const goal=view.span*64/length()
    const step=[.01,.02,.05,.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200].find(n=>n>=goal)||Math.ceil(goal/600)*600
    const first=Math.ceil(view.left/step-1e-6)
    let prior=-100
    for(let i=first;i*step<=view.left+view.span+.00001;i++){
      const t=i*step,px=x(t),mid=clamp(px,26,w-26)
      if(mid-prior>49&&handles.every(h=>Math.abs(h.cx-mid)>38)){
        ctx.fillStyle='#c0b59e';ctx.fillText(stamp(t,step),mid,12)
        prior=mid
      }
      ctx.fillStyle='#776d58';ctx.fillRect(px-.5,19,1,4)
    }
  }
  // Gaps within one clip are automatic cuts unless the editor already
  // marks a manual boundary. Thin dense groups until zoom separates them.
  function autoNotches(){
    const points=[],{parts,boundaries}=project
    const gap=6*view.span/length()
    let j=0
    for(let i=1;i<parts.length;i++){
      const {clip,from,start}=parts[i],prev=parts[i-1]
      if(start>=view.left+view.span)break
      if(start<=view.left||prev.clip!==clip||from<=prev.to)continue
      while(boundaries[j]<start)j++
      if(start-boundaries[j-1]<gap||boundaries[j]-start<gap)continue
      const pos=x(start)
      if(!points.length||pos-points.at(-1).pos>=6)points.push({pos,time:start,kind:'auto'})
    }
    return points
  }
  // Hit test exactly the marks that were drawn. Keep the original time
  // because even a single pixel can cover several frames at Fit.
  function cutAt(px,py,touch){
    if(!onCut||py<10||py>65)return
    let nearest,dist=touch?16:8
    for(const group of [lines,notches]){
      if(group===notches&&py>40)continue
      for(const point of group){
        const delta=Math.abs(point.pos-px)
        if(delta<=dist){nearest=point;dist=delta}
      }
    }
    return nearest
  }
  function paint(){
    if(!w)return
    ctx.clearRect(0,0,w,h)
    if(!d)return
    flags()
    const cursor=x(values.seek),pair=values.a!=null&&values.b!=null
    const left=pair?x(values.a):0,right=pair?x(values.b):0
    if(pair){
      const a=clamp(left,inset,w-inset),b=clamp(right,inset,w-inset)
      ctx.fillStyle='#e9232926';ctx.fillRect(a,21,b-a,53)
    }
    ruler()
    if(!bars){
      notches=autoNotches()
      lines=project.boundaries.filter(t=>t>view.left&&t<view.left+view.span)
        .map(time=>({pos:x(time),time,kind:'boundary'}))
      const n=Math.max(1,Math.min(Math.floor(length()/2.65),Math.ceil(100*view.span)))
      bars=new Float32Array(n)
      for(let i=0;i<n;i++){
        const a=Math.floor(100*(view.left+i*view.span/n))
        const b=Math.min(peaks.length,Math.ceil(100*(view.left+(i+1)*view.span/n)))
        for(let j=a;j<b;j++)if(peaks[j]>bars[i])bars[i]=peaks[j]
      }
    }
    const step=length()/bars.length
    for(let i=0;i<bars.length;i++){
      const pos=inset+(i+.5)*step
      ctx.fillStyle=pair?(pos>=left&&pos<=right?'#ff434a':'#796e5a'):(pos<=cursor?'#ff434a':'#ccbb97')
      ctx.fillRect(pos-step*.32,42-bars[i]/2,step*.64,bars[i])
    }
    for(const it of project.items){
      const lane=lanes[it.kind]
      if(!lane||it.end<=view.left||it.start>=view.left+view.span)continue
      const [y,color]=lane
      const a=Math.max(inset,x(it.start)),b=Math.min(w-inset,x(it.end))
      pill(a,y,Math.max(2,b-a),2.5,1,color)
    }
    // A dark rim keeps the triangles readable over tall cream bars.
    ctx.lineJoin='round';ctx.lineWidth=3;ctx.strokeStyle='#0b0a08'
    ctx.fillStyle=cream
    for(const {pos} of notches){
      ctx.beginPath()
      ctx.moveTo(pos,30);ctx.lineTo(pos-3.5,21);ctx.lineTo(pos+3.5,21)
      ctx.closePath();ctx.stroke();ctx.fill()
    }
    for(const {pos} of lines){
      ctx.fillStyle='#100e0a';ctx.fillRect(pos-2,22,4,39)
      ctx.fillStyle='#ffe0a0';ctx.fillRect(pos-.65,22,1.3,39)
      ctx.fillRect(pos-2.5,21,5,2)
    }
    for(const {k,cx,pos} of handles){
      const active=focus===k||drag?.key===k
      ctx.fillStyle=red;ctx.fillRect(pos-1.1,24,2.2,49)
      ctx.beginPath();ctx.moveTo(cx-6,19);ctx.lineTo(cx+6,19);ctx.lineTo(pos,29);ctx.fill()
      if(active)pill(cx-16,0,32,24,8,cream)
      pill(cx-14,2,28,20,6,red)
      ctx.font='800 12px Inter, sans-serif'
      ctx.fillStyle='#fff';ctx.fillText(k.toUpperCase(),cx,12.5)
    }
    if(cursor>=inset-.01&&cursor<=w-inset+.01){
      ctx.fillStyle='#0b0a0877';ctx.fillRect(cursor-2,24,4,48)
      ctx.fillStyle=cream;ctx.fillRect(cursor-1,24,2,48)
      pill(cursor-5,68,10,6,3,cream)
    }
    if(view.zoom>1){
      const {size,pos}=rail()
      pill(inset,81,length(),5,3,'#453e32')
      pill(pos,78,size,11,5,drag?.key==='rail'?cream:'#c6b995')
      for(const dx of [-3,0,3])pill(pos+size/2+dx,80,1.2,7,1,'#5d5443')
      pill(inset+length()*values.seek/d-1.5,77,3,13,1.5,'#ff434a')
    }
    if(focus==='seek'){
      ctx.strokeStyle=cream;ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,H-2)
    }
  }
  function update(next,time,a=null,b=null,running=false){
    const changed=project!==next||d!==next.duration
    if(!changed&&values.seek===time&&values.a===a&&values.b===b&&playing===running)return
    const follow=time!==values.seek||running!==playing
    project=next;d=next.duration;playing=running
    values={seek:time,a,b}
    if(changed){
      cancelGesture()
      peaks=levels(project);bars=null
      setView(view.zoom,view.left,0)
    }
    // Keep the viewport still while positioning a mark. During playback
    // page forward before the cursor reaches the far end of the waveform.
    if(!fingers.size&&view.zoom>1&&(follow||changed)){
      const ratio=(time-view.left)/view.span
      if(ratio<0||ratio>1||(playing&&ratio>.9&&view.left+view.span<d-.001))
        setView(view.zoom,time,playing ? .15 : .5)
    }
    for(const [key,input] of Object.entries(inputs)){
      const t=values[key],hidden=t==null||!d
      if(input.hidden!==hidden)input.hidden=hidden
      if(hidden)continue
      if(changed||input.max==='')input.max=String(d)
      if(Math.abs(input.valueAsNumber-t)>.0001)input.value=String(t)
    }
    if(!w||h!==(view.zoom>1?H+railHeight:H))resize()
    paint()
  }
  function point(e){
    const rect=c.getBoundingClientRect()
    return [(e.clientX-rect.left)*w/rect.width,(e.clientY-rect.top)*h/rect.height]
  }
  function hit(px,py){
    if(py>34)return
    const nearest=handles.reduce((a,h)=>!a||Math.abs(px-h.cx)<Math.abs(px-a.cx)?h:a,null)
    if(nearest&&Math.abs(px-nearest.cx)<=22)return nearest
  }
  // Keep the generous drag target, but only remove a marker on its red
  // label. The 28 by 20 rounded rectangle has a 6 px corner radius.
  function onLabel(handle,px,py){
    if(!handle)return false
    const dx=Math.max(0,Math.abs(px-handle.cx)-8)
    const dy=Math.max(0,Math.abs(py-12)-4)
    return dx*dx+dy*dy<=36
  }
  function onTip(px,py){
    if(py<19||py>29)return false
    const f=(py-19)/10
    return handles.some(({cx,pos})=>Math.abs(px-(cx+(pos-cx)*f))<=6*(1-f))
  }
  function pinch(){
    const [[x1,y1],[x2,y2]]=fingers.values()
    return {mid:(x1+x2)/2,distance:Math.max(10,Math.hypot(x2-x1,y2-y1))}
  }
  function stopHold(){
    if(holdTimer!==null)clearTimeout(holdTimer)
    if(edgeFrame!==null)cancelAnimationFrame(edgeFrame)
    holdTimer=edgeFrame=null
  }
  function cancelGesture(){
    stopHold()
    fingers.clear()
    drag=null
  }
  // Let a held finger scrub beyond the zoomed window. Ease the speed
  // down to zero toward the middle and stop at either end of the video.
  function edgeSpeed(px){
    if(view.zoom<=1)return 0
    const zone=Math.min(28,length()/6)
    const v=clamp((px-(w-inset-zone))/zone,0,1)-clamp(((inset+zone)-px)/zone,0,1)
    if(v<0&&view.left<=0||v>0&&view.left>=d-view.span)return 0
    return v*.65*view.span
  }
  function scrollHeld(now){
    edgeFrame=null
    if(drag?.key!=='held')return
    const speed=edgeSpeed(drag.px)
    if(!speed)return
    const seconds=clamp(now-drag.last,0,50)/1000
    setView(view.zoom,view.left+seconds*speed,0)
    scrub(drag.px,now)
  }
  function scrub(px,now){
    drag.px=px
    if(edgeSpeed(px)&&edgeFrame===null){
      drag.last=now??performance.now()
      edgeFrame=requestAnimationFrame(scrollHeld)
    }
    send('seek',timeAt(px))
  }
  c.onpointerdown=e=>{
    if(!d||!w||e.button!==0||fingers.size>=2)return
    e.preventDefault()
    const [px,py]=point(e)
    fingers.set(e.pointerId,[px,py])
    c.setPointerCapture(e.pointerId)
    if(fingers.size===2){
      stopHold()
      const {mid,distance}=pinch()
      drag={key:'pinch',anchor:timeAt(mid),distance,zoom:view.zoom}
      return
    }
    const handle=hit(px,py),cursor=x(values.seek)
    const thumb=view.zoom>1&&py>=75
    const near=cursor>=inset&&cursor<=w-inset&&Math.abs(px-cursor)<17
    const key=handle?.k??(thumb?'rail':view.zoom>1&&!near?'pan':'seek')
    const offset=handle?handle.pos-px:near&&view.zoom>1?cursor-px:0
    drag={key,px,py,left:view.left,offset,moved:false,slop:e.pointerType==='touch'?7:3,label:onLabel(handle,px,py)}
    if(thumb){
      const {pos,size}=rail()
      drag.offset=px>=pos&&px<=pos+size?px-pos:size/2
    }else if(!drag.label&&!onTip(px,py)){
      drag.cut=cutAt(px,py,e.pointerType!=='mouse')
      holdTimer=setTimeout(()=>{
        holdTimer=null
        if(!drag||drag.moved||fingers.size!==1)return
        // Switch from panning to direct seeking, including a press
        // near the playhead. The new playhead tracks the finger exactly.
        drag.key='held'
        drag.moved=true
        // A stationary press near the edge stays at the chosen frame.
        // Only a subsequent slide should start scrolling the zoomed view.
        drag.px=fingers.get(e.pointerId)[0]
        send('seek',timeAt(drag.px))
      },230)
    }
    // Delay taps until release, so the first finger of a pinch never seeks.
    paint()
  }
  function moveRail(px){
    const {travel}=rail()
    const k=clamp((px-inset-drag.offset)/travel,0,1)
    setView(view.zoom,k*(d-view.span),0)
    paint()
  }
  c.onpointermove=e=>{
    if(!w||!d)return
    const [px,py]=point(e)
    if(!fingers.has(e.pointerId)){
      c.style.cursor=hit(px,py)?'ew-resize':cutAt(px,py,false)?'pointer':view.zoom>1?'grab':'crosshair'
      return
    }
    fingers.set(e.pointerId,[px,py])
    if(!drag)return
    if(drag.key==='pinch'){
      if(fingers.size<2)return
      const {mid,distance}=pinch()
      setView(drag.zoom*distance/drag.distance,drag.anchor,fraction(mid))
      resize();paint();return
    }
    if(drag.key==='held'){scrub(px);return}
    if(Math.hypot(px-drag.px,py-drag.py)>=drag.slop){
      stopHold()
      drag.label=false
      drag.cut=null
    }
    if(!drag.moved&&Math.abs(px-drag.px)<drag.slop)return
    const first=!drag.moved
    drag.moved=true
    if(drag.key==='pan'){
      setView(view.zoom,drag.left+(drag.px-px)*view.span/length(),0)
      paint();return
    }
    if(drag.key==='rail'){moveRail(px);return}
    const p=px<=inset?inset:px>=w-inset?w-inset:px+drag.offset
    send(drag.key,timeAt(p),first)
  }
  c.onpointerup=c.onpointercancel=c.onlostpointercapture=e=>{
    if(!fingers.delete(e.pointerId)||fingers.size)return
    stopHold()
    if(drag&&!drag.moved&&e.type==='pointerup'){
      const [px,py]=point(e)
      if(drag.cut&&Math.hypot(px-drag.px,py-drag.py)<drag.slop)onCut(drag.cut)
      else if(drag.key==='seek'||drag.key==='pan')send('seek',timeAt(drag.px))
      if(drag.key==='rail')moveRail(drag.px)
      if(drag.label){
        const handle=handles.find(h=>h.k===drag.key)
        if(Math.hypot(px-drag.px,py-drag.py)<drag.slop&&onLabel(handle,px,py))unmark?.(drag.key)
      }
    }
    drag=null;paint()
  }
  c.addEventListener('wheel',e=>{
    if(!w||!d||fingers.size)return
    const [px]=point(e),unit=e.deltaMode===1?14:e.deltaMode===2?w:1
    if(e.ctrlKey||e.metaKey){
      e.preventDefault()
      const scale=view.zoom*Math.exp(clamp(-e.deltaY*unit*.009,-1,1))
      setView(scale,timeAt(px),fraction(px))
      resize();paint()
    }else if(view.zoom>1&&(Math.abs(e.deltaX)>Math.abs(e.deltaY)||e.shiftKey)){
      e.preventDefault()
      const delta=(e.deltaX||e.deltaY)*unit
      setView(view.zoom,view.left+delta*view.span/length(),0);paint()
    }
  },{passive:false})
  return {update,zoomBy,fit,cancelGesture,destroy(){cancelGesture();observer.disconnect();box.remove()}}
}
