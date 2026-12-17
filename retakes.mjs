// Compare adjacent attempts in source time. A cut never takes words out of
// the later attempt, even when three or more takes follow one another.
const key=s=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'')
const filler=/^(um+|uh+|er+|ah+|hmm+)$/
const lead=/^(and|so|but|okay|ok|well|um+|uh+)$/
const copula=/^(is|are|was|were|has|have)$/
const common=/^(about|that|what|this|these|those|they|some|just|when|where|here|have|were|very|really|like|best|your|with|going|from|there|first|other|only|will|want|know|love|would|should|could|think|also|then|because|every|look|both|dont)$/
const distinctive=t=>t.length>3&&!common.test(t)&&!/[0-9]/.test(t)
const stop=w=>/[.!?]["'”’]*$/.test(w.text)
const interrupted=w=>/[-–—…]$/.test(w.text)
const boundary=(a,b)=>!a||!b||a.c!==b.c||stop(a)||b.start-a.end>=.24

// Restrict matching to words still audible after the other filters.
function visible(clips){
  const all=[]
  for(const [c,clip] of clips.entries()){
    const segments=clip.segments??[[0,clip.duration]]
    let s=0
    for(const [index,w] of (clip.words||[]).entries()){
      while(s<segments.length&&segments[s][1]<=w.start)s++
      if(s===segments.length)break
      const overlap=Math.min(w.end,segments[s][1])-Math.max(w.start,segments[s][0])
      const k=key(w.text)
      if(k&&overlap>.001)all.push({...w,k,c,index})
    }
  }
  return all
}

// A small edit budget catches ASR substitutions and words inserted on a
// restart. Require a matching ending to avoid dropping distinct list items.
function near(w,i,n,j){
  const budget=Math.min(7,Math.floor((n+1)*.23))
  if(n<4||w.length-j<n-budget)return false
  const len=Math.min(w.length-j,n+budget)
  const weak=/^(a|an|the|this|that|my|your|his|her|its|their|our|and|so|is|was|are|were|have|has|just|then|very|really|also|here|there)$/
  let r=Array.from({length:len+1},(_,k)=>k)
  for(let a=1;a<=n;a++){
    const row=[a]
    let best=a
    for(let b=1;b<=len;b++){
      const x=w[i+a-1].k,y=w[j+b-1].k
      // A pair of different products, prices or descriptive nouns in
      // otherwise identical short sentences can be deliberate.
      const d=x===y?0:weak.test(x)&&weak.test(y)?1:2
      const score=Math.min(r[b]+1,row[b-1]+1,r[b-1]+d)
      row.push(score)
      if(score<best)best=score
    }
    if(best>budget)return false
    r=row
  }
  for(let b=n-budget;b<=len;b++){
    if(r[b]>budget||w[i+n-1].k!==w[j+b-1].k)continue
    // A contrast is often a deliberate second sentence, e.g. "do" vs "don't".
    const negatives=/^(no|never|not|nothing|without|(do|does|did|is|was|are|were|has|have|had|could|should|would|ca|wo)nt)$/
    const neg=arr=>arr.filter(t=>negatives.test(t.k)).length
    if(neg(w.slice(i,i+n))===neg(w.slice(j,j+b)))return true
  }
  return false
}

function match(w,i,j,begin){
  let end=begin
  while(end>i&&filler.test(w[end-1].k))end--
  const n=end-i
  if(n<2)return
  let same=0
  while(same<n&&w[j+same]?.k===w[i+same].k)same++
  const reset=boundary(w[begin-1],w[begin])||interrupted(w[begin-1])||end<begin
  if(same===n){
    if(n===2&&!reset&&!/[,;:]$/.test(w[j-1].text))return
    if(n<=3&&new Set(w.slice(i,end).map(t=>t.k)).size===1)return
    return {end:begin,same}
  }
  if(same>=2&&same===n-1&&interrupted(w[end-1]))return {end:begin,same}
  if(same>=4&&reset&&begin-(i+same)<=8&&stop(w[i+same-1])&&stop(w[j+same-1])&&
      !w.slice(i+same,begin-1).some(stop))return {end:i+same,same}
  if(same>=1&&near(w,i,n,j))return {end:begin,same}

  // A distinctive subject restarted with a new ending, e.g. "the graphite
  // shafts are ...". Keep any separate intervening sentence intact.
  if(!reset||same<4||!copula.test(w[i+same-1].k))return
  const subject=w.slice(i,i+same).filter(t=>distinctive(t.k))
  if(new Set(subject.map(t=>t.k)).size<2)return
  let first=i+same
  while(first<begin&&!boundary(w[first-1],w[first]))first++
  if(first-i<=same||begin-first>10||begin-i>same+18)return
  if(first<begin&&w.slice(first,begin-1).some(stop))return
  return {end:first,same}
}

// ASR sometimes collapses two closely spaced starts into one long word.
// Only move a cut inside a word when a pronounced midword silence is
// flanked by audio, and a plausible full restart fits on its far side.
function restart(w,i,j,same,clip){
  if(!clip.pcm?.length||same<2)return
  const x=w[j],pcm=clip.pcm
  const power=(a,b)=>{
    const from=Math.max(0,Math.round(a*16000))
    const to=Math.min(pcm.length,Math.round(b*16000))
    let sum=0
    for(let s=from;s<to;s++)sum+=pcm[s]*pcm[s]
    return sum/Math.max(1,to-from)
  }
  for(let n=1;n<=Math.min(same,4);n++){
    const t=w[j+n-1],orig=w[i+n-1]
    if(t.c!==x.c||orig.c!==w[i].c)break
    const before=orig.end-w[i].start
    if(t.end-t.start<.52||t.end-x.start<before*1.32)continue
    const last=Math.min(x.start+1,t.end-before*.58)
    let best=0,level=Infinity
    for(let p=Math.max(x.start+.16,t.start+.07);p<=last;p+=.005){
      const quiet=power(p-.014,p+.014)
      if(quiet>=level||quiet>3.2e-6)continue
      const sides=Math.min(power(p-.19,p-.025),power(p+.025,p+.19))
      if(sides>Math.max(.00007,quiet*1200)){best=p;level=quiet}
    }
    if(best)return {at:best,n}
  }
}

export function retakePlan(clips){
  const plans=clips.map(c=>({cuts:[],words:(c.words||[]).slice()}))
  // Entire matching clips can exceed the local phrase window or contain
  // internal retakes of their own. Drop earlier copies before comparing lines.
  const all=visible(clips)
  const groups=clips.map(()=>[])
  for(const t of all)groups[t.c].push(t.k)
  for(let c=0;c+1<groups.length;c++){
    const a=groups[c],b=groups[c+1]
    if(a.length>=2&&a.length===b.length&&a.every((k,i)=>k===b[i]))
      plans[c].cuts.push([0,clips[c].duration])
  }
  const w=all.filter(t=>!plans[t.c].cuts.length)
  for(let i=0;i+3<w.length;i++){
    const a=w[i]
    for(let j=i+2;j+1<w.length&&j-i<=100;j++){
      const b=w[j]
      if(b.c>a.c+1||(b.c===a.c&&b.start-a.start>30))break
      if(b.k!==a.k)continue
      let begin=j
      if(lead.test(w[j-1].k)&&w[j-1].c===b.c&&boundary(w[j-2],w[j-1]))begin--
      if(w[begin-1].c!==a.c)continue
      const found=match(w,i,j,begin)
      if(!found)continue
      const {end,same}=found
      let first=i
      if(i&&w[i-1].c===a.c&&lead.test(w[i-1].k)&&
          (w[i-1].k==='and'||boundary(w[i-2],w[i-1])||filler.test(w[i-1].k)))first--
      const prev=w[first-1],next=w[end]
      const from=prev?.c===a.c?Math.min(w[first].start,prev.end+.045):0
      const to=next.c===a.c?Math.max(w[end-1].end,next.start-.055):clips[a.c].duration
      plans[a.c].cuts.push([from,to])
      const splice=restart(w,i,j,same,clips[b.c])
      if(splice){
        const {at,n}=splice,words=plans[b.c].words
        const scale=(w[j+n-1].end-at)/(w[i+n-1].end-a.start)
        for(let q=0;q<n;q++){
          const u=w[j+q],v=w[i+q]
          words[u.index]={...words[u.index],start:at+(v.start-a.start)*scale,end:at+(v.end-a.start)*scale}
        }
        plans[b.c].cuts.push([b.c===w[j-1].c?w[j-1].end:0,at])
      }
      i=j-1
      break
    }
  }
  for(const plan of plans){
    const merged=[]
    for(const [s,e] of plan.cuts.sort((a,b)=>a[0]-b[0])){
      if(e<=s)continue
      const prior=merged.at(-1)
      if(prior&&s<=prior[1]+.001)prior[1]=Math.max(prior[1],e)
      else merged.push([s,e])
    }
    plan.cuts=merged
  }
  return plans
}
export const retakes=clips=>retakePlan(clips).map(p=>p.cuts)
