// Cache joined video and sound only. A change of title, crop, selection or
// caption placement must preserve the playing asset and its native clock.
export function playbackCache({encode,changed,delay=150}){
  let current=null,queue=Promise.resolve()
  const saved=new Map()
  function notify(job){
    if(current===job)changed(job)
  }
  function release(){
    if(!current)return
    clearTimeout(current.timer)
    current.controller?.abort()
    current=null
  }
  function forget(key){
    const entry=saved.get(key)
    if(entry)URL.revokeObjectURL(entry.url)
    saved.delete(key)
  }
  function clear(){
    release()
    for(const key of saved.keys())forget(key)
  }
  function fail(error){
    const job=current
    if(!job)return
    forget(job.key)
    job.url=null
    if(!job.compact&&job.inputs){
      start(job,true)
      return
    }
    job.busy=false
    job.error=error
    notify(job)
  }
  function start(job,compact){
    job.controller?.abort()
    const controller=job.controller=new AbortController()
    Object.assign(job,{busy:true,progress:0,compact,error:null})
    notify(job)
    job.timer=setTimeout(()=>{
      // Never run two encoders at once on a phone. A cancelled job must
      // finish releasing its decoder before a new render can begin.
      queue=queue.then(async()=>{
        if(current!==job||controller.signal.aborted)return
        let file
        try{
          file=await encode(job.inputs,{signal:controller.signal,compact,progress(fraction){
            const pct=Math.min(99,Math.floor(100*fraction))
            if(!controller.signal.aborted&&pct!==job.progress){job.progress=pct;notify(job)}
          }})
        }catch(e){
          if(current===job&&!controller.signal.aborted)fail(e)
          return
        }
        if(current!==job||controller.signal.aborted)return
        job.url=URL.createObjectURL(file)
        job.busy=false
        job.progress=100
        saved.set(job.key,{url:job.url,compact})
        if(saved.size>2)forget(saved.keys().next().value)
        notify(job)
      })
    },compact?0:delay)
  }
  function prepare(list){
    const key=JSON.stringify(list.map(c=>[c.id,c.segments]))
    if(current?.key===key)return current
    release()
    const job=current={key,progress:0,busy:false,url:null}
    if(list.length===0){clear();changed(job);return job}
    if(list.length===1&&list[0].segments.length===1){notify(job);return job}
    job.inputs=list.map(({id,file,hasAudio,width,height,t0,duration,segments,pcm})=>
      ({id,file,hasAudio,width,height,t0,duration,pcm,segments:segments.map(range=>range.slice())}))
    if(saved.has(key)){
      const entry=saved.get(key)
      Object.assign(job,entry,{progress:100})
      saved.delete(key)
      saved.set(key,entry)
      notify(job)
      return job
    }
    start(job,false)
    return job
  }
  function suspend(){
    if(current?.busy)release()
    return queue
  }
  return {prepare,clear,suspend,fail,get job(){return current}}
}
