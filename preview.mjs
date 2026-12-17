import {previewOutput} from './splice.mjs?v=1.6.4'
import * as MB from './lib/mediabunny.min.mjs?v=1.66.5'

const RATE=48000
const stereo={numberOfChannels:2,sampleRate:RATE}
export async function audioCodec(){
  if(!await MB.canEncodeAudio('aac',stereo)){
    const {registerAacEncoder}=await import('./lib/encode.mjs')
    registerAacEncoder()
  }
  const codec=await MB.getFirstEncodableAudioCodec(['aac','opus'],stereo)
  if(!codec)throw Error('Audio export is unavailable. Try Safari or Chrome.')
  return codec
}

// Short removed gaps cost less to decode once than to seek back to a
// keyframe at every cut. Skip longer gaps entirely.
export function previewPlan(list){
  let duration=0
  const sources=list.map(clip=>{
    const groups=[]
    for(const [rs,re] of clip.segments){
      if(!(re>rs))continue
      const from=clip.t0+rs,to=clip.t0+re,start=duration
      duration+=re-rs
      if(!groups.length||from-groups.at(-1).at(-1).to>2)groups.push([])
      groups.at(-1).push({from,to,start,end:duration})
    }
    return {clip,groups}
  })
  return {duration,sources}
}

// One canvas holds the previous image until the next accepted timestamp
// is known. This closes every frame interval, including partial frames
// next to a splice and skipped frames in high frame rate recordings.
export async function paintGroup(group,sink,ctx,video,check,report,track){
  const {width,height}=ctx.canvas
  let cursor=0,previous=null,pending=null,tick=-1
  for await(const frame of sink.samples(group[0].from,group.at(-1).to)){
    try{
      check()
      const t=frame.timestamp,until=t+(frame.duration||1/30)
      while(cursor<group.length&&group[cursor].to<=t)cursor++
      for(let i=cursor;i<group.length&&group[i].from<until-1e-6;i++){
        const part=group[i],first=previous!==part
        // An audio packet may precede the first video frame. Start the
        // picture on the audio clock even for a very short first range.
        const at=pending===null?group[0].start:first?part.start:part.start+t-part.from
        const slot=Math.floor((at-part.start)*30+.05)
        // Keep native 24/30 fps timestamps, even when the first frame
        // starts halfway through a camera frame. Only thin faster footage.
        const fast=frame.duration>0&&frame.duration<1/35
        if(!first&&(at-pending<.003||at>=part.end-.0001||fast&&slot<=tick))continue
        if(pending!==null)await video.add(pending,at-pending)
        // draw() applies the track rotation before fitting the canvas.
        frame.draw(ctx,0,0,width,height)
        previous=part;pending=at;tick=slot;cursor=i
        report(at)
      }
    }finally{frame.close()}
  }
  if(pending===null){
    // A tiny range at either edge can contain only AAC priming or a
    // trailing audio packet. Never reuse an image from the previous file.
    const start=group[0].from,stop=group.at(-1).to
    if(!track||stop-start>.25)throw Error('No picture at a preview cut.')
    check()
    const frame=await sink.getSample(Math.max(start,await track.getFirstTimestamp()))
    if(!frame)throw Error('No picture at a preview cut.')
    try{
      check()
      if(frame.timestamp>stop+.25||frame.timestamp+(frame.duration||1/30)<start-.25)
        throw Error('No picture near a preview cut.')
      frame.draw(ctx,0,0,width,height)
      pending=group[0].start
    }finally{frame.close()}
  }
  // End precisely on the requested cut even if audio ends slightly later.
  await video.add(pending,group.at(-1).end-pending)
}

// Bound working memory on long takes. Trim the overlapping handles off
// interior blocks so only real cuts have the same fades as the export.
export async function previewAudio(part,sink,audio,{segmentAudio,pushAudio},check){
  const start=Math.round(part.start*RATE),end=Math.round(part.end*RATE)
  for(let a=start;a<end;){
    check()
    const b=Math.min(end,a+RATE*10)
    const left=Math.max(a-960,start),right=Math.min(b+960,end)
    const s=part.from+(left-start)/RATE
    const e=right===end?part.to:part.from+(right-start)/RATE
    const pcm=await segmentAudio(sink,s,e-s,right-left)
    check()
    await pushAudio(audio,pcm.map(d=>d.subarray(a-left,b-left)),a)
    a=b
  }
}

// Compact retries can reuse the 16 kHz speech samples already measured
// from this clip. Avoid a second audio decoder and OfflineAudioContexts.
// All indices use the clip origin, not the absolute container timestamp.
export async function speechAudio(part,clip,audio,pushAudio,check){
  const start=Math.round(part.start*RATE),end=Math.round(part.end*RATE)
  const fade=Math.min(288,Math.floor((end-start)/2))
  const origin=(part.from-clip.t0)*16000
  const source=clip.pcm
  for(let a=start;a<end;){
    check()
    const block=new Float32Array(Math.min(RATE,end-a))
    for(let i=0;i<block.length;i++){
      const pos=origin+(a-start+i)/3
      const j=Math.floor(pos),u=pos-j
      const value=(source[j]||0)*(1-u)+(source[j+1]||0)*u
      block[i]=value*(fade?Math.min(1,(a+i-start)/fade,(end-1-a-i)/fade):1)
    }
    await pushAudio(audio,[block,block],a)
    a+=block.length
  }
}

export function previewSize(w,h,compact=false){
  const [long,short,step]=compact?[640,352,16]:[854,480,2]
  const k=Math.min(1,long/Math.max(w,h),short/Math.min(w,h))
  return [w,h].map(x=>Math.max(step,Math.round(x*k/step)*step))
}

async function validate(blob,duration,withAudio,width,height){
  const saved=new MB.Input({source:new MB.BlobSource(blob),formats:[MB.MP4]})
  try{
    const tracks=[await saved.getPrimaryVideoTrack()]
    if(withAudio)tracks.push(await saved.getPrimaryAudioTrack())
    for(const track of tracks){
      if(!track||!(Math.abs(await track.computeDuration()-duration)<.12))
        throw Error('Preview timing did not match the cuts.')
    }
    if(await tracks[0].getDisplayWidth()!==width||await tracks[0].getDisplayHeight()!==height)
      throw Error('Preview dimensions did not match.')
  }finally{saved.dispose()}
}

export async function renderPreview(list,options){
  const {signal,progress,compact=false}=options
  const check=()=>{
    if(signal?.aborted)throw signal.reason||new DOMException('Cancelled','AbortError')
  }
  check()
  const {sources,duration}=previewPlan(list)
  if(!duration)throw Error('Nothing to preview.')
  const {width:w,height:h}=list[0]
  const [width,height]=previewSize(w,h,compact)
  const codec=await MB.getFirstEncodableVideoCodec(compact?['avc']:['avc','hevc','vp9','av1'],{width,height})
  if(!codec)throw Error('Preview encoding unavailable.')
  const sound=list.some(c=>c.hasAudio)?await audioCodec():null
  check()
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false})
  if(!ctx){canvas.width=canvas.height=0;throw Error('Preview canvas unavailable.')}
  // Every preview frame can start a cut. This affects only the small local
  // proxy, never the camera source or the full resolution export.
  const video=new MB.CanvasSource(canvas,{codec,bitrate:compact?900000:1250000,keyFrameInterval:0})
  const audio=sound?new MB.AudioSampleSource({codec:sound,bitrate:128000}):null
  const {output,blob:finishBlob}=previewOutput()
  let pct=-1
  const report=t=>{
    const p=Math.min(99,Math.floor(t/duration*100))
    if(p>pct){pct=p;progress?.(p/100)}
  }
  try{
    output.addVideoTrack(video)
    if(audio)output.addAudioTrack(audio)
    await output.start()
    for(const {clip,groups} of sources){
      check()
      const input=new MB.Input({source:new MB.BlobSource(clip.file),formats:MB.ALL_FORMATS})
      try{
        const picture=await input.getPrimaryVideoTrack()
        const frames=new MB.VideoSampleSink(picture)
        const reuse=compact&&clip.hasAudio&&clip.pcm?.length
        const track=audio&&clip.hasAudio&&!reuse?await input.getPrimaryAudioTrack():null
        const buffers=track?new MB.AudioBufferSink(track):null
        for(const group of groups){
          check()
          await paintGroup(group,frames,ctx,video,check,report,picture)
          if(audio)for(const part of group){
            if(reuse)await speechAudio(part,clip,audio,options.pushAudio,check)
            else await previewAudio(part,buffers,audio,options,check)
          }
        }
      }finally{input.dispose()}
    }
    check()
    await output.finalize()
    check()
    const blob=finishBlob()
    await validate(blob,duration,!!audio,width,height)
    check()
    progress?.(1)
    return blob
  }catch(error){
    try{await output.cancel()}catch{}
    throw error
  }finally{canvas.width=canvas.height=0}
}
