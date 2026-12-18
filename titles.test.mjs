import assert from 'node:assert/strict'
import {drawTitle,styles,fonts,animations,loadTitleFonts} from './titles.mjs'

assert.equal(styles.length,30)
assert.equal(new Set(styles.map(s=>s.id)).size,styles.length)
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
      ops.push([name,...args,ctx.globalAlpha])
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

// A preset should always have the same final look with motion disabled.
// A selected animation can also replace a preset's native entrance.
for(const {id:style} of styles){
  const item={text:'Insane Initiation!',style}
  const settled=render(item,.5)
  assert.deepEqual(render({...item,animation:'auto'},.5),settled)
  for(const [animation] of animations){
    const custom={...item,animation}
    assert.deepEqual(render(custom,.5),settled)
    if(animation==='still')for(const p of [0,.06,.33,.95,1])assert.deepEqual(render(custom,p),settled)
    else if(animation!=='auto')assert.deepEqual(render(custom,.05).bounds,settled.bounds)
  }
  if(style!=='default')assert.notDeepEqual(render(item,.04),settled)
}
for(const style of ['show','cloud','chapter','vlogger','inner','simple']){
  const item={text:'Flag 🇺🇸\nOpen',style}
  const early=render(item,.04)
  assert(early.text.length>0&&early.text.length<9)
  const middle=render(item,.22)
  assert.deepEqual(middle,render(item,.22))
  assert.equal(middle.text.filter(([t])=>t.includes('🇺')).every(([t])=>t==='🇺🇸'),true)
  assert.deepEqual(middle.bounds,render(item).bounds)
}
console.log('All 30 text templates, 8 animation choices, 6 fonts, timing, wrapping and position passed.')
