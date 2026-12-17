import {manualCuts} from './manual.mjs?v=1.5'
import {retakePlan} from './retakes.mjs?v=1.3'

export function intersect(a,b) {
  const out=[]
  for(let i=0,j=0;i<a.length&&j<b.length;){
    const s=Math.max(a[i][0],b[j][0]),e=Math.min(a[i][1],b[j][1])
    if(e>s+.001)out.push([s,e])
    if(a[i][1]<=b[j][1])i++
    else j++
  }
  return out
}
export function exclude(spans,cuts,duration){
  const allowed=[]
  let t=0
  for(const [a,b] of cuts){
    if(a>t)allowed.push([t,a])
    t=Math.max(b,t)
  }
  if(t<duration)allowed.push([t,duration])
  return intersect(spans,allowed)
}
export const lengthOf=parts=>parts.reduce((sum,[a,b])=>sum+b-a,0)

// Always rebuild from source times. Turning a filter off, reordering or
// removing a later take must also restore earlier discarded words.
export function applyCuts(clips,settings){
  const ready=clips.filter(c=>c.status==='ready')
  const auto=settings.autoCut!==false
  for(const c of ready){
    let spans=auto&&c.baseSegments?c.baseSegments:[[0,c.duration]]
    if(auto&&settings.speech){
      if(!c.hasAudio)spans=[]
      else if(c.spoken&&!c.manual)spans=intersect(spans,c.spoken)
    }
    c.afterSpeech=lengthOf(spans)
    if(auto&&settings.faces&&c.faces)spans=intersect(spans,c.faces)
    c.segments=auto?spans.filter(([s,e])=>e-s>.075):spans
    c.frameLoss=Math.max(0,c.afterSpeech-lengthOf(c.segments))
  }
  const plans=auto&&settings.last?retakePlan(ready):[]
  for(const [i,c] of ready.entries()){
    const plan=plans[i]
    c.retakes=plan?.cuts||[]
    c.finalWords=plan?.words||c.words||[]
    if(c.retakes.length)c.segments=exclude(c.segments,c.retakes,c.duration).filter(([s,e])=>e-s>.1)
    // User edits refer to the original source, applied after speech and retakes.
    const removed=manualCuts(c)
    c.userRemoved=removed.length>0&&c.segments.length>0
    if(removed.length)c.segments=exclude(c.segments,removed,c.duration).filter(([s,e])=>e-s>.03)
    c.userRemoved=c.userRemoved&&!c.segments.length
    c.keptWords=c.finalWords.filter(w=>c.segments.some(([a,b])=>Math.min(b,w.end)-Math.max(a,w.start)>.001))
  }
}
