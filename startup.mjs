// An older Home Screen shortcut can supply cached HTML and player
// with a freshly fetched waveform. Upgrade only on an empty initial load.
// Never replace a tab containing a project, selected files or a draft.
export function refreshLegacyShell(doc,loc){
  const clips=doc.getElementById('clips')
  if(!clips||clips.childElementCount||doc.readyState==='complete'||
     doc.getElementById('undoWords')||doc.getElementById('headline')?.value||
     doc.getElementById('fileInput')?.files?.length||
     !['1.5','1.6'].includes(doc.querySelector('.brand .build')?.textContent.trim()))return false
  const next=new URL(loc.href)
  if(next.searchParams.get('v')==='1.6.1')return false
  next.pathname=new URL('./',next).pathname
  next.searchParams.set('v','1.6.1')
  loc.replace(next.href)
  return true
}

// Loaded by both entry modules because the old player and the caption
// tools can remain cached independently. ES modules execute once per page.
if(typeof document!=='undefined'&&typeof location!=='undefined')refreshLegacyShell(document,location)
