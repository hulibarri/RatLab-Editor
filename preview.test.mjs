import assert from 'node:assert/strict'
import {previewPlan,paintGroup,previewAudio,renderPreview,previewSize,speechAudio} from './preview.mjs'
const clips=[
  {t0:-.023,segments:[[.111,1.092],[1.74,2.903],[3.01,3.655],[9.13,20.736]]},
  {t0:.025,segments:[[0,1.654],[1.670,1.764],[1.889,2.2]]}
]
const {sources,duration}=previewPlan(clips)
assert.deepEqual(sources.map(s=>s.groups.map(g=>g.length)),[[3,1],[3]])
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' should be '+b)
const noop=()=>{}
const ctx={canvas:{width:480,height:854}}
for(const fps of [24,29.97,30,59.94,60,120]){
  let clock=0,open=0,count=0
  const sink={async *samples(start,end){
    for(let i=Math.floor(start*fps);i/fps<end;i++){
      open++
      yield {timestamp:i/fps,duration:1/fps,draw(){},close(){open--}}
    }
  }}
  const video={async add(t,d){
    near(clock,t)
    assert.ok(d>0&&d<.051)
    clock=t+d;count++
  }}
  for(const source of sources)for(const group of source.groups){
    await paintGroup(group,sink,ctx,video,noop,noop)
    near(clock,group.at(-1).end)
  }
  near(clock,duration)
  assert.equal(open,0)
  assert.ok(Math.abs(count-Math.min(fps,30)*duration)<10)
}
let offset=0
const audioFns={
  async segmentAudio(sink,s,L,n){
    assert.ok(n<11*48000)
    const a=new Float32Array(n)
    a.fill(1,288,n-288)
    return [a,a]
  },
  async pushAudio(track,[l,r],start){
    assert.equal(offset,start)
    if(l.length===480000)assert.equal(l.at(-1),1)
    assert.equal(l.length,r.length)
    offset+=l.length
  }
}
for(const source of sources)for(const part of source.groups.flat())
  await previewAudio(part,null,null,audioFns,noop)
assert.equal(offset,Math.round(duration*48000))
const signal=AbortSignal.abort()
await assert.rejects(renderPreview(clips,{signal}),{name:'AbortError'})
console.log('Continuous preview intervals at 6 frame rates, source offsets, audio boundaries and abort passed.')
assert.deepEqual(previewSize(2160,3840),[480,854])
assert.deepEqual(previewSize(2160,3840,true),[352,624])
assert.deepEqual(previewSize(3840,2160,true),[624,352])
const audioClip={t0:-.025,pcm:new Float32Array(16000*3)}
audioClip.pcm.fill(.4,16000,32000)
let speechStart=0
await speechAudio({from:.975,start:0,end:1.2},audioClip,null,async (track,[left,right],at)=>{
  assert.equal(at,speechStart)
  assert.equal(left,right)
  if(at===0){
    assert.equal(left[0],0)
    near(left[1000],.4)
  }else assert.equal(left.at(-1),0)
  speechStart+=left.length
},noop)
assert.equal(speechStart,1.2*48000)
let drawn=0,closed=0,added=0
const edgeTrack={async getFirstTimestamp(){return .04}}
const edgeSink={
  async *samples(){},
  async getSample(t){return {timestamp:t,duration:1/30,draw(){drawn++},close(){closed++}}}
}
await paintGroup([{from:0,to:.039,start:2.05,end:2.089}],edgeSink,ctx,
  {async add(t,d){near(t,2.05);near(d,.039);added++}},noop,noop,edgeTrack)
assert.deepEqual([drawn,closed,added],[1,1,1])
await assert.rejects(paintGroup([{from:0,to:.4,start:0,end:.4}],edgeSink,ctx,
  {},noop,noop,edgeTrack),/No picture/)
console.log('Compact preview dimensions, PCM timing and audio only edge ranges passed.')
