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
export async function paintGroup(group,sink,ctx,video,check,report){
  const {width,height}=ctx.canvas
  let cursor=0,previous=null,pending=null,tick=-1
  for await(const frame of sink.samples(group[0].from,group.at(-1).to)){
    try{
      check()
      const t=frame.timestamp,until=t+(frame.duration||1/30)
      while(cursor<group.length&&group[cursor].to<=t)cursor++
      for(let i=cursor;i<group.length&&group[i].from<until-1e-6;i++){
        const part=group[i],first=previous!==part
        const at=first?part.start:part.start+t-part.from
        const slot=Math.floor((at-part.start)*30+.05)
        // Keep native 24/30 fps timestamps, even when the first frame
        // starts halfway through a camera frame. Only thin faster footage.
        const fast=frame.duration>0&&frame.duration<1/35
        if(!first&&(at-pending<.003||at>=part.end-.0001||fast&&slot<=tick))continue
        if(pending!==null)await video.add(pending,at-pending)
        else if(part!==group[0])throw Error('No picture at a preview cut.')
        frame.draw(ctx,0,0,width,height)
        previous=part;pending=at;tick=slot;cursor=i
        report(at)
      }
    }finally{frame.close()}
  }
  if(pending===null||previous!==group.at(-1))
    throw Error('No picture at a preview cut.')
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

async function validate(blob,duration,withAudio){
  const saved=new MB.Input({source:new MB.BlobSource(blob),formats:[MB.MP4]})
  try{
    const tracks=[await saved.getPrimaryVideoTrack()]
    if(withAudio)tracks.push(await saved.getPrimaryAudioTrack())
    for(const track of tracks){
      if(!track||!(Math.abs(await track.computeDuration()-duration)<.12))
        throw Error('Preview timing did not match the cuts.')
    }
  }finally{saved.dispose()}
}

export async function renderPreview(list,options){
  const {signal,progress}=options
  const check=()=>signal?.throwIfAborted()
  check()
  const {sources,duration}=previewPlan(list)
  if(!duration)throw Error('Nothing to preview.')
  const {width:w,height:h}=list[0]
  const k=Math.min(1,854/Math.max(w,h),480/Math.min(w,h))
  const [width,height]=[w,h].map(x=>Math.max(2,Math.round(x*k/2)*2))
  const codec=await MB.getFirstEncodableVideoCodec(['avc','hevc','vp9','av1'],{width,height})
  if(!codec)throw Error('Preview encoding unavailable.')
  const sound=list.some(c=>c.hasAudio)?await audioCodec():null
  check()
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false})
  const video=new MB.CanvasSource(canvas,{codec,bitrate:1800000,keyFrameInterval:.5})
  const audio=sound?new MB.AudioSampleSource({codec:sound,bitrate:128000}):null
  const output=new MB.Output({format:new MB.Mp4OutputFormat({fastStart:'in-memory'}),target:new MB.BufferTarget()})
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
        const frames=new MB.VideoSampleSink(await input.getPrimaryVideoTrack())
        const track=audio&&clip.hasAudio?await input.getPrimaryAudioTrack():null
        const buffers=track?new MB.AudioBufferSink(track):null
        for(const group of groups){
          check()
          await paintGroup(group,frames,ctx,video,check,report)
          if(audio)for(const part of group)await previewAudio(part,buffers,audio,options,check)
        }
      }finally{input.dispose()}
    }
    check()
    await output.finalize()
    check()
    const blob=new Blob([output.target.buffer],{type:'video/mp4'})
    await validate(blob,duration,!!audio)
    check()
    progress?.(1)
    return blob
  }catch(error){
    try{await output.cancel()}catch{}
    throw error
  }finally{canvas.width=canvas.height=0}
}
