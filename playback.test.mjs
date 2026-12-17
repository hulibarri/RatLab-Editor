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
