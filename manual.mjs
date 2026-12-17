// Each source keeps only its own instructions. Rebuild project time from
// the retained footage whenever cuts, order, or speech settings change.
const EPS=1e-7
const MIN_SECTION=.05
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
const still=Object.freeze({scale:1,x:0,y:0})
let serial=0

// Drop tiny remnants next to a deletion, including ones introduced when
// automatic trimming changes. Leave the source edits untouched for undo.
export function manualCuts(clip){
  const ranges=[]
  for(const e of clip.edits||[]){
    if(e.kind!=='delete')continue
    let {from,to}=e
    for(const [a,b] of clip.segments){
      if(a<=from&&from<b&&from-a<MIN_SECTION)from=a
      if(a<to&&to<=b&&b-to<MIN_SECTION)to=b
    }
    if(to>from)ranges.push([from,to])
  }
  const merged=[]
  for(const [a,b] of ranges.sort((u,v)=>u[0]-v[0])){
    const last=merged.at(-1)
    if(last&&a-last[1]<MIN_SECTION)last[1]=Math.max(last[1],b)
    else merged.push([a,b])
  }
  return merged
}

// Seek to the next surviving frame at a seam. Source times inside a removed
// region map to the seam itself, so the playhead can never run backwards.
function firstAfter(arr,key,t){
  let lo=0,hi=arr.length
  while(lo<hi){
    const i=(lo+hi)>>1
    if(arr[i][key]<=t+EPS)lo=i+1
    else hi=i
  }
  return arr[Math.min(lo,arr.length-1)]
}

export function zoomAt(item,progress){
  if(!item)return still
  const p=item.ramp?clamp(progress,0,1):1
  const amount=(clamp(item.scale,1,3)-1)*p*p*(3-2*p)
  if(!amount)return still
  return {scale:1+amount,x:-amount*clamp(item.x??.5,0,1),y:-amount*clamp(item.y??.5,0,1)}
}

export function project(list){
  let duration=0
  const parts=[],byClip=new Map(),marks=[0],items=[],lastById=new Map()
  for(const [index,clip] of list.entries()){
    const group=[]
    byClip.set(clip,group)
    for(const [from,to] of clip.segments){
      if(to<=from)continue
      const start=duration
      duration+=to-from
      const p={clip,index,from,to,start,end:duration}
      parts.push(p)
      group.push(p)
    }
    marks.push(duration)
  }

  function at(time){
    if(!parts.length)return null
    const p=firstAfter(parts,'end',time)
    const source=clamp(p.from+(time-p.start),p.from,p.to)
    return {...p,source}
  }
  function toTime(clip,source){
    const group=byClip.get(clip)
    if(!group?.length)return null
    const p=firstAfter(group,'to',source)
    return clamp(p.start+(source-p.from),p.start,p.end)
  }

  for(const [clip,group] of byClip){
    if(!group.length)continue
    for(const {from,to,...item} of clip.edits||[]){
      if(Number.isSafeInteger(item.id))serial=Math.max(serial,item.id)
      const start=toTime(clip,from)
      if(item.kind==='delete'||item.kind==='split'){
        marks.push(start)
        continue
      }
      const end=toTime(clip,to)
      if(end-start<EPS)continue
      // A range across files is a single animation unless reordering has
      // inserted unrelated footage between its surviving pieces.
      const prev=lastById.get(item.id)
      if(prev&&Math.abs(prev.end-start)<EPS)prev.end=end
      else{
        const piece={...item,start,end}
        lastById.set(item.id,piece)
        items.push(piece)
      }
    }
  }
  marks.sort((a,b)=>a-b)
  const boundaries=marks.filter((v,i)=>!i||v-marks[i-1]>EPS)
  const layers=items.slice().sort((a,b)=>a.id-b.id)
  items.sort((a,b)=>a.start-b.start||a.id-b.id)
  const active=(item,time)=>time+EPS>=item.start&&time+EPS<item.end
  function latest(kind,time,excludedId){
    for(let i=layers.length-1;i>=0;i--){
      const item=layers[i]
      if(item.id!==excludedId&&item.kind===kind&&active(item,time))return item
    }
    return null
  }
  const caption=(time,excludedId)=>latest('caption',time,excludedId)
  function zoom(time,excludedId){
    const item=latest('zoom',time,excludedId)
    return item?zoomAt(item,(time-item.start)/(item.end-item.start)):still
  }
  function titles(time,excludedId){
    const visible=[]
    for(const item of layers){
      if(item.id===excludedId||item.kind!=='text'||!active(item,time))continue
      const duration=item.end-item.start
      visible.push({...item,duration,progress:clamp((time-item.start)/duration,0,1)})
    }
    return visible
  }
  return {duration,parts,boundaries,items,at,toTime,zoom,titles,caption}
}

function store(clip,edit){
  clip.edits=[...(clip.edits||[]),edit]
  return edit.id
}

export function split(timeline,time){
  if(!Number.isFinite(time)||time<=0||time>=timeline.duration||
    timeline.boundaries.some(t=>Math.abs(t-time)<MIN_SECTION))return null
  const {clip,source}=timeline.at(time)
  return store(clip,{kind:'split',id:++serial,from:source,to:source})
}

export function addRange(timeline,start,end,item){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<=EPS||
    !['zoom','text','caption','delete'].includes(item.kind))return null
  const spans=new Map()
  for(const p of timeline.parts){
    const a=Math.max(start,p.start),b=Math.min(end,p.end)
    if(b-a<=EPS)continue
    const from=a-p.start<EPS?p.from:p.from+(a-p.start)
    const to=p.end-b<EPS?p.to:p.from+(b-p.start)
    // Opposite sides of a seam refer to distinct source endpoints.
    spans.set(p.clip,{from:spans.get(p.clip)?.from??from,to})
  }
  if(!spans.size)return null
  const id=++serial
  const {start:_start,end:_end,...props}=item
  for(const [clip,{from,to}] of spans)store(clip,{...props,id,from,to})
  return id
}

export function removeItem(clips,id){
  for(const c of clips)if(c.edits)c.edits=c.edits.filter(e=>e.id!==id)
}
