// Plan in retained time only. A camera move never alters a cut or audio sample.
const still=Object.freeze({scale:1,x:0,y:0})
const ease=t=>t*t*(3-2*t)
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))

function track(){
  const events=[]
  return {events,at(t){
    const e=events.find(e=>e.start<=t&&t<e.end)
    if(!e)return still
    const k=t<e.rise?ease((t-e.start)/(e.rise-e.start)):
      t>e.fall?ease((e.end-t)/(e.end-e.fall)):1
    const amount=k*e.amount
    return {scale:1+amount,x:-amount*e.x,y:-amount*e.y}
  }}
}

// Keep one camera anchor for the entire move, avoiding detector jitter.
// Reject unsafe framing and extended gaps rather than guessing where to crop.
function anchor(shot,start,end){
  const {chins=[],baked,width,height}=shot.clip
  if(baked||!chins.length)return
  const a=shot.from+start-shot.start,b=shot.from+end-shot.start
  let lo=0,hi=chins.length
  while(lo<hi){
    const m=(lo+hi)>>1
    if(chins[m].time<a)lo=m+1
    else hi=m
  }
  let last=a,x=0,y=0,n=0,minX=1,minY=1,maxX=0,maxY=0
  for(let i=lo;i<chins.length&&chins[i].time<b;i++){
    const p=chins[i]
    if(!Number.isFinite(p.x+p.y)||p.x<.19||p.x>.81||p.y<.14||p.y>.74||
      p.top<.045||p.width>.62||p.y-p.top>.56||
      Math.min(p.x,1-p.x)-p.width/2<.04||p.time-last>.36)return
    minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x)
    minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)
    last=p.time;x+=p.x;y+=p.y;n++
  }
  if(!n||b-last>.23||chins[lo].time-a>.23||maxX-minX>.18||maxY-minY>.12)return
  const short=Math.min(width||0,height||0)
  return {x:x/n,y:clamp(y/n-.115,.12,.34),limit:short>=1080 ? .098 : short>=720 ? .064 : .03}
}

// Compare the loud part of each word with the rest of the retained speech.
// A 60 ms window reduces the influence of spikes such as a mic tap.
function loudness(levels=[],start,end){
  const a=Math.round(start*100),b=Math.min(levels.length,Math.round(end*100))
  const size=Math.min(6,b-a)
  let sum=0,best=-100
  for(let i=a;i<b;i++){
    sum+=levels[i]
    if(i>=a+size)sum-=levels[i-size]
    if(i+1>=a+size)best=Math.max(best,sum/size)
  }
  return best
}

function accents(shot,words,median,choices){
  if(shot.end-shot.start<1.35)return
  for(const [i,w] of words.entries()){
    const text=w.text.toLowerCase().replace(/[.,!?"“”]/g,'')
    const price=/[$£€]|^(thousand|million|hundred|dollars?|grand|bucks)$/.test(text)
    const reveal=/^(actually|finally|never|lost|first|last|only|best|worst|worth|costs?|paid|free|win|won|secret|imagine|watch|look|reveal)$/.test(text)
    const hook=shot.offset+w.start<2.5
    const emphasis=clamp((w.db-median)/4,0,1.5)
    const stress=w.end-w.start>.38
    if(!price&&!/\d/.test(text)&&!reveal&&
       (text.length<4||(!hook&&emphasis<.65&&!stress)))continue
    const phrase=i===0||/[.!?]$/.test(words[i-1].text)||w.start-words[i-1].end>.18
    const score=(price?7:/\d/.test(text)?4:reveal?3:0)+(hook?3:0)+
      emphasis+(stress?1:0)+(phrase ? .55 : 0)
    if(score<2.2)continue
    const rise=clamp(w.start+.1,shot.start+.42,shot.end-.83)
    const start=Math.max(shot.start,rise-(price||hook ? .65 : .85))
    const fall=Math.min(shot.end-.5,Math.max(rise+.32,Math.min(rise+1.2,w.end+.09)))
    const end=Math.min(shot.end,fall+.76)
    const focus=anchor(shot,start,end)
    if(!focus)continue
    const amount=Math.min(focus.limit,price ? .096 : hook ? .084 : .075)
    const event={kind:'zoom',start,rise,fall,end,x:focus.x,y:focus.y,amount}
    choices.push({time:shot.offset+rise,score,parts:[[shot,event]]})
  }
}

// Ease into a selected edit and settle out of it with the same magnification.
// The two halves share a project id, even when the seam joins separate files.
function transition(a,b,choices){
  if(!a||a.end-a.start<1.15||b.end-b.start<1.15)return
  const newClip=a.clip!==b.clip,gap=b.from-a.to
  if(!newClip&&gap<.32)return
  const start=a.end-.31,end=b.start+.45
  const left=anchor(a,start,a.end),right=anchor(b,b.start,end)
  if(!left||!right||Math.abs(left.x-right.x)>.22||Math.abs(left.y-right.y)>.15)return
  const kind='transition',amount=Math.min(left.limit,right.limit,.058)
  const out={kind,amount,start,rise:a.end,fall:a.end,end:a.end,x:left.x,y:left.y}
  const into={kind,amount,start:b.start,rise:b.start,fall:b.start,end,x:right.x,y:right.y}
  choices.push({time:b.offset+b.start,score:newClip?5:3+Math.min(2,gap),parts:[[a,out],[b,into]]})
}

export function planEffects(clips){
  const tracks=clips.map(track),choices=[]
  let offset=0,previous
  for(const [i,clip] of clips.entries()){
    const words=clip.keptWords??clip.finalWords??clip.words??[]
    const shots=[],levels=[]
    let start=0,j=0
    for(const [from,to] of clip.segments){
      const end=start+(to-from)
      const shot={clip,index:i,offset,from,to,start,end,words:[]}
      while(j<words.length&&words[j].end<=from)j++
      for(let k=j;k<words.length&&words[k].start<to;k++){
        const w=words[k],a=Math.max(w.start,from),b=Math.min(w.end,to)
        if(b-a<.065)continue
        const db=loudness(clip.levels,a,b)
        levels.push(db)
        shot.words.push({text:w.text,start:start+(a-from),end:start+(b-from),db})
      }
      shots.push(shot)
      start=end
    }
    levels.sort((a,b)=>a-b)
    const median=levels[Math.floor(levels.length/2)]??-100
    for(const shot of shots){
      accents(shot,shot.words,median,choices)
      transition(previous,shot,choices)
      previous=shot
    }
    offset+=start
  }
  // Rank across the whole project, so adding short files cannot restart a
  // repeating opening move. Leave breathing room between adjacent effects.
  const chosen=[]
  choices.sort((a,b)=>b.score-a.score||a.time-b.time)
  for(const {time,parts} of choices){
    if(chosen.length>=Math.ceil(offset/6))break
    if(chosen.some(t=>Math.abs(t-time)<4.6))continue
    const id=chosen.push(time)
    for(const [{index},event] of parts)tracks[index].events.push({...event,id})
  }
  for(const t of tracks)t.events.sort((a,b)=>a.start-b.start)
  return tracks
}
