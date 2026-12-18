// Match the preview's object-fit rectangle, translation and magnification.
// Always draw the entire upright frame, including on rotated phone video.
// Clipping the destination avoids a partial VideoFrame source rectangle.
export function drawFootage(ctx,sample,width,height,track,zoom){
  const w=width*track.kx,h=height*track.ky
  const left=(width-w)/2,top=(height-h)/2
  const bars=w<width||h<height
  if(bars){
    ctx.fillStyle='black'
    ctx.fillRect(0,0,width,height)
  }
  if(zoom.scale===1){
    sample.draw(ctx,left,top,w,h)
    return
  }
  ctx.save()
  try{
    if(bars){
      ctx.beginPath()
      ctx.rect(left,top,w,h)
      ctx.clip()
    }
    ctx.translate(left+zoom.x*w,top+zoom.y*h)
    ctx.scale(zoom.scale,zoom.scale)
    sample.draw(ctx,0,0,w,h)
  }finally{ctx.restore()}
}

// Decode a few actual MP4 frames and compare their geometry with the source.
// The reference is taken before any crop or graphics. Use a small, normalized
// image for both frames to avoid another full size canvas on phones.
const side=96
function thumbnail(sample){
  const c=document.createElement('canvas')
  c.width=c.height=side
  try{
    const ctx=c.getContext('2d',{alpha:false,willReadFrequently:true})
    ctx.imageSmoothingQuality='high'
    sample.draw(ctx,0,0,side,side)
    return ctx.getImageData(0,0,side,side).data
  }finally{c.width=c.height=0}
}

export function compareZoom({source,zoom,kx,ky},output){
  // Only vote on pixels that distinguish a zoom from the unedited shot.
  // Captions, titles, compression and very small changes may be inconclusive.
  let different=0,cropped=0,original=0
  const index=(u,v)=>4*(Math.floor(v*side)*side+Math.floor(u*side))
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const u=((x+.5)/side-.5)/kx+.5,v=((y+.5)/side-.5)/ky+.5
    if(u<=.02||u>=.98||v<=.02||v>=.98)continue
    const plain=index(u,v),wanted=index((u-zoom.x)/zoom.scale,(v-zoom.y)/zoom.scale)
    const i=4*(y*side+x)
    let distance=0,err=0,unchanged=0
    for(let j=0;j<3;j++){
      distance+=Math.abs(source[plain+j]-source[wanted+j])
      err+=Math.abs(output[i+j]-source[wanted+j])
      unchanged+=Math.abs(output[i+j]-source[plain+j])
    }
    if(distance<68)continue
    different++
    if(err<unchanged*.6)cropped++
    if(unchanged<err*.6)original++
  }
  if(different<80)return 'unclear'
  if(original>different*.72&&original>cropped*5)return 'missing'
  if(cropped>different*.55&&cropped>original*2)return 'matched'
  return 'unclear'
}

export function zoomAudit(model){
  const ranges=model.items.filter(item=>item.kind==='zoom')
  if(!ranges.length)return null
  // Spread up to three checks across the edit. Sample slow zooms late enough
  // to see the motion and use the actual encoded frame time at joins.
  const limit=Math.min(3,ranges.length),targets=[]
  for(let i=0;i<limit;i++){
    const r=ranges[limit===1?0:Math.round(i*(ranges.length-1)/(limit-1))]
    const length=r.end-r.start
    targets.push({time:r.start+Math.min(length*(r.ramp ? .8 : .5),Math.max(0,length-.045)),end:r.end})
  }
  targets.sort((a,b)=>a.time-b.time)
  const checks=[]
  let frames=0
  function capture(sample,track,z){
    if(z.scale<=1)return
    frames++
    if(!targets.length||sample.timestamp<targets[0].time)return
    const t=sample.timestamp
    let take=false
    while(targets.length&&targets[0].time<=t){
      if(targets.shift().end>t)take=true
    }
    if(!take||z.scale<1.025)return
    try{
      checks.push({t,seek:t+Math.min(.004,(sample.duration||.01)*.4),
        kx:track.kx,ky:track.ky,zoom:z,source:thumbnail(sample)})
    }catch(e){console.warn('Could not sample zoom reference',e)}
  }
  async function verify(sink){
    if(!frames)throw Error('No frame received a zoom. Check the zoom ranges in Edits and make the clip again.')
    let matched=0,missing=null,i=0
    if(!checks.length)return 0
    try{
      for await(const frame of sink.samplesAtTimestamps(checks.map(c=>c.seek))){
        const check=checks[i++]
        if(!frame)continue
        try{
          if(Math.abs(frame.timestamp-check.t)>.006)continue
          const result=compareZoom(check,thumbnail(frame))
          if(result==='matched')matched++
          if(result==='missing'){missing=check.t;break}
        }finally{frame.close()}
      }
    }catch(e){console.warn('Could not read back zoom',e)}
    if(missing!==null)throw Error('The MP4 looks unzoomed at '+missing.toFixed(2)+'s. Your edits are still here. Review that section in Edit video and try Make clip again.')
    return matched
  }
  return {capture,verify,count:new Set(ranges.map(r=>r.id)).size}
}
