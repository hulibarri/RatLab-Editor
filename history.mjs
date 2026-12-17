// Keep the underlying files, measured samples and immutable edit arrays by
// reference. Derived cuts and caption placements are rebuilt on restoration.
export function projectHistory({clips,settings,title,restoreTitle,refresh,changed,limit=100}){
  const past=[],future=[]
  let editor,restoring=false
  const fields=['edits','delay','omit','bypass','overprint','manual']
  function capture(){
    return {
      settings:{...settings},title:title(),editor:editor?.snapshot(),
      entries:clips.map(clip=>({
        clip,props:Object.fromEntries(fields.map(k=>[k,clip[k]])),
        // Leave speech analysis that was pending at record time intact.
        speech:clip.words||clip.issue||clip.spoken
          ?{words:clip.words,original:clip.original,spoken:clip.spoken,issue:clip.issue}:null
      }))
    }
  }
  function update(){
    changed(past.length>0,future.length>0)
    editor?.update()
  }
  function record(state=capture()){
    if(restoring)return
    past.push(state)
    if(past.length>limit)past.shift()
    future.length=0
    update()
  }
  function step(from,to){
    if(!from.length||restoring)return
    restoring=true
    try{
      const target=from.pop()
      to.push(capture())
      Object.assign(settings,target.settings)
      restoreTitle(target.title)
      const kept=new Set(target.entries.map(x=>x.clip))
      for(const clip of clips)if(!kept.has(clip)){
        URL.revokeObjectURL(clip.url)
        clip.url=null
      }
      clips.length=0
      for(const {clip,props,speech} of target.entries){
        if(!clip.url)clip.url=URL.createObjectURL(clip.file)
        Object.assign(clip,props,speech)
        clips.push(clip)
      }
      const editable=refresh()
      if(editor&&target.editor)editor.restore(target.editor,editable)
    }finally{
      restoring=false
      update()
    }
  }
  return {capture,record,update,canUndo:()=>past.length>0,canRedo:()=>future.length>0,
    register(api){editor=api},undo:()=>step(past,future),redo:()=>step(future,past)}
}
