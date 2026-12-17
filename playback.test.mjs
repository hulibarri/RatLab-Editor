import {playbackCache} from './playback.mjs'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
let calls=0,last
const cache=playbackCache({delay:0,changed:j=>last=j,encode:async (list,{progress,signal})=>{
  calls++
  progress(.5)
  await wait(8)
  signal.throwIfAborted()
  if(list[0].id===4)throw Error('Encoder unavailable')
  return new Blob(['joined'])
}})
const clip=(id,segments=[[0,1],[2,4]])=>({id,segments})
async function done(){
  for(let i=0;i<100&&cache.job?.busy;i++)await wait(5)
  assert.equal(cache.job.busy,false)
}
cache.prepare([clip(1,[[1,2]])])
assert.equal(calls,0)
cache.prepare([clip(1)])
await done()
const url=last.url
assert.ok(url)
cache.prepare([{...clip(1),edits:[{kind:'text'}]}])
assert.equal(last.url,url);assert.equal(calls,1)
cache.prepare([clip(1),clip(2)])
await wait(3)
cache.prepare([clip(2),clip(1)])
await done()
assert.notEqual(last.url,url)
cache.prepare([clip(1)])
assert.equal(last.url,url)
cache.prepare([clip(4)])
await done()
assert.ok(last.error)
cache.prepare([clip(3)])
await cache.suspend()
assert.equal(cache.job,null)
cache.prepare([clip(1)])
assert.equal(last.url,url)
cache.clear()
assert.equal(cache.job,null)
console.log('Playback cache, clip order, superseded cuts, undo, cancellation and fallback passed.')

const attempts=[],samples=new Float32Array([.1,.2])
const retry=playbackCache({delay:0,changed(){},encode:async ([input],{compact})=>{
  assert.equal(input.pcm,samples)
  attempts.push([input.id,compact])
  if(input.id===1&&!compact)throw Error('Decoder busy')
  return new Blob(['continuous'])
}})
async function ready(id){
  const job=retry.prepare([{...clip(id),pcm:samples}])
  for(let i=0;i<100&&job.busy;i++)await wait(5)
  assert.ok(job.url&&!job.busy&&!job.error)
  return job
}
assert.equal((await ready(1)).compact,true)
assert.equal((await ready(2)).compact,false)
assert.equal((await ready(1)).compact,true)
assert.equal((await ready(2)).compact,false)
retry.fail(Error('Native player rejected this stream'))
assert.equal(retry.job.busy,true)
assert.equal((await ready(2)).compact,true)
assert.deepEqual(attempts,[[1,false],[1,true],[2,false],[2,true]])
retry.fail(Error('Compact playback unsupported'))
assert.ok(retry.job.error&&!retry.job.busy&&!retry.job.url)
retry.clear()
console.log('Joined playback retries encoding and native playback failures once, including after undo.')

// Control promise completion so a superseded job can finish late without
// introducing timing dependencies or restarting the initial encode.
{
  const encodes=[],splices=[]
  const step=()=>new Promise(resolve=>setImmediate(resolve))
  const pending=(log,details)=>new Promise((resolve,reject)=>log.push({...details,resolve,reject}))
  const playback=playbackCache({
    delay:0,changed(){},
    encode:(inputs,{signal,progress})=>pending(encodes,{inputs,signal,progress}),
    splice:(file,runs,{signal})=>pending(splices,{file,runs,signal})
  })
  const base=[clip(1,[[0,5],[7,12]])]
  const edit=a=>[clip(1,[[0,a],[3,5],[7,12]])]
  playback.prepare(base)
  await step()
  playback.prepare(edit(2))
  playback.prepare(edit(1.5))
  assert.equal(encodes.length,1)
  assert.equal(encodes[0].signal.aborted,false)
  encodes[0].progress(.65)
  assert.equal(playback.job.progress,65)
  const original=new Blob(['base'])
  encodes[0].resolve(original)
  await step()
  assert.equal(splices.length,1)
  assert.deepEqual(splices[0].runs,[
    {start:0,end:1.5,from:0,to:1.5},
    {start:1.5,end:8.5,from:3,to:10}
  ])
  const reference=playback.job.url
  assert.ok(reference&&playback.job.busy)
  assert.equal(playback.prepare(edit(1)).url,reference)
  assert.ok(splices[0].signal.aborted)
  splices[0].resolve(new Blob(['obsolete']))
  await step()
  assert.equal(splices.length,2)
  assert.equal(playback.job.url,reference)
  assert.equal(playback.job.runs[1].start,1)
  splices[1].resolve(new Blob(['first cut']))
  await step()
  const joined=playback.job.url
  assert.ok(joined&&joined!==reference&&!playback.job.busy&&!playback.job.runs)
  assert.equal(playback.prepare(base).url,reference)
  assert.equal(playback.prepare(edit(1)).url,joined)
  assert.equal(splices.length,2)
  assert.equal(playback.prepare(edit(.75)).url,reference)
  await step()
  assert.equal(splices.length,3)
  for(const request of splices)assert.equal(request.file,original)
  splices[2].reject(Error('Dependent frames'))
  await step()
  assert.ok(!playback.job.busy&&playback.job.runs&&playback.job.url===reference)
  const more=playback.prepare(edit(.5))
  assert.equal(more.url,reference)
  assert.equal(more.runs[1].start,.5)
  assert.equal(more.busy,false)
  await step()
  assert.equal(splices.length,3)
  assert.equal(encodes.length,1)

  // The previous preview never contained footage from 5s to 6s.
  playback.prepare([clip(1,[[0,6],[7,12]])])
  await step()
  assert.equal(encodes.length,2)
  assert.equal(playback.job.url,null)
  encodes[1].resolve(new Blob(['new base']))
  await step()
  assert.ok(playback.job.url&&!playback.job.busy)
  playback.clear()
}
console.log('Repeated deletions reuse the first encode, ignore stale copies and retain playback on splice failure.')
