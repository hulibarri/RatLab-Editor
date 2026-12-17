import * as MB from './lib/mediabunny.min.mjs?v=1.66.5'

const fps=6

// Require a confident detection, then tolerate weaker profile views. Bridge a
// single missed sample, but cut even short absences such as a half second sniff.
export function visibleSpans(scores,duration){
  const hot=scores.map(x=>x>=.65)
  const seen=scores.map((x,i)=>hot[i] || (x>=.40 && (
    hot[i-1]||hot[i+1]||hot[i-2]||hot[i+2]
  )))
  const spans=[]
  for(let i=0;i<seen.length;){
    if(!seen[i]){ i++; continue }
    const from=i
    while(seen[i] || seen[i+1]) i++
    // Ignore a lone false positive in a longer clip.
    if(i-from<2 && seen.length>2) continue
    const a=from===0 ? 0 : from/fps+.045
    const b=i===seen.length ? duration : i/fps-.045
    if(b>a) spans.push([a,b])
  }
  return spans
}

// Warning only. Look for outlined mint letters spanning the center of the
// picture. Letterboxing is excluded so this also works on rotated phone clips.
function captionInk(rgba,width,height,contentWidth,contentHeight,cx=width/2,cy=height/2+.35*contentHeight){
  const unit=Math.min(contentWidth,contentHeight*1.1)
  const r=Math.max(2,Math.round(unit*.014))
  const x0=Math.max(r,Math.floor(cx-unit*.32)), x1=Math.min(width-r,Math.ceil(cx+unit*.32))
  const y0=Math.max(r,Math.floor(cy-unit*.032)), y1=Math.min(height-r,Math.ceil(cy+unit*.032))
  const dark=i=>rgba[i]<90 && rgba[i+1]<90 && rgba[i+2]<90
  let pixels=0, border=0, left=x1, right=x0
  for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
    const i=(y*width+x)*4, red=rgba[i], g=rgba[i+1], b=rgba[i+2]
    if(g<148 || g-red<90 || g-b<35 || b-red<40) continue
    pixels++
    if(dark(i-r*4)||dark(i+r*4)||dark(i-r*width*4)||dark(i+r*width*4)){
      border++
      left=Math.min(left,x)
      right=Math.max(right,x)
    }
  }
  return pixels>=Math.max(8,unit*unit*.00055) && border>pixels*.35 &&
    left<cx-unit*.016 && right>=cx+unit*.016
}

function request(worker,data,transfer=[]){
  return new Promise((resolve,reject)=>{
    const done=(error,value)=>{
      clearTimeout(timer)
      worker.onmessage=worker.onerror=worker.onmessageerror=null
      if(error) reject(Error(error))
      else resolve(value)
    }
    const timer=setTimeout(()=>done('The face scan timed out.'),60000)
    worker.onerror=worker.onmessageerror=()=>done('The face detector could not run on this device.')
    worker.onmessage=({data})=>done(data.error,data)
    try { worker.postMessage(data,transfer) }
    catch(e){ done(e.message||'Could not start the face detector.') }
  })
}

// Motion and sound alone cannot establish that someone is in frame. Sample
// the upright image sparsely in decode order, without storing any frames.
export async function detectFaces(clip,onProgress=()=>{}){
  clip.baked=false
  clip.chins=[]
  const input=new MB.Input({source:new MB.BlobSource(clip.file),formats:MB.ALL_FORMATS})
  let worker
  try {
    const vt=await input.getPrimaryVideoTrack()
    if(!vt || !await vt.canDecode()) throw Error('This video cannot be scanned for faces.')
    const w=await vt.getDisplayWidth(), h=await vt.getDisplayHeight()
    const round=x=>Math.max(32,Math.ceil(10*x/Math.max(w,h))*32)
    const width=round(w), height=round(h)
    const scale=Math.min(width/w,height/h)
    const sink=new MB.CanvasSink(vt,{width,height,fit:'contain',poolSize:1})
    const n=Math.ceil(clip.duration*fps)
    const times=Array.from({length:n},(_,i)=>(clip.t0??0)+(i/fps+Math.min(clip.duration,(i+1)/fps))/2)
    worker=new Worker(new URL('./face/detector.mjs?v=1.4',import.meta.url),{type:'module'})
    await request(worker,{width,height})
    const scores=[], chins=[]
    const clamp=x=>Math.max(0,Math.min(1,x))
    let read=0, captioned=0
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if(frame) {
        const ctx=frame.canvas.getContext('2d')
        const rgba=ctx.getImageData(0,0,width,height).data
        const prior=chins.at(-1)
        if(captionInk(rgba,width,height,w*scale,h*scale)||
          prior&&captionInk(rgba,width,height,w*scale,h*scale,
            width/2+(prior.x-.5)*w*scale,height/2+(prior.y-.448)*h*scale)) captioned++
        const hit=await request(worker,{rgba},[rgba.buffer])
        // Letterbox offsets must be removed before converting back to
        // normalized coordinates in the upright source image.
        if(hit.score>=.65 && Number.isFinite(hit.x+hit.y)){
          chins.push({
            time:times[scores.length]-(clip.t0??0),
            x:clamp(.5+(hit.x-width/2)/(w*scale)),
            y:clamp(.5+(hit.y-height/2)/(h*scale)),
            top:clamp(.5+(hit.top-height/2)/(h*scale)),
            width:clamp(hit.boxWidth/(w*scale))
          })
        }
        scores.push(hit.score)
        read++
      } else scores.push(0)
      if(onProgress(scores.length/n)===false) throw Error('Face scan canceled.')
    }
    if(!read || scores.length!==n) throw Error('Could not scan the full video for faces.')
    clip.chins=chins
    clip.baked=captioned>=2 && captioned>read*.25
    return visibleSpans(scores,clip.duration)
  } finally {
    worker?.terminate()
    input.dispose()
  }
}
