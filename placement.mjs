import {timeMap} from './pace.mjs'
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))

// Stabilize detections in source time so cutting a retake cannot average
// two distant head positions together. At cuts, switch to the new subject.
export function placement(samples=[],cuts=[],aspect=9/16){
  const map=timeMap(cuts)
  const points=[]
  const unit=Math.min(aspect,1.1)
  let section=0
  for(let i=0;i<samples.length;i++){
    let p=samples[i]
    const before=samples[i-1],after=samples[i+1]
    // Suppress isolated spikes between two consistent detections.
    if(before&&after&&after.time-before.time<.4&&Math.abs(after.x-before.x)<.065&&Math.abs(after.y-before.y)<.045&&
       (Math.abs(p.x-before.x)>.13||Math.abs(p.y-before.y)>.09)){
      p={time:p.time,x:(before.x+after.x)/2,y:(before.y+after.y)/2}
    }
    if(!Number.isFinite(p.y)||!Number.isFinite(p.x))continue
    while(section<cuts.length && cuts[section].to<=p.time)section++
    if(section<cuts.length&&cuts[section].from<=p.time)continue
    const last=points.at(-1)
    const split=!last||last.section!==section||p.time-last.raw>.55||
      Math.abs(last.rawY-p.y)>.085||Math.abs(last.rawX-p.x)>.17
    points.push({raw:p.time,t:map(p.time),section,rawY:p.y,rawX:p.x,group:split?i:last.group})
  }
  for(const [i,p] of points.entries()){
    let x=0,y=0,w=0
    for(let j=Math.max(i-3,0);j<=Math.min(points.length-1,i+3);j++){
      const q=points[j]
      if(p.group!==q.group)continue
      const weight=4-Math.abs(j-i)
      x+=q.rawX*weight;y+=q.rawY*weight;w+=weight
    }
    p.x=clamp(x/w,.15,.85)
    p.y=clamp(Math.max(y/w,p.rawY-.012)+Math.max(.052,unit*.057),.095,.90)
    const prev=points[i-1]
    if(prev?.group===p.group){
      if(Math.abs(p.x-prev.x)<.018)p.x=prev.x
      if(Math.abs(p.y-prev.y)<.011)p.y=prev.y
    }
  }
  return time=>{
    let l=0,r=points.length
    while(l<r){const m=(l+r)>>1;if(points[m].t<=time)l=m+1;else r=m}
    const a=points[l-1],b=points[l]
    const nearest=(!b||a&&time-a.t<=b.t-time)?a:b
    if(!nearest||Math.abs(nearest.t-time)>.65)return {x:.5,y:.43}
    if(!a||!b||a.group!==b.group)return {x:nearest.x,y:nearest.y}
    const k=clamp((time-a.t)/Math.max(.001,b.t-a.t),0,1)
    return {x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k}
  }
}
