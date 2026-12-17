import assert from 'node:assert/strict'
import {planEffects} from './effects.mjs'

const word=(text,start,end=start+.3)=>({text,start,end})
const clip=(duration,options={})=>({
  width:1080,height:1920,segments:[[0,duration]],duration,
  chins:Array.from({length:duration*6},(_,i)=>({time:(i+.5)/6,x:.61,y:.4,top:.19,width:.31})),
  keptWords:[],levels:Array(duration*100).fill(-20),...options
})
const first=clip(12,{
  segments:[[4,9]],
  keptWords:[word('thousand',1),word('This',4.2),word('$1,200',5.4,6.1)]
})
const before=JSON.stringify(first)
const [p]=planEffects([first])
assert.equal(JSON.stringify(first),before)
assert.equal(p.events.length,1)
assert.equal(p.events[0].kind,'zoom')
assert.equal(p.at(0).scale,1)
assert.equal(p.at(1.6).scale,1.096)
assert.equal(p.at(3.5).scale,1)
assert.deepEqual(p.events,planEffects([first])[0].events)
assert.equal(planEffects([{...first,width:512,height:910}])[0].at(1.6).scale,1.03)
assert.equal(planEffects([{...first,width:720,height:1280}])[0].at(1.6).scale,1.064)

for(const override of [
  {baked:true},{chins:[]},{keptWords:[]},
  {chins:first.chins.filter(c=>c.time<4.5||c.time>6.5)},
  ...[{width:.73},{top:.01},{x:.1},{y:.85}].map(props=>({chins:first.chins.map(c=>({...c,...props}))}))
])assert.equal(planEffects([{...first,...override}])[0].events.length,0)

// A sustained accent can outweigh a neutral phrase, even with captions off.
const loud=clip(10,{keptWords:[word('This',.35),word('that',2),word('test',5),word('firm',7.4,7.9)]})
loud.levels.fill(-10,740,770)
const [stress]=planEffects([loud])
assert.equal(stress.at(5).scale,1)
assert(stress.at(7.6).scale>1)
assert.equal(planEffects([clip(1,{keptWords:[word('$500',.5)]})])[0].events.length,0)

const [a,b]=planEffects([clip(4),clip(5)])
assert.equal(a.events[0].kind,'transition')
assert.equal(a.events[0].id,b.events[0].id)
assert(Math.abs(a.at(4-1e-6).scale-b.at(0).scale)<1e-7)
assert.equal(b.at(.5).scale,1)
const [seam]=planEffects([clip(10,{segments:[[1,4],[5,9]]})])
assert.equal(seam.events.length,2)
assert.equal(seam.at(3).scale,1.058)
assert.equal(seam.events[0].id,seam.events[1].id)
assert.equal(planEffects([clip(8,{segments:[[0,3],[3.12,8]]})])[0].events.length,0)
const shortClips=planEffects(Array.from({length:10},()=>clip(2)))
const ids=new Set(shortClips.flatMap(t=>t.events.map(e=>e.id)))
assert(ids.size<=4)

for(const motion of [p,{at:t=>t<4?a.at(t):b.at(t-4)},seam,stress]){
  let previous=motion.at(0)
  for(let frame=0;frame<600;frame++){
    const current=motion.at(frame/60)
    const {scale,x,y}=current
    assert(scale>=1&&scale<=1.1)
    assert(x<=0&&y<=0&&x+scale>=1&&y+scale>=1)
    assert(Math.abs(scale-previous.scale)<.01)
    previous=current
  }
}
console.log('Automatic zooms, shared transitions, source timing, framing and resolution guards passed.')
