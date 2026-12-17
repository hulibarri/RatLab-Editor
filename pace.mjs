// The scan keeps one RMS value per 10 ms. Speech samples stay in memory for local captions.
export function profile(levels) {
  const ranked = Array.from(levels).filter(Number.isFinite).sort((a,b)=>a-b)
  const p = q => ranked[Math.floor(q * (ranked.length-1))] ?? -100
  const loud=p(.9), floor=p(.05)
  // Leave at least 18 dB of separation from the louder part of speech.
  const base=Math.round(Math.min(-25,loud-18,Math.max(loud-25,floor+7)))
  return { base, loud, floor, weak: loud < -68 || (loud-floor)<10 }
}
export function plan(levels, duration, {trigger=300, keep=100, bias=0}={}) {
  const stats=profile(levels)
  const gate=Math.min(-20,stats.base+bias), n=levels.length
  const quiet=[], cuts=[]
  let start=-1
  for(let i=0;i<=n;i++){
    if(i<n && levels[i]<gate) {if(start<0) start=i; continue}
    if(start<0) continue
    const a=start/100, b=i===n?duration:Math.min(duration,i/100)
    const ms=Math.round((b-a)*1000)
    if(ms>=40) quiet.push({a,b,ms})
    if(ms>=trigger && !((stats.weak && bias<=0) || stats.loud < -68) && ms>keep+25) {
      const from=start===0?0:a+keep/3000
      const to=i===n?duration:b-keep/1500
      if(from>=0 && to<=duration && to-from>.025 && to-from<duration-.15)
        cuts.push({a,b,ms,from,to,id:start})
    }
    start=-1
  }
  return {...stats,gate,quiet,cuts}
}
export function timeMap(cuts){
  let sum=0
  const data=cuts.map(({from,to})=>({from,to,sum:(sum+=to-from)}))
  return t=>{
    let l=0,r=data.length
    while(l<r) {const k=(l+r)>>1; if(data[k].from<=t)l=k+1;else r=k}
    const last=data[l-1]
    return last ? Math.max(t,last.to)-last.sum : t
  }
}
