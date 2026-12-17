// Silero VAD 16 kHz, 32 ms per step. The 64 samples of context and RNN
// state carry across steps within a recording, never between recordings.
import {Tensor,InferenceSession} from './ort.wasm.min.mjs'
let detector
export async function voice(pcm){
  if(!detector){
    const file=await fetch(new URL('./voice.bin',import.meta.url),{cache:'force-cache',mode:'same-origin'})
    if(!file.ok)throw Error('Could not load the speech detector.')
    detector=await InferenceSession.create(new Uint8Array(await file.arrayBuffer()),{executionProviders:['wasm']})
  }
  const sr=new Tensor('int64',BigInt64Array.of(16000n),[])
  const data=new Float32Array(576),input=new Tensor('float32',data,[1,576])
  let state=new Tensor('float32',new Float32Array(256),[2,1,128])
  const scores=[]
  for(let k=0;k<pcm.length;k+=512){
    data.copyWithin(0,512);data.fill(0,64);data.set(pcm.subarray(k,k+512),64)
    const {output,stateN}=await detector.run({input,state,sr})
    scores.push(output.data[0])
    state.dispose();output.dispose();state=stateN
  }
  input.dispose();sr.dispose();state.dispose()
  return spans(scores,pcm.length/16000)
}
export function spans(scores,duration){
  // Require sustained evidence for speech. Bridge soft consonants, not
  // isolated transients. Include a small lead and tail around each line.
  const groups=[]
  for(let i=0;i<scores.length;i++){
    if(scores[i]<.55)continue
    const last=groups.at(-1)
    if(!last||i-last.end>5)groups.push({start:i,end:i,count:1})
    else {last.end=i;last.count++}
  }
  const spans=[]
  for(const g of groups){
    if(g.count<4)continue
    const start=Math.max(0,g.start*.032-.088),end=Math.min(duration,(g.end+1)*.032+.044)
    const last=spans.at(-1)
    if(last&&start-last[1]<.103)last[1]=end
    else spans.push([start,end])
  }
  return spans
}
