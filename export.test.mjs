import assert from 'node:assert/strict'
import {setImmediate as settle} from 'node:timers/promises'
import {exportControls,makeMP4} from './export.mjs'

const bytes=new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109])
const file=makeMP4(bytes.buffer),url='blob:local/first'
assert.ok(file instanceof File)
assert.match(file.name,/^RatLab_[A-Za-z0-9_.-]+\.mp4$/)
assert.equal(file.type,'video/mp4')
assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes)

function element(){
  const classes=new Set()
  return {
    hidden:false,disabled:false,textContent:'',dataset:{},
    setAttribute(name,value){this[name]=String(value)},
    removeAttribute(name){delete this[name]},
    classList:{
      add:name=>classes.add(name),remove:name=>classes.delete(name),
      toggle(name,on){if(on)classes.add(name);else classes.delete(name)}
    },
    pause(){},load(){}
  }
}
function setup(device){
  const nodes={share:element(),download:element(),open:element(),notice:element(),player:element()}
  const controls=exportControls(nodes,device)
  controls.set(file,url)
  return {...nodes,...controls}
}
function links(ui){
  assert.equal(ui.download.href,url)
  assert.equal(ui.download.download,file.name)
  assert.equal(ui.open.href,url)
  assert.ok(!ui.download.hidden&&!ui.download.disabled)
}

for(const device of [{},{canShare:()=>true},{share(){},canShare:()=>false},
  {share(){},canShare(){throw new Error('Unavailable')}}]){
  const ui=setup(device)
  assert.ok(ui.share.hidden)
  links(ui)
  ui.reset()
}

// The native call must happen during the tap, before any awaited work.
const calls=[]
const ui=setup({share(data){calls.push(data);return Promise.resolve()}})
assert.ok(!ui.share.hidden)
ui.share.onclick()
assert.equal(calls.length,1)
assert.deepEqual(Object.keys(calls[0]),['files'])
assert.equal(calls[0].files.length,1)
assert.equal(calls[0].files[0],file)
await settle()
assert.ok(!ui.share.disabled)
links(ui)
ui.reset()

for(const fail of [
  ()=>{throw new TypeError('File unsupported')},
  ()=>Promise.reject(new DOMException('Blocked','NotAllowedError')),
  ()=>Promise.reject(new DOMException('Failed','DataError')),
  ()=>Promise.reject(new DOMException('Dismissed','AbortError'))
]){
  let count=0
  const trial=setup({canShare:()=>true,share(){return ++count===1?fail():Promise.resolve()}})
  const before=trial.notice.textContent
  trial.share.onclick()
  await settle()
  assert.ok(!trial.notice.hidden)
  assert.notEqual(trial.notice.textContent,before)
  assert.match(trial.notice.textContent,/Download MP4/i)
  links(trial)
  assert.ok(!trial.share.disabled&&!trial.share.hidden)
  trial.share.onclick()
  await settle()
  assert.equal(count,2)
  trial.reset()
}

// A late answer from the OS must never overwrite a different export.
for(const replace of [false,true]){
  let rejectShare
  const pending=setup({share:()=>new Promise((_,reject)=>{rejectShare=reject})})
  const initial=pending.notice.textContent
  pending.share.onclick()
  assert.ok(!pending.notice.hidden&&pending.notice.textContent)
  assert.notEqual(pending.notice.textContent,initial)
  links(pending)
  if(replace)pending.set(makeMP4(bytes.buffer),'blob:local/second')
  else pending.reset()
  const state=()=>[pending.notice.textContent,pending.share.disabled,pending.download.href,pending.open.href]
  const expected=state()
  rejectShare(new DOMException('Late rejection','DataError'))
  await settle()
  assert.deepEqual(state(),expected)
  if(replace)assert.equal(pending.download.href,'blob:local/second')
  else assert.ok(!pending.download.href&&!pending.open.href)
  pending.reset()
}
// Simulate an iPhone share request that never settles until after retry.
const originalTimer=globalThis.setTimeout
let expire,finish,prompts=0
const mobile=setup({userAgent:'iPhone',share(){
  prompts++
  return prompts===1?new Promise(resolve=>{finish=resolve}):Promise.resolve()
}})
try{
  globalThis.setTimeout=(callback,delay)=>{
    assert.ok(delay>0&&delay<=10000)
    expire=callback
    return 1
  }
  mobile.share.onclick()
  assert.ok(mobile.share.disabled)
  mobile.share.onclick()
  assert.equal(prompts,1)
  expire()
}finally{globalThis.setTimeout=originalTimer}
assert.ok(!mobile.share.disabled)
assert.match(mobile.notice.textContent,/Download MP4/i)
mobile.share.onclick()
await settle()
assert.equal(prompts,2)
mobile.download.onclick()
const hint=mobile.notice.textContent
assert.match(hint,/Files.*Downloads.*Save Video/)
finish()
await settle()
assert.equal(mobile.notice.textContent,hint)
mobile.open.onclick()
assert.match(mobile.notice.textContent,/Download MP4/i)
links(mobile)
mobile.reset()
console.log('MP4 bytes, immediate sharing, recovery, timeout, retry and stale responses passed.')
const unwrapped=setup({share(){throw Error('Unshareable')}})
unwrapped.set(new Blob([bytes],{type:'video/mp4'}),url)
assert.equal(unwrapped.share.hidden,true)
assert.equal(unwrapped.download.download,'RatLab.mp4')
assert.equal(unwrapped.download.href,url)
unwrapped.reset()
