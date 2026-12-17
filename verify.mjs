import {VideoSampleSink} from './lib/mediabunny.min.mjs?v=1.66.5'

// Prefer a substantial word past the pop animation in each third of the edit.
function checkpoints(tracks){
  const cues=[]
  for(const track of tracks){
    const valid=track.words?.filter(w=>w.text?.trim()&&Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.end>w.start)||[]
    if(track.expected&&!valid.length)throw Error('No captions overlap the kept video. Check the words and timing before saving.')
    for(const w of valid){
      const duration=w.end-w.start
      const time=track.offset+w.start+duration*.72
      const weight=Math.min(duration/.18,1)+Math.min(w.text.length/5,1)
      cues.push({track,time,weight})
    }
  }
  const checks=[],n=Math.min(3,cues.length)
  for(let i=0;i<n;i++){
    const start=Math.floor(i*cues.length/n),end=Math.floor((i+1)*cues.length/n)
    const target=(n===3?[.08,.50,.92][i]:(i+.5)/n)*cues.length
    let score=-Infinity,choice
    for(let j=start;j<end;j++){
      const value=cues[j].weight-3*Math.abs(j+.5-target)/cues.length
      if(value>score){choice=cues[j];score=value}
    }
    checks.push(choice)
  }
  return checks
}

// Match the glyph interiors AND the dark stroke at their planned coordinates.
// A green background alone must never count as a rendered caption.
function matches(mask,frame){
  let fill=0,green=0,edge=0,dark=0
  for(let i=0;i<mask.length;i+=4){
    if(mask[i+3]<220)continue
    const r=frame[i],g=frame[i+1],b=frame[i+2]
    if(mask[i+1]>185&&mask[i]<40){
      fill++
      if(g>140&&g-r>45&&b>60&&b-r>8)green++
    }else if(mask[i+1]<30&&mask[i]<30&&mask[i+2]<30){
      edge++
      if(r<110&&g<115&&b<110)dark++
    }
  }
  return fill>0&&edge>0&&green/fill>.46&&dark/edge>.55
}

export async function verifyCaptions(video,tracks,width,height){
  const checks=checkpoints(tracks)
  if(!checks.length)return 0
  const canvas=document.createElement('canvas')
  // Reuse a narrow strip of the frame to limit mobile canvas memory.
  canvas.width=width
  canvas.height=Math.ceil(height*.16)
  let count=0
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const pixels=()=>ctx.getImageData(0,0,width,canvas.height).data
    const sink=new VideoSampleSink(video)
    for await(const sample of sink.samplesAtTimestamps(checks.map(c=>c.time))){
      if(!sample)break
      try{
        const {track}=checks[count]
        const time=Math.max(0,sample.timestamp-track.offset)
        // Follow the chin at the actual decoded frame time. The full width
        // retains horizontal motion, and the painter places the glyphs at x.
        const y=track.position?.(time)?.y
        const center=(Number.isFinite(y)?y:.85)*height
        const top=Math.max(0,Math.min(height-canvas.height,Math.round(center-canvas.height/2)))
        ctx.clearRect(0,0,width,canvas.height)
        ctx.save()
        ctx.translate(0,-top)
        track.draw(ctx,width,height,time)
        ctx.restore()
        const mask=pixels()
        ctx.clearRect(0,0,width,canvas.height)
        sample.draw(ctx,0,-top,width,height)
        if(!matches(mask,pixels()))break
        count++
      }finally{sample.close()}
    }
  }catch(error){
    console.warn('Caption verification',error)
  }finally{
    canvas.width=canvas.height=0
  }
  if(count!==checks.length)throw Error('Could not verify captions in the saved video. Try exporting again at 720p.')
  return count
}
