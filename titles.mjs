import {templates,entranceProgress,enter,paintTemplate} from './templates.mjs?v=1.6.5'
export {animations} from './templates.mjs?v=1.6.5'

// Title positions use normalized frame coordinates. Animation time is relative
// to the selected range so scrubbing and encoding produce the same frame.
export const fonts = [
  {id:'caption', label:'Montserrat Black Italic'},
  {id:'anton', label:'Anton'},
  {id:'inter', label:'Inter Bold'},
  {id:'archivo', label:'Archivo Black'},
  {id:'serif', label:'Classic Serif'},
  {id:'mono', label:'Monospace'}
]
export const styles = [
  ...templates,
  {id:'punch', label:'Punch', font:'caption'},
  {id:'flash', label:'Flash', font:'anton'},
  {id:'headline', label:'Headline', font:'anton'},
  {id:'score', label:'Scorecard', font:'archivo'},
  {id:'type', label:'Typewriter', font:'mono'},
  {id:'fade', label:'Editorial', font:'serif'},
  {id:'marker', label:'Highlight', font:'inter'},
  {id:'neon', label:'Neon', font:'caption'},
  {id:'stamp', label:'Stamp', font:'archivo'},
  {id:'clean', label:'Clean', font:'inter'}
]
const families = {
  caption:'100px Caption, sans-serif',
  anton:'100px Hook, sans-serif',
  inter:'800 100px Inter, sans-serif',
  archivo:'900 100px Archivo, sans-serif',
  serif:'bold 100px Georgia, "Times New Roman", serif',
  mono:'bold 100px "Courier New", monospace'
}
const layouts=new Map()
let loading
export async function loadTitleFonts(){
  if(typeof document==='undefined'||!document.fonts)return
  loading??=Promise.all(['100px Caption','100px Hook','800 100px Inter','900 100px Archivo']
    .map(font=>document.fonts.load(font))).then(loaded=>{
      if(loaded.some(faces=>!faces.length))throw Error('A title font did not load. Reconnect and try again.')
      layouts.clear()
    }).catch(e=>{loading=null;throw e})
  await loading
}

const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null
const letters=s=>segmenter?Array.from(segmenter.segment(s),v=>v.segment):Array.from(s)
const ease=p=>1-(1-clamp(p,0,1))**3
const unit=100

// Measure at one reference size. The same wrap and line breaks work at any
// video resolution. Reserve room for decoration, italic overhang and motion.
function layout(ctx,text,aspect,size,style,thumbnail){
  const kind=style.id
  const key=JSON.stringify([ctx.font,text,aspect,size,kind,thumbnail])
  if(layouts.has(key))return layouts.get(key)
  const wanted=Math.min(1,(thumbnail?3.2:1.65)/aspect)*(thumbnail ? .145 : .095)*size/unit
  const limit=Math.max(.81/wanted,Math.sqrt(ctx.measureText(text).width*116*aspect*3))
  const rows=[]
  for(const paragraph of text.split(/\r?\n/)){
    let line=''
    for(const word of paragraph.trim().split(/\s+/)){
      const next=line?line+' '+word:word
      if(line&&!thumbnail&&ctx.measureText(next).width>limit){rows.push(line);line=word}
      else line=next
    }
    rows.push(line)
  }
  let width=0,ascent=0,descent=0
  const lines=rows.map(row=>{
    const m=ctx.measureText(row)
    width=Math.max(width,m.width,2*(m.actualBoundingBoxLeft||0),2*(m.actualBoundingBoxRight||0))
    ascent=Math.max(ascent,m.actualBoundingBoxAscent||0)
    descent=Math.max(descent,m.actualBoundingBoxDescent||0)
    const chars=letters(row)
    return {row,advance:m.width,chars,count:chars.filter(c=>c.trim()).length}
  })
  ascent=ascent||74
  const pitch=Math.max(116,ascent+descent+22)
  const height=pitch*(rows.length-1)+ascent+descent
  const angle=kind==='stamp'?-.069:kind==='marker'?-.027:style.tilt||0
  const padW=width+100,padH=height+88
  const boxW=padW+Math.abs(Math.sin(angle))*padH
  const boxH=padH+Math.abs(Math.sin(angle))*padW
  const maxScale=kind==='stamp'?1.17:kind==='punch'?1.07:style.intro==='slam'?1.16:1
  const s=Math.min(wanted,.92/(boxW*maxScale),(thumbnail ? .76 : .29)/(aspect*boxH*maxScale))
  const count=lines.reduce((n,l)=>n+l.count,0)
  const result={count,width,height,pitch,lines,ascent,angle,s,boxW:boxW*maxScale,boxH:boxH*maxScale}
  if(layouts.size>=64)layouts.delete(layouts.keys().next().value)
  layouts.set(key,result)
  return result
}

function rect(c,w,h,r,fill,stroke,thickness=0){
  c.beginPath()
  if(r&&c.roundRect)c.roundRect(-w/2,-h/2,w,h,r)
  else c.rect(-w/2,-h/2,w,h)
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.strokeStyle=stroke;c.lineWidth=thickness;c.stroke()}
}

export function drawTitle(ctx,w,h,item,progress=.5,duration=2){
  const style=styles.find(s=>s.id===item.style)||styles.find(s=>s.id==='punch')
  const kind=style.id
  const raw=String(item.text??'').trim()
  if(!raw||!(w>0&&h>0))return null
  const text=style.mixed||['type','fade','clean','marker'].includes(kind)?raw:raw.toUpperCase()
  const font=Object.hasOwn(families,item.font)?item.font:style.font
  const size=clamp(Number(item.size)||1,.65,1.6)
  const auto=!item.animation||item.animation==='auto'
  const time=clamp(progress,0,1)
  const p=auto?time:.5
  const seconds=Math.max(.01,duration)
  const intro=clamp(p/Math.min(.38,.32/seconds),0,1)
  const appear=ease(intro)
  const outro=ease((1-p)/Math.min(.23,.17/seconds))
  ctx.save()
  try{
    ctx.textAlign='center'
    ctx.textBaseline='alphabetic'
    ctx.font=families[font]
    ctx.lineJoin='round'
    const metrics=layout(ctx,text,w/h,size,style,!!item.thumbnail)
    const {width,height,pitch,lines,ascent,angle,s,boxW,boxH}=metrics
    const scale=w*s,bw=boxW*scale/w,bh=boxH*scale/h
    const x=clamp(item.x??.5,.028+bw/2,.972-bw/2)
    const y=clamp(item.y??.19,.025+bh/2,.975-bh/2)
    let zoom=1,dy=0
    if(kind==='punch')zoom=.73+.27*appear+.078*Math.sin(Math.PI*intro)
    if(kind==='stamp')zoom=1+.17*(1-appear)
    if(kind==='headline'||kind==='score')dy=18*(1-appear)
    if(['fade','clean','neon','score','headline'].includes(kind))ctx.globalAlpha*=appear*outro
    ctx.translate(x*w,y*h)
    ctx.scale(scale*zoom,scale*zoom)
    ctx.translate(0,dy)
    ctx.rotate(angle)
    if(style.intro||!auto){
      const motion=auto?style.intro:item.animation
      const t=entranceProgress(motion,time,seconds)
      enter(ctx,motion,t,boxW,boxH)
      if(style.intro){
        paintTemplate(ctx,style,metrics,scale,motion,t)
        return {x,y,width:bw,height:bh}
      }
    }
    let ink='#fff',edge='',weight=0,shadow=false
    const panelW=width+62,panelH=height+45
    switch(kind){
      case 'punch':
        ink='#00ff99';edge='#030303';weight=25;shadow=true
        break
      case 'flash': {
        // One brief local flash on entry, with no repeated strobing.
        ctx.save()
        ctx.transform(1,0,-Math.min(.075,26/panelH),1,0,0)
        rect(ctx,panelW,panelH,5,'#cf1825','#24090e',4)
        ctx.globalAlpha*=1-ease(intro*1.75)
        rect(ctx,panelW,panelH,5,'#fff4d6')
        ctx.restore()
        ink=intro<.12?'#251516':'#fff'
        break
      }
      case 'headline':
        edge='#080809';weight=16;shadow=true
        ctx.fillStyle='#ec242b'
        ctx.fillRect(-width/2,height/2+18,width*appear,11)
        break
      case 'score':
        rect(ctx,panelW+18,panelH+14,9,'#fffae7','#143e33',5)
        rect(ctx,panelW-1,panelH-5,3,null,'#26624c',2.8)
        ink='#114433'
        break
      case 'type':
        rect(ctx,panelW+12,panelH,10,'rgba(9,10,10,.91)')
        ink='#ffe59b'
        break
      case 'fade':
        ink='#fff7e0';edge='rgba(19,15,11,.82)';weight=6
        ctx.shadowColor='rgba(0,0,0,.85)';ctx.shadowBlur=scale*12
        ctx.fillStyle='#f5d187'
        for(const dir of [-1,1])ctx.fillRect(-width*.35,dir*(height/2+19)-1.8,width*.7,3.6)
        break
      case 'marker':
        ctx.beginPath()
        ctx.rect(-panelW/2,-panelH/2,panelW*(.085+.915*appear),panelH)
        ctx.clip()
        rect(ctx,panelW,panelH-7,4,'#f9e04c')
        ink='#141311'
        break
      case 'neon':
        ctx.shadowColor='#08ffcc';ctx.shadowBlur=scale*20
        edge='#083c38';weight=13;ink='#bcfff4'
        break
      case 'stamp':
        rect(ctx,panelW+14,panelH+8,10,'#aa1921','#380608',3)
        rect(ctx,panelW-4,panelH-10,4,null,'#fff3d0',4)
        ink='#fff3d0'
        break
      case 'clean':
        rect(ctx,panelW,panelH+4,22,'rgba(12,12,14,.82)')
        break
    }
    const total=lines.reduce((n,l)=>n+l.chars.length,0)
    let shown=Math.max(1,Math.ceil(total*p/Math.min(.46,.82/seconds)))
    for(const [i,line] of lines.entries()){
      const baseline=ascent-height/2+i*pitch
      if(kind==='type'){
        ctx.textAlign='left'
        const fragment=line.chars.slice(0,shown).join('')
        ctx.fillStyle=ink
        ctx.fillText(fragment,-line.advance/2,baseline)
        shown-=line.chars.length
        if(shown<=0){
          if(p<.46)ctx.fillRect(-line.advance/2+ctx.measureText(fragment).width+5,baseline-74,5,82)
          break
        }
        continue
      }
      if(edge){
        ctx.lineWidth=weight
        ctx.strokeStyle=edge
        if(shadow)ctx.strokeText(line.row,5,baseline+7)
        ctx.strokeText(line.row,0,baseline)
      }
      ctx.fillStyle=ink
      ctx.fillText(line.row,0,baseline)
    }
    return {x,y,width:bw,height:bh}
  }finally{ctx.restore()}
}
