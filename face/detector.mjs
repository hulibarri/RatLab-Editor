// YuNet (OpenCV Zoo, MIT, see LICENSE.txt). Separate worker so the WASM heap
// can be reclaimed before captioning. Only one frame is in flight at a time.
import * as ort from '../asr/ort.wasm.min.mjs'
import assets from '../asr/assets.mjs'

async function bytes(url, length) {
  const r = await fetch(url, {mode:'same-origin',cache:'force-cache'})
  if (!r.ok) throw Error('Could not download the face detector.')
  const data = new Uint8Array(await r.arrayBuffer())
  if (data.length !== length) throw Error('Incomplete face detector file.')
  return data
}

let session, input, n, width
async function init(w, h) {
  const base = new URL('../asr/',import.meta.url)
  const runtime = new Uint8Array(assets.runtime.reduce((n,[,len])=>n+len,0))
  let pos=0
  for (const [name,len] of assets.runtime) {
    runtime.set(await bytes(new URL(name,base),len),pos)
    pos+=len
  }
  Object.assign(ort.env.wasm,{numThreads:1,proxy:false,wasmPaths:base.href,wasmBinary:runtime.buffer})
  const model = await bytes(new URL('./yu.bin',import.meta.url),218274)
  session = await ort.InferenceSession.create(model,{executionProviders:['wasm']})
  n=w*h
  width=w
  input = new ort.Tensor('float32',new Float32Array(3*n),[1,3,h,w])
}

async function score(rgba) {
  // The model consumes planar BGR at pixel scale. Use the bottom center
  // of the highest confidence box. No landmarks, identities or embeddings.
  const d = input.data
  for (let i=0,j=0;i<n;i++,j+=4) {
    d[i]=rgba[j+2]
    d[i+n]=rgba[j+1]
    d[i+2*n]=rgba[j]
  }
  const out=await session.run({input})
  let best=0,x=0,y=0,top=0,boxWidth=0
  for (const s of [8,16,32]) {
    const cls=out['cls_'+s].data, obj=out['obj_'+s].data
    const boxes=out['bbox_'+s].data, cols=width/s
    for (let i=0;i<cls.length;i++) {
      if(cls[i]*obj[i]<=best) continue
      best=cls[i]*obj[i]
      x=(i%cols+boxes[i*4])*s
      y=(Math.floor(i/cols)+boxes[i*4+1]+.5*Math.exp(boxes[i*4+3]))*s
      top=y-s*Math.exp(boxes[i*4+3])
      boxWidth=s*Math.exp(boxes[i*4+2])
    }
  }
  for (const t of Object.values(out)) t.dispose()
  return {score:Math.sqrt(best),x,y,top,boxWidth}
}

self.onmessage=async ({data})=>{
  try {
    if (data.rgba) self.postMessage(await score(data.rgba))
    else {
      await init(data.width,data.height)
      self.postMessage({ready:true})
    }
  } catch(e) { self.postMessage({error:e?.message || 'Face scan failed.'}) }
}
