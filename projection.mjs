// Same seam tolerance as the editor's source timeline.
const EPS=1e-7

// Attach cumulative times without changing the clip's source ranges.
// Adjacent source spans are equivalent to one span even if split differently.
function spans(list){
  if(!Array.isArray(list))return null
  const parts=[]
  let end=0
  for(const clip of list){
    if(clip?.id==null||!Array.isArray(clip.segments))return null
    for(const segment of clip.segments){
      if(!Array.isArray(segment))return null
      const [from,to]=segment
      if(!Number.isFinite(from)||!Number.isFinite(to)||from< -EPS||to<=from)return null
      const start=end
      end+=to-from
      const last=parts.at(-1)
      if(last?.id===clip.id){
        if(from<last.to-EPS)return null
        if(Math.abs(from-last.to)<=EPS){
          last.to=to;last.end=end
          continue
        }
      }
      parts.push({id:clip.id,from,to,start,end})
    }
  }
  return parts
}

// Map a timeline containing further deletions onto a previously joined file.
// Both cursors only advance. A restored source gap or a reordered clip needs
// another base. Existing cuts are already continuous in the joined file.
export function projection(baseList,list){
  const base=spans(baseList),edited=spans(list)
  if(!base?.length||!edited?.length)return null
  const runs=[]
  let i=0
  for(const piece of edited){
    while(i<base.length&&(base[i].id!==piece.id||base[i].to<=piece.from))i++
    const p=base[i]
    if(!p||piece.from<p.from-EPS||piece.to>p.to+EPS)return null
    const from=Math.abs(piece.from-p.from)<=EPS?p.start:p.start+(piece.from-p.from)
    const to=Math.abs(piece.to-p.to)<=EPS?p.end:p.start+(piece.to-p.from)
    const last=runs.at(-1)
    if(last&&from<last.to-EPS)return null
    if(last&&Math.abs(from-last.to)<=EPS){
      last.to=to;last.end=piece.end
    }else{
      runs.push({start:piece.start,end:piece.end,from,to})
    }
  }
  return runs
}

// At the exact cut use the first surviving frame on the right.
export function runAt(runs,time){
  if(!runs?.length)return null
  let lo=0,hi=runs.length-1
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(runs[mid].end<=time+EPS)lo=mid+1
    else hi=mid
  }
  return runs[lo]
}
