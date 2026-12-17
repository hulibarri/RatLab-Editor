import assert from 'node:assert/strict'
import {previewPlan,paintGroup,previewAudio,renderPreview} from './preview.mjs'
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
