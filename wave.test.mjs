import assert from 'node:assert/strict'
import {refreshLegacyShell} from './startup.mjs'
import {waveform,windowAt} from './wave.mjs'

assert.deepEqual(windowAt(40,4,20,.5),{zoom:4,max:80,span:10,left:15})
assert.equal(windowAt(40,4,1,.5).left,0)
assert.equal(windowAt(40,4,39,.5).left,30)
assert.equal(windowAt(600,99999,50,.2).span,.5)
assert.equal(windowAt(.4,12,.2,.5).zoom,1)

// Simulate mobile and desktop events against the production drawing code.
// The 336 px canvas has a usable timeline spanning x=8 to x=328.
const ticks=[],notches=[],splits=[],ctx={fillText(t){ticks.push(t)}}
for(const name of ['setTransform','clearRect','fillRect','beginPath','roundRect',
                    'fill','moveTo','lineTo','strokeRect']){
  ctx[name]=(...args)=>{
    assert(args.every(Number.isFinite),name)
    if(name==='clearRect')notches.length=splits.length=0
    if(name==='moveTo'&&args[1]===23)notches.push(args[0]+2)
    if(name==='fillRect'&&args[1]===21&&args[2]===5)splits.push(args[0]+2.5)
  }
}
class Element {
  style={};children=[];clientWidth=336
  setAttribute(k,v){this[k]=v}
  append(...children){this.children.push(...children)}
  remove(){this.removed=true}
  getContext(){return ctx}
  getBoundingClientRect(){return {left:0,top:0,width:336,height:this.height/2}}
  setPointerCapture(){}
  addEventListener(k,fn){this['on'+k]=fn}
  get valueAsNumber(){return +this.value}
}
globalThis.document={createElement:()=>new Element()}
globalThis.window={devicePixelRatio:2}
globalThis.ResizeObserver=class{observe(){}disconnect(){}}

const root=new Element()
const clip={levels:new Float32Array(5000).fill(-30)}
const project={duration:40,parts:[{clip,from:0,to:16,start:0,end:16},
                                  {clip,from:17,to:17.3,start:16,end:16.3},
                                  {clip,from:18,to:21.7,start:16.3,end:20},
                                  {clip,from:30,to:50,start:20,end:40}],
  items:['text','caption','zoom'].map(kind=>({kind,start:3,end:28})),boundaries:[0,20,40]}
let time=20,a=null,b=null,scale,max
const seeks=[],marks=[],unmarks=[]
const wave=waveform(root,{
  seek(t){time=t;seeks.push(t);wave.update(project,time,a,b)},
  mark(key,t,first){marks.push([key,t,first]);if(key==='a')a=t;else b=t;wave.update(project,time,a,b)},
  unmark(key){unmarks.push(key);if(key==='a')a=null;else b=null;wave.update(project,time,a,b)},
  onZoom(s,m){scale=s;max=m}
})
const box=root.children[0],[canvas,input]=box.children
function pointer(phase,x,y=43,id=1,pointerType='mouse'){
  const type='pointer'+phase
  canvas['on'+type]({type,clientX:x,clientY:y,pointerId:id,pointerType,button:0,preventDefault(){}})
}
function tap(x,y){pointer('down',x,y);pointer('up',x,y)}
function drag(x,to,y){pointer('down',x,y);pointer('move',to,y);pointer('up',to,y)}
const near=(expected)=>assert(Math.abs(time-expected)<1e-6,time+' != '+expected)

wave.update(project,time)
assert.equal(scale,1)
assert.equal(max,80)
// Nearby auto cuts share a notch at fit. A manual deletion gets only a split.
assert.deepEqual(notches,[136])
assert.deepEqual(splits,[168])
assert.equal(box.style.height,'76px')
wave.zoomBy(4)
assert.equal(scale,4)
assert.deepEqual(notches.map(Math.round),[40,50])
assert.deepEqual(splits,[168])
assert.equal(box.style.height,'92px')
assert.deepEqual(seeks,[])
tap(88);near(17.5)
drag(88,120);near(18.5)  // Scrub the playhead.
drag(250,218);near(18.5) // Pan by a second.
tap(168);near(21)
drag(175,334,83);near(21)
assert.deepEqual(notches,[])
assert.deepEqual(splits,[])
tap(168);near(35)
wave.fit()
assert.equal(scale,1)
assert.equal(box.style.height,'76px')
drag(120,168);near(20)

// A pinch that begins over both marker labels must leave the video alone.
seeks.length=0
wave.update(project,time,a=15,b=25)
pointer('down',128,12);pointer('down',208,12,2)
pointer('move',88,12);pointer('move',248,12,2)
pointer('up',88,12);pointer('move',250,12,2);pointer('up',250,12,2)
assert.equal(scale,2)
assert.deepEqual(seeks,[])
assert.deepEqual(marks,[])
pointer('down',88,12);pointer('move',104,12);pointer('move',120,12);pointer('up',120,12)
assert.deepEqual(marks,[['a',16,true],['a',17,false]])
drag(248,264,12)
assert.deepEqual(marks.at(-1),['b',26,true])
pointer('down',245);pointer('cancel',245)
assert.deepEqual(seeks,[])
assert.deepEqual(unmarks,[])

// A cancelled press, a near miss in the larger drag target, and a swipe
// returning to its starting point must not erase the active marker.
pointer('down',120,12);pointer('cancel',120,12)
pointer('down',120,12);pointer('move',120,42);pointer('up',120,12)
pointer('down',120,12);pointer('up',126,12)
pointer('down',120,12);pointer('down',264,12,2)
pointer('up',264,12,2);pointer('up',120,12)
tap(104,12);tap(120,31);tap(107,3)
assert.deepEqual(unmarks,[])
assert.deepEqual([a,b],[17,26])

// Only the tapped flag is removed. The other end and playhead stay put.
tap(120,12)
assert.deepEqual([a,b],[null,26])
tap(264,12)
assert.deepEqual([a,b],[null,null])
wave.update(project,time,a=17,b=26)
tap(264,12)
assert.deepEqual([a,b],[17,null])
assert.deepEqual(unmarks,['a','b','b'])
assert.deepEqual(seeks,[])
assert.equal(marks.length,3)

// When flags are close together, use their drawn positions.
wave.update(project,time,a=20,b=20.1)
tap(185,12)
assert.deepEqual([a,b],[20,null])
tap(168,12)
assert.deepEqual([a,b],[null,null])
assert.deepEqual(unmarks,['a','b','b','b','a'])

// Follow playback, then reposition the viewport for an external seek.
wave.update(project,time,a=null,b=null)
ticks.length=0
wave.zoomBy(1000)
assert.equal(scale,max)
assert(ticks.some(t=>t.includes('.')))
wave.update(project,time=30,null,null,true)
tap(88);near(30.05)
wave.update(project,time=5)
tap(168);near(5)
input.onkeydown({key:'ArrowRight',preventDefault(){},stopPropagation(){}})
near(5.01)
wave.fit()

// A trackpad pinch must preserve the time under the cursor.
canvas.onwheel({clientX:88,clientY:42,ctrlKey:true,deltaY:-Math.log(2)/.009,preventDefault(){}})
assert.equal(scale,2)
tap(88);near(10)
canvas.onwheel({clientX:88,clientY:42,deltaX:16,deltaY:0,preventDefault(){}})
tap(88);near(11)

// Deterministic time and display frames for hold and edge scrolling.
const timers=new Map(),frames=new Map()
let clock=performance.now(),serial=0
const real={setTimeout,clearTimeout}
globalThis.setTimeout=(fn,ms)=>{timers.set(++serial,{fn,at:clock+ms});return serial}
globalThis.clearTimeout=id=>timers.delete(id)
globalThis.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial}
globalThis.cancelAnimationFrame=id=>frames.delete(id)
function advance(ms){
  clock+=ms
  for(const [id,{fn,at}] of [...timers])if(at<=clock){timers.delete(id);fn()}
  for(const [id,fn] of [...frames]){frames.delete(id);fn(clock)}
}
wave.fit()
wave.update(project,time=20)
wave.zoomBy(2)
seeks.length=0
pointer('down',88);advance(229);assert.equal(seeks.length,0)
advance(1);near(15)
pointer('move',200);near(22)
pointer('move',136);near(18)
pointer('up',136);advance(500);near(18)
assert.deepEqual(seeks,[15,22,18])
// A press near the cursor discards the normal handle offset.
pointer('down',144);advance(230);near(18.5)
pointer('move',152);pointer('up',152);near(19)

// Other gestures, flag labels, marker tips and the rail stay independent.
wave.update(project,time,a=15,b=25)
seeks.length=0
for(const [px,py] of [[88,12],[248,25],[168,83]]){
  pointer('down',px,py);advance(300);pointer('cancel',px,py)
}
pointer('down',212);pointer('move',184);advance(350);pointer('up',184)
pointer('down',212);pointer('down',80,42,2);advance(350)
pointer('up',212);pointer('up',80,42,2)
pointer('down',212);pointer('cancel',212)
pointer('down',212);canvas.onlostpointercapture({pointerId:1,type:'lostpointercapture'})
pointer('down',212);wave.update({...project},time);advance(300);pointer('up',212)
assert.deepEqual(seeks,[])
assert.equal(timers.size,0)
assert.equal(marks.length,3)

// Allow a little touch jitter. A stationary hold at the edge must not drift.
wave.fit()
wave.update(project,time=20,a=null,b=null)
wave.zoomBy(2)
pointer('down',100,42,1,'touch');pointer('move',104,43,1,'touch');advance(240);near(16)
pointer('up',104,43,1,'touch')
pointer('down',328);advance(250);advance(50);near(30);pointer('up',328)
pointer('down',114);wave.cancelGesture();advance(250);near(30)

// Edge scrolling continues without further pointer events, then stops.
wave.fit()
wave.update(project,time=20,a=null,b=null)
wave.zoomBy(2)
pointer('down',168);advance(230);near(20)
pointer('move',328);near(30)
advance(40);advance(40);assert(time>30)
pointer('move',8);const left=time
advance(40);assert(time<left)
pointer('up',8);const released=time
advance(500);near(released)
assert.equal(frames.size,0)
wave.fit()
pointer('down',88);advance(230);near(10)
pointer('move',168);pointer('up',168);near(20)
pointer('down',208);wave.destroy();advance(500);near(20)
assert.equal(timers.size,0)
Object.assign(globalThis,real)
delete globalThis.requestAnimationFrame
delete globalThis.cancelAnimationFrame
assert(box.removed)
console.log('Waveform zoom, gestures, markers, hold scrubbing, edge scrolling and playback passed')

const parts={clips:{childElementCount:0},headline:{value:''},fileInput:{files:[]}}
let destinations=[]
const doc={readyState:'interactive',getElementById:id=>parts[id],querySelector:()=>({textContent:'1.5'})}
const loc={href:'https://example.org/editor/?v=1.5.0',replace:url=>destinations.push(url)}
assert.ok(refreshLegacyShell(doc,loc))
assert.equal(destinations[0],'https://example.org/editor/?v=1.6.2')
parts.clips.childElementCount=1
assert.ok(!refreshLegacyShell(doc,loc))
parts.clips.childElementCount=0
parts.fileInput.files=[{}]
assert.ok(!refreshLegacyShell(doc,loc))
parts.fileInput.files=[]
parts.headline.value='My title'
assert.ok(!refreshLegacyShell(doc,loc))
parts.headline.value=''
assert.ok(!refreshLegacyShell(doc,{...loc,href:destinations[0]}))
doc.readyState='complete'
assert.ok(!refreshLegacyShell(doc,loc))
assert.equal(destinations.length,1)
console.log('Stale empty editor upgrades once and never replaces a loaded project or draft.')
