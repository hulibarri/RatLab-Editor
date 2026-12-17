import assert from 'node:assert/strict'
import {projection,runAt} from './projection.mjs'

const clip=(id,...segments)=>({id,segments})
const base=[clip(1,[1,3],[5,9]),clip(2,[0,4]),clip(3,[2,3],[8,10])]
const copy=JSON.stringify(base)
assert.deepEqual(projection(base,base),[{start:0,end:13,from:0,to:13}])
const first=[clip(1,[2,3],[5,6],[7,9]),clip(2,[0,4]),clip(3,[2,3],[8,9])]
const runs=projection(base,first)
assert.deepEqual(runs,[
  {start:0,end:2,from:1,to:3},
  {start:2,end:10,from:4,to:12}
])
const second=[clip(1,[2,3],[5,6],[7,8]),clip(3,[8,9])]
assert.deepEqual(projection(first,second),[
  {start:0,end:3,from:0,to:3},
  {start:3,end:4,from:9,to:10}
])
assert.deepEqual(projection(base,second),[
  {start:0,end:2,from:1,to:3},
  {start:2,end:3,from:4,to:5},
  {start:3,end:4,from:11,to:12}
])
assert.equal(projection(second,first),null)
assert.equal(JSON.stringify(base),copy)
assert.equal(runAt(runs,-9),runs[0])
assert.equal(runAt(runs,1.999),runs[0])
assert.equal(runAt(runs,2),runs[1])
assert.equal(runAt(runs,10),runs[1])
assert.equal(runAt(runs,20),runs[1])
assert.equal(runAt([],0),null)
for(const invalid of [
  [clip(1,[2,6])],[clip(1,[4,5.25])],[clip(1,[1,3.01])],
  [clip(1,[0,2])],[clip(2,[0,3]),clip(1,[1,2])],[clip(4,[0,1])],
  [clip(1,[1,2],[1.9,2.5])],[clip(2,[2,3],[0,1])],[clip(1,[2,2])],
  [clip(2,[NaN,2])],[clip(2,[0,Infinity])],[{}],[],null
])assert.equal(projection(base,invalid),null)
assert.equal(projection([clip(2,[3,1])],first),null)

const adjacent=projection([clip(1,[0,.1+.2],[.3,1])],[clip(1,[.1,.8])])
assert.equal(adjacent.length,1)
assert.equal(adjacent[0].from,.1)
assert.equal(adjacent[0].to,.8)
const precise=projection([clip(7,[0,.3],[.9,2])],[clip(7,[0,.1+.2],[.9,1],[1.5,2])])
assert.equal(precise.length,2)
assert.ok(Math.abs(precise[0].to-.4)<1e-12)
assert.equal(runAt(precise,.4),precise[1])
assert.equal(runAt(precise,.4-1e-12),precise[1])
assert.ok(Math.abs(precise[1].from-.9)<1e-12)
console.log('Joined preview mapping, repeated deletions, coverage and seam selection passed.')
