import assert from 'node:assert/strict'
import {normalize,revise,timeline,wordAt} from './captions.mjs'
import {pinehurst} from './editor.mjs'
import {plan,timeMap} from './pace.mjs'
const tone=n=>Array(n).fill(-15),quiet=n=>Array(n).fill(-68)
const levels=[...tone(80),...quiet(24),...tone(80),...quiet(60),...tone(80),...quiet(100),...tone(80)]
const info={duration:levels.length/100,levels}
const {cuts}=plan(levels,info.duration)
assert.equal(cuts.length,2)
assert.equal(pinehurst(info).length,3)
const map=timeMap(cuts)
for(const {a,b,from,to} of cuts){
  assert(Math.abs(map(from)-map(to))<1e-6)
  assert(Math.abs(map(b)-map(a)-.10)<1e-6)
  assert(Math.abs(b-to-2/30)<1e-6)
}
const base=normalize([{text:'Hi',start:0,end:.35},{text:'golf',start:.35,end:.6},{text:'club',start:.6,end:.72},{text:'noise',start:2,end:2.15},{text:'$85,000.',start:4.5,end:4.85}])
const revised=revise(base,'Hi Pinehurst noise $85,000.',info)
assert.equal(revised[1].start,.35)
assert(Math.abs(revised[1].end-.72)<1e-6)
assert.equal(revised.at(-1).start,4.5)
const track=timeline(revised,cuts,info.duration)
assert.equal(track.length,3)
assert.equal(wordAt(track,.55).text,'PINEHURST')
assert.equal(wordAt(track,map(4.7)).text,'$85,000')
assert.equal(wordAt(track,1.5),null)
assert.equal(wordAt(timeline(revised,[],info.duration),4.55).text,'$85,000')
assert.equal(revise(base,'Hi my golf club noise $85,000.',info).length,6)
assert.equal(revise([], 'Hello there',info).length,2)
console.log('Pinehurst pacing, caption edits, retained pauses and cut timing passed.')
