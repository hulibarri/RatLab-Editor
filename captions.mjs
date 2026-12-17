import {timeMap,profile} from './pace.mjs'

const clean=s=>s.toUpperCase().replace(/[“”"()[\]{}]/g,'').replace(/^[.,!?;:]+|[.,!?;:]+$/g,'')
const tokenize=s=>s.trim().split(/\s+/).filter(t=>clean(t).length)
const weight=t=>Math.pow(Math.min(14,t.length+1),.68)
const split=(tokens,a,b)=>{
  const w=tokens.map(weight),sum=w.reduce((s,n)=>s+n,0)
  let cursor=a
  return tokens.map((text,i)=>{
    const start=cursor
    cursor+=(b-a)*w[i]/sum
    return {text,start,end:cursor}
  })
}
export function normalize(words){
  return words.flatMap(({text,start,end})=>split(tokenize(text),start,end))
}
// Keep recognized words anchored to source time. Only redistribute the changed
// span, so correcting an early name doesn't move words later in the clip.
export function revise(base,text,info){
  const next=tokenize(text),n=base.length,m=next.length
  if(!m)return []
  function estimate(){
    const gate=profile(info.levels).base
    const spoken=[]
    for(let i=0;i<info.levels.length;i++)if(info.levels[i]>gate)spoken.push(i*.01)
    if(!spoken.length)return split(next,0,info.duration)
    return split(next,0,spoken.length).map(w=>({text:w.text,
      start:spoken[Math.floor(w.start)]??0,end:Math.min(info.duration,(spoken[Math.max(0,Math.ceil(w.end)-1)]??spoken.at(-1))+.01)}))
  }
  if(!n)return estimate()
  if(n===m)return base.map((w,i)=>({...w,text:next[i]}))
  if(n*m>6000000)return estimate()
  const score=Array.from({length:n+1},()=>new Uint16Array(m+1))
  const a=base.map(w=>clean(w.text)),b=next.map(clean)
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--){
    score[i][j]=a[i]===b[j]?score[i+1][j+1]+1:Math.max(score[i+1][j],score[i][j+1])
  }
  const out=[]
  let x=0,y=0
  function join(i,j){
    let from=base[x]?.start??info.duration, to=base[i-1]?.end??0
    if(y<j){
      if(i===x){
        from=out.at(-1)?.end??0
        to=base[i]?.start??info.duration
        if(to-from<.075*(j-y)){
          if(out.length){
            const prev=out.pop()
            out.push(...split([prev.text,...next.slice(y,j)],prev.start,to))
          }else if(i<n){
            out.push(...split(next.slice(y,j+1),0,base[i].end))
            return
          }
        }else out.push(...split(next.slice(y,j),from,to))
      }else out.push(...split(next.slice(y,j),from,to))
    }
    if(i<n)out.push({...base[i],text:next[j]})
  }
  for(let i=0,j=0;i<n&&j<m;){
    if(a[i]===b[j]){join(i,j);x=++i;y=++j}
    else if(score[i+1][j]>=score[i][j+1])i++
    else j++
  }
  join(n,m)
  return out
}

export function timeline(words,cuts,duration,delay=0){
  const map=timeMap(cuts),limit=map(duration)
  const items=[]
  for(const w of words){
    const a=map(w.start),b=map(w.end)
    if(b-a<.001)continue
    const start=Math.max(0,a+delay),end=Math.min(limit,b+delay)
    if(end>start)items.push({text:clean(w.text),start,end})
  }
  if(items[0]?.start<.18)items[0].start=0
  // Give very fast words a few frames and fill small gaps between neighbors.
  const min=Math.min(.083,limit/Math.max(1,items.length))
  for(let i=items.length-1,edge=limit;i>=0;i--){
    items[i].start=Math.max(i*min,Math.min(items[i].start,edge-min))
    edge=items[i].start
  }
  for(let i=0;i<items.length;i++){
    const w=items[i],next=items[i+1]?.start??limit
    if(i)w.start=Math.max(w.start,items[i-1].start+min)
    w.end=Math.min(next,Math.max(w.end+.065,w.start+min))
    if(next-w.end<.25)w.end=next
  }
  for(let i=0;i<items.length;i++){
    const w=items[i],next=items[i+1]?.start??limit
    w.end=Math.min(next,Math.max(w.end,w.start+min))
  }
  return items
}
export function wordAt(words,t){
  let l=0,r=words.length
  while(l<r){const k=(l+r)>>1;if(words[k].start<=t)l=k+1;else r=k}
  return l&&words[l-1].end>t?words[l-1]:null
}
export async function loadFonts(){
  const faces=await Promise.all(['Caption','Hook'].map(f=>document.fonts.load('100px '+f)))
  if(faces.some(list=>!list.length))throw Error('Could not load captions.')
}
function letter(c,text,width,height,y,scale,hook=false,x=.5){
  const unit=Math.min(width,height*1.1)
  const size=unit*(hook?.092:.061)
  c.save()
  c.font='100px '+(hook?'Hook':'Caption')
  c.textAlign='center';c.textBaseline='alphabetic'
  const measure=c.measureText(text)
  const s=Math.min(size/100,width*(hook?.685:.86)/Math.max(1,measure.width))*scale
  const edge=Math.min(width*.5,measure.width*s*.5+size*.47)
  const center=Math.max(edge,Math.min(width-edge,width*x))
  c.translate(center,height*y)
  c.scale(hook?s*1.15:s,s)
  if(hook)c.transform(1,0,-.19,1,0,0)
  const mid=(c.measureText('H').actualBoundingBoxAscent||72)*.5
  c.lineJoin='round';c.lineCap='round'
  c.strokeStyle='#030303'
  if(hook){
    c.lineWidth=35;c.strokeStyle='#fff'
    c.shadowColor='#fff';c.shadowBlur=27*s
    c.strokeText(text,0,mid);c.shadowBlur=0
    c.strokeStyle='#000';c.lineWidth=28
  }else{
    c.lineWidth=38
    c.strokeText(text,8,mid+8)
    c.lineWidth=31
  }
  c.strokeText(text,0,mid)
  c.fillStyle=hook?'#fff':'#00ff99'
  if(hook){c.strokeStyle='#fff';c.lineWidth=3;c.strokeText(text,0,mid)}
  c.fillText(text,0,mid)
  c.restore()
  return {x:center/width,y,width:2*edge/width,height:size*1.4/height}
}
export function painter(words,options,cuts,duration){
  const track=timeline(words,cuts,duration,options.delay)
  const headline=options.headline.trim().toUpperCase()
  return (ctx,w,h,time)=>{
    if(headline&&time<2.8){
      const piece=headline.slice(0,Math.max(1,Math.ceil(headline.length*time/.8)))
      letter(ctx,piece,w,h,.20,1,true)
    }
    const item=wordAt(track,time)
    if(!item)return
    const p=Math.min(1,(time-item.start)/Math.min(.095,(item.end-item.start)*.6))
    const pop=1-.15*(1-p)**3+.06*Math.sin(Math.PI*p)
    const pos=typeof options.position==='function'?options.position(time):{x:.5,y:options.position??.43}
    return letter(ctx,item.text,w,h,pos.y,pop,false,pos.x)
  }
}
