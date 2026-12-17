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
