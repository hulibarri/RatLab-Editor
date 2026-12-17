import * as MB from './lib/mediabunny.min.mjs?v=1.66.5'

// Keep MP4 writes in small Blob chunks. For long recordings this avoids
// retaining a second movie-sized encoder buffer on the phone. The muxer
// patches the mdat size near the beginning when the final length is known.
export function previewOutput(){
  let blocks=[],size=0
  const target=new MB.StreamTarget(new WritableStream({
    write({data,position}){
      const block=new Blob([data])
      if(position===size)blocks.push(block)
      else if(position>size){
        if(position-size>1024)throw Error('Unexpected hole in preview.')
        blocks.push(new Blob([new Uint8Array(position-size)]),block)
      }else{
        const file=new Blob(blocks)
        blocks=[file.slice(0,position),block,file.slice(position+data.length)]
      }
      size=Math.max(size,position+data.length)
    }
  }),{chunked:true,chunkSize:1024*1024})
  const output=new MB.Output({format:new MB.Mp4OutputFormat({fastStart:false}),target})
  return {output,blob:()=>new Blob(blocks,{type:'video/mp4'})}
}

// The preview is made of independent pictures. Intersect their presentation
// intervals with the retained ranges, leaving the compressed bytes untouched.
// AAC/Opus packets cannot be split. Round each *cumulative* cut to the audio
// clock and choose the nearest packet, so rounding does not add up over edits.
export async function copyTrack(track,target,runs,sound,signal){
  const config=await track.getDecoderConfig()
  const sink=new MB.EncodedPacketSink(track)
  let first=true,index=0,clock=0,step=0,last=-Infinity
  const end=runs.at(-1).end
  async function send(packet,start,stop){
    if(stop-start<.00001)return
    const copy=packet.clone({timestamp:start,duration:stop-start})
    await target.add(copy,first?{decoderConfig:config}:undefined)
    first=false
    clock=stop
  }
  for await(const p of sink.packets()){
    signal?.throwIfAborted()
    if(p.timestamp<=last||(!sound&&p.type!=='key'))throw Error('Preview frames are not independent.')
    last=p.timestamp
    if(sound){
      if(p.timestamp<-.00001){
        // Preserve the encoder delay when starting at the original beginning.
        if(runs[0].from===0)await send(p,p.timestamp,Math.min(0,p.timestamp+p.duration))
        continue
      }
      if(!step)step=p.duration
      if(!(step>0&&step<.1))throw Error('Unknown audio packet length.')
      while(index<runs.length && clock+step*.5>=runs[index].end-1e-7)index++
      if(index===runs.length)break
      const r=runs[index]
      const want=r.from+clock-r.start
      if(p.timestamp+step*.5<want-1e-7)continue
      if(p.timestamp>want+step*.51)throw Error('Audio gap in preview.')
      await send(p,clock,clock+step)
    }else{
      const until=p.timestamp+p.duration
      while(index<runs.length && runs[index].to<=p.timestamp+1e-7)index++
      if(index===runs.length)break
      for(let i=index;i<runs.length&&runs[i].from<until-1e-7;i++){
        const r=runs[i]
        const stop=Math.min(r.end,r.start+until-r.from)
        if(r.start+p.timestamp-r.from>clock+.003)throw Error('Missing preview frame.')
        await send(p,clock,stop)
      }
    }
  }
  if(first||Math.abs(clock-end)>(sound?step+.001:.001))throw Error('Incomplete preview.')
}

export async function splicePreview(file,runs,{signal}={}){
  signal?.throwIfAborted()
  const input=new MB.Input({source:new MB.BlobSource(file),formats:[MB.MP4]})
  const {output,blob}=previewOutput()
  try{
    const picture=await input.getPrimaryVideoTrack(),sound=await input.getPrimaryAudioTrack()
    const video=new MB.EncodedVideoPacketSource(await picture.getCodec())
    const audio=sound?new MB.EncodedAudioPacketSource(await sound.getCodec()):null
    output.addVideoTrack(video)
    if(audio)output.addAudioTrack(audio)
    await output.start()
    await copyTrack(picture,video,runs,false,signal)
    if(audio)await copyTrack(sound,audio,runs,true,signal)
    signal?.throwIfAborted()
    await output.finalize()
    return blob()
  }catch(error){
    try{await output.cancel()}catch{}
    throw error
  }finally{input.dispose()}
}

// Copy packets off the interaction thread. Terminating a superseded job
// releases its buffers immediately, even for rapid consecutive deletions.
export function joinInBackground(file,runs,{signal}){
  signal.throwIfAborted()
  if(typeof Worker==='undefined')return splicePreview(file,runs,{signal})
  return new Promise((resolve,reject)=>{
    const worker=new Worker(import.meta.url,{type:'module'})
    const finish=(value,error)=>{
      worker.terminate()
      signal.removeEventListener('abort',abort)
      if(error)reject(error)
      else resolve(value)
    }
    const abort=()=>finish(null,signal.reason)
    signal.addEventListener('abort',abort,{once:true})
    worker.onmessage=e=>finish(e.data.file,e.data.error)
    worker.onerror=e=>finish(null,e.error||new Error('Preview worker unavailable.'))
    worker.onmessageerror=()=>finish(null,new Error('Preview transfer failed.'))
    try{worker.postMessage({file,runs})}catch(e){finish(null,e)}
  })
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  self.onmessage=async({data})=>{
    try{self.postMessage({file:await splicePreview(data.file,data.runs)})}
    catch(e){self.postMessage({error:e.message||'Could not join preview.'})}
  }
}
