import assert from 'node:assert/strict'
import {drawTitle,styles,fonts,loadTitleFonts} from './titles.mjs'

assert.equal(styles.length,10)
assert.equal(new Set(styles.map(s=>s.id)).size,10)
assert.equal(new Set(fonts.map(f=>f.id)).size,fonts.length)
assert.ok(styles.every(s=>fonts.some(f=>f.id===s.font)))
await loadTitleFonts()

// Minimal canvas recorder so these checks run without a browser or packages.
function render(item,progress=.5,w=1080,h=1920){
  const text=[],ops=[]
  let depth=0
  const ctx={
    globalAlpha:1,
    save(){depth++},restore(){depth--},
    measureText(row){return {width:[...row].length*62,actualBoundingBoxAscent:75,actualBoundingBoxDescent:12}},
    fillText(s,x,y){text.push([s,x,y])}
  }
  for(const name of ['beginPath','rect','roundRect','fill','stroke','clip','translate','scale','rotate','transform','fillRect','strokeText']){
    ctx[name]=(...args)=>{
      assert(args.every(a=>typeof a==='string'||Number.isFinite(a)))
      ops.push([name,...args])
    }
  }
  const bounds=drawTitle(ctx,w,h,item,progress,2)
  assert.equal(depth,0)
  return {bounds,text,ops,font:ctx.font}
}
assert.equal(render({text:'   '}).bounds,null)
for(const style of styles){
  const item={style:style.id,text:'First\nNext'}
  const mid=render(item)
  assert.deepEqual(mid.text.map(([s])=>s.toLowerCase()),['first','next'])
  assert.deepEqual(render(item),mid)
  assert.equal(new Set(fonts.map(f=>render({...item,font:f.id}).font)).size,fonts.length)
  const card=render({...item,thumbnail:true},.5,450,150)
  assert(card.bounds.height>render(item,.5,450,150).bounds.height)
  for(const [w,h] of [[1080,1920],[1920,1080],[320,320]]){
    for(const t of [0,.09,.5,.92,1]){
      const edge={...item,size:1.6,x:-1,y:1.5,text:'Segment '.repeat(12)}
      const {bounds,text}=render(edge,t,w,h)
      const {x,y,width,height}=bounds
      assert(width>0&&height>0)
      assert(x-width/2>=.02&&x+width/2<=.98)
      assert(y-height/2>=.02&&y+height/2<=.98)
      if(t===.5)assert.equal(text.map(([s])=>s).join(' ').toLowerCase(),edge.text.trim().toLowerCase())
    }
  }
}
const type={style:'type',text:'Quick'}
assert.equal(render(type,.01).text[0][0],'Q')
assert.equal(render(type).text[0][0],'Quick')
assert.equal(render(type,.01).text[0][1],render(type).text[0][1])
const single={text:'Hello',style:'clean',x:.54,y:.68}
const {bounds}=render(single)
assert.equal(bounds.x,single.x)
assert.equal(bounds.y,single.y)
assert(bounds.width<render({...single,size:1.4}).bounds.width)
console.log('Ten title templates, six fonts, timing, text wrapping, size and position passed.')
