import assert from 'node:assert/strict'
import {normalize,revise,timeline,wordAt} from './captions.mjs'
import {autoSegments} from './editor.mjs'
import {plan,timeMap} from './pace.mjs'
const tone=n=>Array(n).fill(-15),quiet=n=>Array(n).fill(-68)
const levels=[...tone(80),...quiet(24),...tone(80),...quiet(60),...tone(80),...quiet(100),...tone(80)]
const info={duration:levels.length/100,levels}
const {cuts}=plan(levels,info.duration)
assert.equal(cuts.length,2)
assert.equal(autoSegments(info).length,3)
const map=timeMap(cuts)
for(const {a,b,from,to} of cuts){
  assert(Math.abs(map(from)-map(to))<1e-6)
  assert(Math.abs(map(b)-map(a)-.10)<1e-6)
  assert(Math.abs(b-to-2/30)<1e-6)
}
const base=normalize([{text:'Hi',start:0,end:.35},{text:'golf',start:.35,end:.6},{text:'club',start:.6,end:.72},{text:'noise',start:2,end:2.15},{text:'$85,000.',start:4.5,end:4.85}])
const revised=revise(base,'Hi Augusta noise $85,000.',info)
assert.equal(revised[1].start,.35)
assert(Math.abs(revised[1].end-.72)<1e-6)
assert.equal(revised.at(-1).start,4.5)
const track=timeline(revised,cuts,info.duration)
assert.equal(track.length,3)
assert.equal(wordAt(track,.55).text,'AUGUSTA')
assert.equal(wordAt(track,map(4.7)).text,'$85,000')
assert.equal(wordAt(track,1.5),null)
assert.equal(wordAt(timeline(revised,[],info.duration),4.55).text,'$85,000')
assert.equal(revise(base,'Hi my golf club noise $85,000.',info).length,6)
assert.equal(revise([], 'Hello there',info).length,2)
console.log('Rat Lab Auto Cut timing, caption edits, retained pauses and cut timing passed.')

import {placement} from './placement.mjs'
import {intersect,exclude,applyCuts} from './cuts.mjs'
import {visibleSpans} from './face.mjs'
import {retakes} from './retakes.mjs'
import {spans} from './asr/voice.mjs'

const chin=placement([{time:.1,x:.5,y:.32},{time:.25,x:.5,y:.32},{time:.4,x:.5,y:.32},
  {time:3.2,x:.55,y:.45},{time:3.36,x:.55,y:.45}],[{from:.5,to:3}])
assert(Math.abs(chin(.12).y-.372)<.001)
assert(Math.abs(chin(.78).y-.502)<.001)
assert.equal(placement()(.1).y,.43)
assert.deepEqual(intersect([[0,4],[6,9]],[[1,5],[8,10]]),[[1,4],[8,9]])
assert.deepEqual(exclude([[0,9]],[[1,4],[6,9]],9),[[0,1],[4,6]])
assert.deepEqual(visibleSpans([.05,.02,.05,.06,.06],1),[])
assert.equal(visibleSpans([.9,.9,.2,.1,.1,.9,.9],7/6).length,2)
assert.equal(visibleSpans([.9,.9,.2,.9,.9],5/6).length,1)
assert.equal(spans([0,.99,.5,.2,0,0,.8,0],.256).length,0)
assert.equal(spans([.99,.84,.96,.81,.96,.1,.08],.224).length,1)
const speech=text=>text.split(' ').map((text,i)=>({text,start:i*.3,end:i*.3+.3}))
const phrase='Watch the ball.'
const attempts=speech([phrase,phrase,phrase].join(' '))
const take={status:'ready',hasAudio:true,duration:2.7,words:attempts,baseSegments:[[0,2.7]],faces:[[0,2.7]],spoken:[[0,2.7]]}
applyCuts([take],{last:true,speech:true,faces:true})
assert.equal(take.keptWords.length,3)
assert(take.segments[0][0]>1.79)
applyCuts([take],{last:false,speech:true,faces:true})
assert.equal(take.keptWords.length,9)
take.faces=[]
applyCuts([take],{faces:true})
assert.equal(take.segments.length,0)
applyCuts([take],{faces:false})
assert.equal(take.keptWords.length,9)
assert.deepEqual(retakes([{words:speech('I love the blue. I love the red.'),duration:2.4}]),[[]])
console.log('Chin tracking, speech, visibility, final takes and reversible cuts passed.')

import {project,addRange} from './manual.mjs'
const filters={autoCut:true,last:true,speech:true,faces:true}
const original={...take,faces:[[0,2.7]],spoken:[[0,2.7]]}
const quietClip={status:'ready',duration:3,hasAudio:true,baseSegments:[[.4,1.7]],spoken:[],faces:[]}
const broll={status:'ready',duration:1,hasAudio:false,baseSegments:[],faces:[]}
const batch=[original,quietClip,broll]
applyCuts(batch,filters)
assert.equal(original.keptWords.length,3)
assert.deepEqual(quietClip.segments,[])
assert.deepEqual(broll.segments,[])
applyCuts(batch,{...filters,autoCut:false})
assert.equal(original.keptWords.length,9)
assert.deepEqual(quietClip.segments,[[0,3]])
assert.deepEqual(broll.segments,[[0,1]])
const full=project(batch)
addRange(full,1.95,2.15,{kind:'delete'})
addRange(full,2.2,2.7,{kind:'caption',x:.35,y:.68})
applyCuts(batch,{...filters,autoCut:false})
assert.deepEqual(original.segments,[[0,1.95],[2.15,2.7]])
const manualOnly=project(batch)
assert.equal(manualOnly.caption(manualOnly.toTime(original,2.45)).y,.68)
applyCuts(batch,filters)
assert.equal(original.keptWords.length,3)
assert.equal(original.segments.length,2)
assert.equal(original.segments[0][1],1.95)
assert.equal(original.segments[1][0],2.15)
const combined=project(batch)
assert.equal(combined.caption(combined.toTime(original,2.45)).y,.68)
applyCuts(batch,{...filters,autoCut:false})
assert.deepEqual(original.segments,[[0,1.95],[2.15,2.7]])
assert.equal(project(batch).duration,manualOnly.duration)
console.log('Master switch restores paused, silent and off camera footage while preserving manual edits.')
