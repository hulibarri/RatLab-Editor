import assets from './assets.mjs'
import {voice} from './voice.mjs?v=1.3'
const sr=16000
const tell=(progress,status)=>self.postMessage({progress,status})
const base=new URL('.',import.meta.url)
const total=Object.values(assets).flat().reduce((sum,part)=>sum+part[1],0)
let loaded=0
async function read(name){
 const pieces=assets[name]
 if(!pieces)throw Error('Missing speech file.')
 const data=new Uint8Array(pieces.reduce((sum,p)=>sum+p[1],0))
 let pos=0
 for(const [file,n] of pieces){
  const response=await fetch(new URL(file,base),{cache:'force-cache',mode:'same-origin'})
  if(!response.ok)throw Error('Speech file could not be downloaded.')
  const part=await response.arrayBuffer()
  if(part.byteLength!==n)throw Error('Speech file is incomplete.')
  data.set(new Uint8Array(part),pos)
  pos+=n
  loaded+=n
  tell(Math.min(.24,loaded/total*.24),'Loading speech model')
 }
 return data
}
async function load(){
 const {env,pipeline}=await import('./transformers.mjs')
 env.allowRemoteModels=false
 env.allowLocalModels=true
 env.localModelPath=base.pathname
 env.useBrowserCache=false
 env.useFSCache=false
 env.useCustomCache=true
 env.customCache={
  async match(key){
   const path=String(key).split('tiny/').pop()
   if(!assets[path])return new Response('',{status:404})
   try{return new Response(await read(path))}
   catch(e){return new Response('',{status:503})}
  }, async put(){}
 }
 const wasm=env.backends.onnx.wasm
 wasm.numThreads=1
 wasm.proxy=false
 wasm.wasmPaths=base.href
 wasm.wasmBinary=(await read('runtime')).buffer
 return await pipeline('automatic-speech-recognition','tiny',{dtype:'q8',device:'wasm',local_files_only:true})
}
// Window boundaries favor low energy regions near the target to avoid splicing a word.
function windows(pcm){
 const size=160
 const power=[]
 for(let i=0;i<pcm.length;i+=size){
  let sum=0
  for(let k=i;k<Math.min(i+size,pcm.length);k++)sum+=pcm[k]**2
  power.push(sum/size)
 }
 const ends=[0],last=power.length
 const count=Math.ceil(last/1720)
 for(let i=1;i<count;i++){
  const mid=Math.round(last*i/count)
  let score=Infinity,best=mid
  for(let j=mid-180;j<mid+180;j++){
   let sum=0
   for(let k=j-5;k<j+5;k++)sum+=power[k]
   const cost=10*Math.log10(1e-8+sum/10)+Math.abs(j-mid)*.045
   if(cost<score){score=cost;best=j}
  }
  ends.push(best*size)
 }
 ends.push(pcm.length)
 return ends
}
function append(words, chunks,from,until){
 const group=[]
 for(const {text,timestamp} of chunks){
  let word=text.trim().replace(/\s+/g,' ')
  if(!word)continue
  let start=from+(timestamp?.[0]??0),end=timestamp?.[1]==null?until:from+timestamp[1]
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>until+.4)continue
  const prev=group.at(-1)
  if(prev&&(/^[,.:]\d/.test(word)||/^['’](s|ll|re|d|ve|m|t)$/i.test(word)||/^([%!?.,;:]+)$/.test(word))){
   prev.text+=word
   prev.end=Math.min(until,end)
  }else group.push({text:word,start:Math.min(start,until),end:Math.min(until,end)})
 }
 for(let i=0;i<group.length;i++){
  const w=group[i]
  const last=group[i-1]
  if(last&&w.start-last.start<.06){
   const min=last.start+.065
   const prev=group[i-2]?.start??from
   if(last.start-prev>.18)last.start-=.07
   w.start=Math.max(last.start+.065,Math.min(min,Math.max(w.start,(last.start+w.end)*.5)))
  }
 }
 let edge=until
 for(let i=group.length-1;i>=0;i--){
  const w=group[i]
  w.start=Math.max(from,Math.min(w.start,edge-.045))
  w.end=Math.min(edge,Math.max(w.start+.045,w.end))
  edge=w.start
 }
 words.push(...group.filter(w=>w.end>w.start))
}
// Constrain edge timestamps that Whisper sometimes stretches across
// handling noise, and discard bracketed nonverbal labels.
function speechWords(words,spans){
 const clean=[]
 let bracket=false
 for(const w of words){
  const opens=/^[[(]/.test(w.text)
  if(bracket||opens){
   bracket=!/[)\]]/.test(w.text)
   continue
  }
  if(/^([♪♫]+|blank_audio|silence)$/i.test(w.text))continue
  const window=spans.find(([a,b])=>w.start<b&&w.end>a)
  if(!window)continue
  let [start,end]=window
  if(w.end-w.start>1.25&&w.text.length<5)start=Math.max(start,w.end-.42)
  clean.push({...w,start:Math.max(start,w.start),end:Math.min(end,w.end)})
 }
 return clean.filter(w=>w.end>w.start)
}
let model
self.onmessage=async({data:{pcm}})=>{
 try{
  if(!(pcm instanceof Float32Array)||!pcm.length)throw Error('Missing audio samples.')
  tell(.005,'Loading speech model')
  model??=await load()
  tell(.24,'Finding speech')
  const spoken=await voice(pcm)
  const ends=windows(pcm),words=[]
  for(let i=1;i<ends.length;i++){
   const from=ends[i-1],to=ends[i]
   tell(.25+.74*from/pcm.length,'Captioning '+i+' of '+(ends.length-1))
   if(!spoken.some(([a,b])=>a<to/sr&&b>from/sr))continue
   const audio=pcm.subarray(from,to)
   let power=0
   for(const s of audio)power+=s*s
   if(power/audio.length<1e-8)continue
   const answer=await model(audio,{return_timestamps:'word',max_new_tokens:Math.max(20,Math.min(260,Math.ceil(audio.length/sr*10)+18))})
   append(words,answer.chunks,from/sr,to/sr)
  }
  tell(1,'Finishing captions')
  self.postMessage({words:speechWords(words,spoken),spoken})
 }catch(e){self.postMessage({error:String(e?.message||e).slice(0,300)})}
}
