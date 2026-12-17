// Positions are in kept project seconds. Rebuild the bar envelope only when the
// project or the canvas size changes, never on a playback tick.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const H=76, inset=8, cream='#fff3d0', red='#e92329'
const lanes={text:[62,'#e9be7d'],zoom:[66,'#9ebffb'],caption:[70,'#00ff99']}
function envelope(project,width){
  const n=Math.max(1,Math.floor(width/2.65)), peaks=new Float32Array(n).fill(-100)
  const rate=n/project.duration
  for(const {clip,from,to,start,end} of project.parts){
    const data=clip.levels
    if(!data?.length)continue
    const a=Math.floor(start*rate),b=Math.min(n,Math.ceil(end*rate))
    // A column can touch more than one retained part.
    for(let i=a;i<b;i++){
      const s=Math.floor(100*(from+Math.max(0,i/rate-start)))
      const e=Math.min(data.length,Math.ceil(100*Math.min(to,from+(i+1)/rate-start)))
      for(let j=s;j<e;j++)if(data[j]>peaks[i])peaks[i]=data[j]
    }
  }
  let loud=-100
  for(const p of peaks)loud=Math.max(p,loud)
  const floor=Math.max(-76,loud-42)
  return peaks.map(p=>2+30*clamp((p-floor)/42,0,1)**1.3)
}
const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')

export function waveform(root,{seek,mark}){
  const box=document.createElement('div')
  box.style.cssText='width:100%;height:76px;position:relative;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden;border-radius:11px;background:#0b0a08'
  const c=document.createElement('canvas'),ctx=c.getContext('2d')
  c.setAttribute('aria-hidden','true')
  c.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:crosshair'
  box.append(c)
  root.append(box)
  let project,d=0,w=0,ratio=1,bars=null,values={},handles=[],drag=null,focus=null
  const x=t=>inset+t/d*(w-inset*2)
  const send=(key,t)=>key==='seek'?seek(clamp(t,0,d)):mark(key,clamp(t,0,d))
  // Native ranges also allow assistive input and precise keyboard stepping.
  const inputs={}
  for(const [key,label] of [['seek','Timeline position'],['a','Point A'],['b','Point B']]){
    const el=document.createElement('input')
    el.type='range';el.step='0.01';el.min='0';el.hidden=true
    el.setAttribute('aria-label',label)
    el.style.cssText='position:absolute;left:0;top:0;width:100%;height:76px;margin:0;opacity:0;pointer-events:none'
    el.oninput=()=>send(key,Number(el.value))
    el.onfocus=()=>{focus=key;paint()}
    el.onblur=()=>{focus=null;paint()}
    el.onkeydown=e=>{
      const v=values[key],step=e.shiftKey?1:.01
      const move={Home:0,End:d,ArrowLeft:v-step,ArrowRight:v+step,ArrowUp:v+step,ArrowDown:v-step,PageUp:v+1,PageDown:v-1}
      if(!Object.hasOwn(move,e.key))return
      e.preventDefault();e.stopPropagation()
      send(key,move[e.key])
    }
    box.append(el);inputs[key]=el
  }
  function resize(){
    const width=box.clientWidth,r=Math.min(3,window.devicePixelRatio||1)
    if(width<2*inset+42||w===width&&r===ratio)return
    w=width;ratio=r
    c.width=Math.round(w*r);c.height=Math.round(H*r)
    ctx.setTransform(c.width/w,0,0,c.height/H,0,0)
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
    }).sort((a,b)=>a.pos-b.pos)
    // Offset the labels while keeping each stem on the exact selection edge.
    if(handles.length===2&&handles[1].cx-handles[0].cx<32){
      const center=clamp((handles[0].cx+handles[1].cx)/2,34,w-34)
      handles[0].cx=center-16;handles[1].cx=center+16
    }
  }
  function paint(){
    if(!w)return
    ctx.clearRect(0,0,w,H)
    if(!d)return
    if(!bars)bars=envelope(project,w-inset*2)
    flags()
    const cursor=x(values.seek),pair=handles.length===2
    const left=handles[0]?.pos,right=handles[1]?.pos
    if(pair){
      ctx.fillStyle='#e9232926';ctx.fillRect(left,21,right-left,53)
    }
    ctx.font='600 10px Inter, sans-serif'
    ctx.textBaseline='middle';ctx.textAlign='center'
    const ticks=Math.max(2,Math.floor((w-42)/66))
    for(let i=0;i<=ticks;i++){
      const t=i*d/ticks,px=x(t)
      const s=d/ticks<1?t.toFixed(1)+'s':stamp(t)
      const mid=clamp(px,24,w-24)
      if(handles.every(h=>Math.abs(h.cx-mid)>35)){
        ctx.fillStyle='#b8ac96';ctx.fillText(s,mid,12)
      }
      ctx.fillStyle='#615642';ctx.fillRect(px-.5,19,1,4)
    }
    const step=(w-inset*2)/bars.length
    for(let i=0;i<bars.length;i++){
      const pos=inset+(i+.5)*step
      ctx.fillStyle=pair?(pos>=left&&pos<=right?'#ff434a':'#796e5a'):(pos<=cursor?'#ff434a':'#ccbb97')
      ctx.fillRect(pos-step*.32,42-bars[i]/2,step*.64,bars[i])
    }
    for(const it of project.items){
      const lane=lanes[it.kind]
      if(!lane)continue
      const [y,color]=lane
      pill(x(it.start),y,Math.max(2,x(it.end)-x(it.start)),2.5,1,color)
    }
    for(const t of project.boundaries){
      if(t<=0||t>=d)continue
      const pos=x(t)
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
    // Keep the playhead and thumb visible even when aligned with a mark.
    ctx.fillStyle='#0b0a0877';ctx.fillRect(cursor-2,24,4,48)
    ctx.fillStyle=cream;ctx.fillRect(cursor-1,24,2,48)
    pill(cursor-5,68,10,6,3,cream)
    if(focus==='seek'){
      ctx.strokeStyle=cream;ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,H-2)
    }
  }
  function update(next,time,a=null,b=null){
    const changed=project!==next||d!==next.duration
    if(changed)bars=null
    if(!changed&&values.seek===time&&values.a===a&&values.b===b)return
    project=next;d=next.duration
    values={seek:time,a,b}
    for(const [key,input] of Object.entries(inputs)){
      const t=values[key],hidden=t==null||!d
      if(input.hidden!==hidden)input.hidden=hidden
      if(hidden)continue
      if(changed||input.max==='')input.max=String(d)
      if(Math.abs(input.valueAsNumber-t)>.0001)input.value=String(t)
    }
    if(!w)resize()
    else paint()
  }
  function point(e){
    const rect=c.getBoundingClientRect()
    return [(e.clientX-rect.left)*w/rect.width,(e.clientY-rect.top)*H/rect.height]
  }
  function hit(px,py){
    if(py>34)return
    const nearest=handles.reduce((a,h)=>!a||Math.abs(px-h.cx)<Math.abs(px-a.cx)?h:a,null)
    if(nearest&&Math.abs(px-nearest.cx)<=22)return nearest
  }
  c.onpointerdown=e=>{
    if(d<=0||!w||drag||e.button!==0)return
    e.preventDefault()
    const [px,py]=point(e),handle=hit(px,py)
    drag={id:e.pointerId,key:handle?.k??'seek',offset:handle?handle.pos-px:0}
    c.setPointerCapture(e.pointerId)
    if(!handle)send('seek',(px-inset)*d/(w-2*inset))
    paint()
  }
  c.onpointermove=e=>{
    const [px,py]=point(e)
    if(!drag){c.style.cursor=hit(px,py)?'ew-resize':'crosshair';return}
    if(drag.id!==e.pointerId)return
    // A label may sit several pixels away from its stem at either edge.
    // Both endpoints must remain reachable without leaving the screen.
    const p=px<=inset?inset:px>=w-inset?w-inset:px+drag.offset
    send(drag.key,(p-inset)*d/(w-2*inset))
  }
  c.onpointerup=c.onpointercancel=c.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return
    drag=null;paint()
  }
  return {update,destroy(){observer.disconnect();box.remove()}}
}
