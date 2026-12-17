import {projection} from './projection.mjs?v=1.6.4'
import {joinInBackground} from './splice.mjs?v=1.6.4'

// A base is a complete playback copy, independent of text, zoom or captions.
// Keep that copy and at most one more movie. Derive every subsequent delete
// directly from the base so repeated trims cannot accumulate rounding errors.
export function playbackCache({encode,changed,delay=150,splice=joinInBackground}){
  let current=null,active=null,queue=Promise.resolve()
  const saved=new Map()
  function notify(job){
    if(current===job)changed(job)
  }
  function cancel(){
    if(!active)return
    clearTimeout(active.timer)
    active.controller.abort()
    active=null
  }
  function forget(key){
    const entry=saved.get(key)
    if(entry)URL.revokeObjectURL(entry.url)
    saved.delete(key)
  }
  function remember(key,entry){
    saved.delete(key)
    saved.set(key,entry)
    if(saved.size>2)forget(saved.keys().next().value)
  }
  function clear(){
    cancel()
    current=null
    for(const key of saved.keys())forget(key)
  }
  function fail(error){
    const job=current
    if(!job)return
    cancel()
    forget(job.baseKey??job.key)
    job.url=null
    job.runs=job.baseKey=null
    if(!job.compact&&job.inputs){
      start(job,true)
      return
    }
    job.busy=false
    job.error=error
    notify(job)
  }
  // Serialize writes so a superseded edit releases its buffers first.
  function schedule(job,kind,wait,work){
    const task=active={kind,inputs:job.inputs,controller:new AbortController()}
    const run=async()=>{
      if(active!==task)return
      try{
        const file=await work(task.controller.signal)
        if(active!==task)return
        const entry={url:URL.createObjectURL(file),compact:job.compact}
        active=null
        if(kind==='encode'){
          entry.file=file
          entry.layout=job.inputs.map(({id,segments})=>({id,segments}))
        }
        remember(job.key,entry)
        if(current!==job){
          // Further deletions during the initial render share its result.
          resolve(current)
          return
        }
        Object.assign(job,{url:entry.url,busy:false,progress:100,runs:null,baseKey:null})
        notify(job)
      }catch(e){
        if(active!==task)return
        active=null
        if(kind==='splice'){
          // Nonconforming encoders can ignore the keyframe request. Never
          // splice dependent pictures. The mapped base remains playable.
          const base=saved.get(job.baseKey)
          if(base)base.mapOnly=true
          job.busy=false
          notify(job)
        }else fail(e)
      }
    }
    const submit=()=>{queue=queue.then(run)}
    if(wait)task.timer=setTimeout(submit,wait)
    else submit()
  }
  function start(job,compact){
    Object.assign(job,{busy:true,progress:0,compact,error:null})
    schedule(job,'encode',compact?0:delay,signal=>encode(job.inputs,{signal,compact,progress(fraction){
      const pct=Math.min(99,Math.floor(100*fraction))
      if(!signal.aborted&&pct!==current.progress){
        current.progress=pct
        notify(current)
      }
    }}))
    notify(job)
  }
  function resolve(job){
    const {key,inputs}=job
    const exact=saved.get(key)
    if(exact){
      cancel()
      remember(key,exact)
      Object.assign(job,{url:exact.url,compact:exact.compact,busy:false,progress:100})
      notify(job)
      return
    }
    for(const [baseKey,base] of [...saved].reverse()){
      if(!base.layout)continue
      const runs=projection(base.layout,inputs)
      if(!runs)continue
      cancel()
      remember(baseKey,base)
      Object.assign(job,{url:base.url,compact:base.compact,baseKey,runs,
        busy:runs.length>1&&!base.mapOnly,progress:100})
      if(job.busy)schedule(job,'splice',0,signal=>splice(base.file,runs,{signal}))
      notify(job)
      return
    }
    if(active?.kind==='encode'&&projection(active.inputs,inputs)){
      // Keep the in-flight work. Only the latest requested cut is assembled.
      job.busy=true
      notify(job)
      return
    }
    cancel()
    start(job,false)
  }
  function prepare(list){
    const key=JSON.stringify(list.map(c=>[c.id,c.segments]))
    if(current?.key===key)return current
    const job={key,progress:0,busy:false,url:null}
    if(!list.length){clear();changed(job);return job}
    const prior=current
    current=job
    if(list.length===1&&list[0].segments.length===1){cancel();notify(job);return job}
    job.inputs=list.map(({id,file,hasAudio,width,height,t0,duration,segments,pcm})=>
      ({id,file,hasAudio,width,height,t0,duration,pcm,segments:segments.map(range=>range.slice())}))
    if(active?.kind==='encode'){
      job.compact=prior?.compact
      job.progress=prior?.progress||0
    }
    resolve(job)
    return job
  }
  function suspend(){
    if(active){cancel();current=null}
    return queue
  }
  return {prepare,clear,suspend,fail,get job(){return current}}
}
