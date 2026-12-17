// A preview is just continuous footage and sound. Timing, crops, titles
// and captions still use the live project, including unsaved changes.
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
  function clear(){
    release()
    for(const url of saved.values())URL.revokeObjectURL(url)
    saved.clear()
  }
  function fail(error){
    if(!current)return
    if(current.url){
      URL.revokeObjectURL(current.url)
      saved.delete(current.key)
    }
    current.url=null
    current.busy=false
    current.error=error
    notify(current)
  }
  function prepare(list){
    const key=JSON.stringify(list.map(c=>[c.id,c.segments]))
    if(current?.key===key)return current
    release()
    const job=current={key,progress:0,busy:false,url:null}
    if(list.length===0){clear();changed(job);return job}
    if(list.length===1&&list[0].segments.length===1){notify(job);return job}
    if(saved.has(key)){
      job.url=saved.get(key)
      saved.delete(key)
      saved.set(key,job.url)
      notify(job)
      return job
    }
    const inputs=list.map(({id,file,hasAudio,width,height,t0,duration,segments})=>
      ({id,file,hasAudio,width,height,t0,duration,segments:segments.map(range=>range.slice())}))
    const controller=job.controller=new AbortController()
    job.busy=true
    notify(job)
    job.timer=setTimeout(()=>{
      // A cancelled encoder must release its decoder before the next starts.
      queue=queue.then(async()=>{
        if(current!==job)return
        try{
          const file=await encode(inputs,{signal:controller.signal,progress(fraction){
            const pct=Math.min(99,Math.floor(100*fraction))
            if(pct!==job.progress){job.progress=pct;notify(job)}
          }})
          if(current!==job)return
          job.url=URL.createObjectURL(file)
          job.busy=false
          job.progress=100
          saved.set(key,job.url)
          // The last splice can normally be undone without re-encoding.
          if(saved.size>2){
            const first=saved.keys().next().value
            URL.revokeObjectURL(saved.get(first))
            saved.delete(first)
          }
          notify(job)
        }catch(e){if(current===job)fail(e)}
      })
    },delay)
    return job
  }
  function suspend(){
    if(current?.busy)release()
    return queue
  }
  return {prepare,clear,suspend,fail,get job(){return current}}
}
