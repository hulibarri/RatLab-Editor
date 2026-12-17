// Exercise the real MP4 muxer with labeled compressed packet stand-ins.
// No browser codecs or private recordings are required.
import assert from 'node:assert/strict'
import * as M from './lib/mediabunny.min.mjs?v=1.66.5'
import {projection,runAt} from './projection.mjs'
import {previewOutput,splicePreview} from './splice.mjs'

const duration=6
const step=1024/48000
async function media({audio=true,delta=false}={}){
  const {output,blob}=previewOutput()
  const v=new M.EncodedVideoPacketSource('vp9')
  const a=new M.EncodedAudioPacketSource('aac')
  output.addVideoTrack(v)
  if(audio)output.addAudioTrack(a)
  await output.start()
  const video={decoderConfig:{codec:'vp09.00.10.08',codedWidth:320,codedHeight:240}}
  const sound={decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:new Uint8Array([17,144])}}
  for(let i=0;i<duration*30;i++){
    const data=new Uint8Array(14000).fill(i)
    await v.add(new M.EncodedPacket(data,delta&&i===2?'delta':'key',i/30,1/30),i===0?video:undefined)
  }
  if(audio)for(let i=-1;i*step<duration;i++){
    await a.add(new M.EncodedPacket(new Uint8Array([i&255,(i>>8)&255]),'key',i*step,step),i===-1?sound:undefined)
  }
  await output.finalize()
  const file=blob()
  assert.ok(file.size>2*1024*1024)
  return file
}
const list=segments=>[{id:1,segments}]
const base=list([[0,duration]])
const source=await media()
async function check(source,segments,audio){
  const runs=projection(base,list(segments))
  const end=runs.at(-1).end
  const result=await splicePreview(source,runs)
  const input=new M.Input({source:new M.BlobSource(result),formats:[M.MP4]})
  try{
    const vt=await input.getPrimaryVideoTrack()
    const at=await input.getPrimaryAudioTrack()
    assert.equal(!!at,audio)
    assert.ok(Math.abs(await vt.computeDuration()-end)<.001)
    let next=0
    for await(const p of new M.EncodedPacketSink(vt).packets()){
      assert.ok(Math.abs(p.timestamp-next)<.0001)
      assert.ok(p.duration>0)
      const mid=p.timestamp+p.duration*.5
      const r=runAt(runs,mid)
      const frame=Math.floor((mid-r.start+r.from)*30)
      assert.equal(p.data[0],frame)
      assert.equal(p.data.at(-1),frame)
      next=p.timestamp+p.duration
    }
    if(!audio)return
    assert.ok(Math.abs(await at.computeDuration()-end)<step)
    for await(const p of new M.EncodedPacketSink(at).packets()){
      if(p.timestamp<0)continue
      const r=runAt(runs,p.timestamp+step/2)
      const n=p.data[0]+p.data[1]*256
      assert.ok(Math.abs(n*step-(r.from+p.timestamp-r.start))<=step*.501)
    }
  }finally{input.dispose()}
}
await check(source,[[0,1.06],[1.53,2.94],[3.011,4.185],[5.234,6]],true)
await check(source,Array.from({length:30},(_,i)=>[.03+i*.191,.11+i*.191]),true)
await check(await media({audio:false}),[[.032,1.89],[2.07,4.8]],false)
await assert.rejects(check(await media({delta:true}),[[0,2],[3,6]],true),/independent/)
await assert.rejects(splicePreview(source,[],{signal:AbortSignal.abort()}),{name:'AbortError'})
console.log('Preview packet reuse, frame identity, chunked MP4, audio timing, cancellation and safe fallback passed.')
