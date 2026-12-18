// Use the same named MP4 for verification, playback, download and sharing.
// Avoid wrapping a large Blob in another File just for the share sheet.
export function makeMP4(buffer) {
  const stamp = new Date().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_')
  try {
    return new File([buffer], 'RatLab_' + stamp + '.mp4', {type:'video/mp4'})
  } catch {
    // A browser lacking a usable File constructor can still download a Blob.
    return new Blob([buffer], {type:'video/mp4'})
  }
}

function canSend(device,file) {
  try {
    if (!file.name || typeof device.share !== 'function') return false
    return typeof device.canShare !== 'function' || device.canShare({files:[file]})
  } catch {
    return false
  }
}

function explanation(error) {
  switch (error?.name) {
    case 'AbortError': return 'Sharing closed or no apps were available.'
    case 'NotAllowedError': return 'The browser blocked sharing.'
    case 'InvalidStateError': return 'A share window may already be open.'
    case 'DataError': return 'The device could not share this file.'
    default: return 'Could not share this MP4.'
  }
}

export function exportControls({share,download,open,notice,player},device=navigator) {
  const appleMobile = /iPhone|iPad|iPod/.test(device.userAgent || '') ||
    (device.platform === 'MacIntel' && device.maxTouchPoints > 1)
  const saveHint = appleMobile ? 'Choose Save Video for Photos or Save to Files.' :
    'Choose where to send your video.'
  const downloadHint = appleMobile ? 'After downloading, open Files → Downloads. Tap Share → Save Video for Photos.' :
    'Check your browser’s downloads. If the file is missing, try Open MP4.'
  let current=null, timer=null, attempt=0

  function status(text,focusDownload=false) {
    notice.textContent=text
    download.classList.toggle('primary',focusDownload || share.hidden)
    share.classList.toggle('primary',!focusDownload && !share.hidden)
  }
  // Ignore delayed callbacks after a retry, another save action or a new clip.
  function stopWaiting() {
    ++attempt
    clearTimeout(timer)
    timer=null
    share.disabled=false
    share.textContent='Save or share'
  }
  function reset() {
    stopWaiting()
    current=null
    share.hidden=true
    for (const link of [download,open]) link.removeAttribute('href')
    download.removeAttribute('download')
    notice.textContent=''
  }
  function set(file,url) {
    stopWaiting()
    current=file
    download.download=file.name || 'RatLab.mp4'
    download.href=open.href=url
    share.hidden=!canSend(device,file)
    status(share.hidden ? 'Use Download MP4 to save this video. If needed, try Open MP4.' :
      appleMobile ? 'Tap Save or share, then Save Video to add it to Photos.' :
      'Download the MP4 or share it with another app.')
  }
  share.onclick=async () => {
    if (!current || share.disabled || share.hidden) return
    player.pause()
    const token=++attempt
    share.disabled=true
    share.textContent='Opening…'
    status('Opening share menu. '+saveHint)
    // Some browsers leave the promise pending even after the sheet closes.
    // Links stay live throughout, including while the OS prepares large files.
    timer=setTimeout(()=>{
      if (attempt!==token) return
      stopWaiting()
      status('No share menu? Tap Download MP4 to save the same video.',true)
    },6000)
    try {
      // Must run directly in the tap, before any asynchronous work.
      await device.share({files:[current]})
      if (attempt===token) status('Share menu closed. Check your destination for the video.')
    } catch (error) {
      if (attempt===token) status(explanation(error)+' Tap Download MP4 to save the same video.',true)
    } finally {
      if (attempt===token) stopWaiting()
    }
  }
  // Real links preserve the user's tap even in browsers without file sharing.
  // Never infer a completed download from a click.
  download.onclick=()=>{
    stopWaiting()
    player.pause()
    status(downloadHint,true)
  }
  open.onclick=()=>{
    stopWaiting()
    player.pause()
    status('Use the video’s share or save menu. If it did not open, tap Download MP4.',true)
  }
  return {set,reset}
}

// Compare the saved movie to the current timeline without keeping video
// references alive. Selection, playback position and split marks are UI only.
export function exportKey(list,settings,headline){
  return JSON.stringify([
    settings.quality,settings.res,settings.captions,headline.trim(),
    list.map(c=>[c.id,c.segments,(c.edits||[]).filter(e=>e.kind!=='split'),
      settings.captions?[c.delay,c.omit,c.overprint,c.finalWords]:null])
  ])
}
