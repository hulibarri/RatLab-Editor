import assert from 'node:assert/strict'
import {drawFootage,zoomAudit,compareZoom} from './framing.mjs'
import {project,addRange} from './manual.mjs'
import {exportKey} from './export.mjs'

const clips=[{id:1,segments:[[0,1],[2,3]]},{id:2,segments:[[1,4]]}]
const settings={res:0,quality:'high',captions:true}
const key=()=>exportKey(clips,settings,'')
const initial=key(),timeline=project(clips)
assert.equal(zoomAudit(timeline),null)
addRange(timeline,0,1,{kind:'zoom',scale:2,x:.25,y:.5})
addRange(timeline,1,4,{kind:'zoom',scale:3,ramp:true,x:.5,y:.2})
const edited=project(clips),audit=zoomAudit(edited)
assert.equal(audit.count,2)
assert.notEqual(key(),initial)
assert.notEqual(key(),exportKey(clips.toReversed(),settings,''))
await assert.rejects(audit.verify(null),/No frame received a zoom/)

// A zoom is applied to the destination even if the decoder ignores source
// crops. A saved state and clip keep graphics and letterbox bars unaffected.
function check(t,kx,ky){
  let stack=0,clip=null,dx=0,dy=0,scale=1
  const ctx={
    save(){stack++},restore(){stack--},fillRect(){},beginPath(){},
    rect(...r){clip=r},clip(){},translate(x,y){dx=x;dy=y},
    scale(x,y){assert.equal(x,y);scale=x}
  }
  const view=edited.zoom(t),w=kx*1080,h=ky*1920
  const frame={draw(c,...args){
    assert.equal(c,ctx)
    assert.equal(args.length,4)
    assert.deepEqual(args.slice(2),[w,h])
    assert.equal(scale,view.scale)
    assert.equal(dx+args[0],(1080-w)/2+w*view.x)
    assert.equal(dy+args[1],(1920-h)/2+h*view.y)
  }}
  drawFootage(ctx,frame,1080,1920,{kx,ky},view)
  assert.equal(stack,0)
  if(view.scale>1&&(kx<1||ky<1))assert.deepEqual(clip,[(1080-w)/2,(1920-h)/2,w,h])
}
for(let i=0;i<301;i++){
  for(const [kx,ky] of [[1,1],[.7,1],[1,.5]])check(i/60,kx,ky)
}
assert.equal(edited.zoom(2.5).scale,2)
assert.equal(edited.zoom(4).scale,1)
const pixels=(fn)=>{
  const data=new Uint8ClampedArray(96*96*4)
  for(let y=0;y<96;y++)for(let x=0;x<96;x++){
    const i=(y*96+x)*4
    data.fill(fn(x,y),i,i+3)
  }
  return data
}
const scene=(x,y)=>(Math.floor(x/8)+Math.floor(y/11))%2?174:31
const source=pixels(scene)
const zoom={scale:2,x:-.25,y:-.5}
for(const ky of [1,.5]){
  const ref={source,zoom,kx:1,ky}
  const map=y=>Math.floor((y+.5-48)/ky+48)
  const plain=pixels((x,y)=>scene(x,map(y)))
  const cropped=pixels((x,y)=>scene((x+24)/2,(map(y)+48)/2)+3)
  assert.equal(compareZoom(ref,plain),'missing')
  assert.equal(compareZoom(ref,cropped),'matched')
  assert.equal(compareZoom({...ref,source:pixels(()=>0)},pixels(()=>0)),'unclear')
}
console.log('Export geometry, slow zoom across joins, stale results and missing zoom detection passed.')
