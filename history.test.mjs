import {projectHistory} from './history.mjs'
import assert from 'node:assert/strict'
const clips=[],settings={autoCut:true,captions:true,res:0},file=new Blob(['source'])
let name='Original',time=0,updates=0
const h=projectHistory({clips,settings,title:()=>name,restoreTitle:t=>name=t,refresh:()=>clips.length>0,changed(){updates++}})
h.register({snapshot:()=>({time}),restore:s=>{time=s.time},update(){}})
function clip(id){return {id,file,url:URL.createObjectURL(file),edits:[]}}
const [a,b]=[clip(1),clip(2)]
h.record()
clips.push(a,b)
a.words=a.original=['first']
a.spoken=[[0,1]]
time=3
h.record()
clips.reverse()
h.record()
a.edits=[{id:1,kind:'text',text:'hello'}]
h.record()
a.edits=[]
h.undo()
assert.equal(a.edits[0].text,'hello')
assert.equal(time,3)
h.redo()
assert.equal(a.edits.length,0)
h.record()
settings.autoCut=false;settings.res=720;name='Title'
h.record()
a.words=['correction'];a.delay=50
h.record()
clips.pop();URL.revokeObjectURL(a.url);a.url=null
h.undo()
assert.equal(clips[1],a)
assert.ok(a.url)
assert.equal(a.words[0],'correction')
h.undo();assert.equal(a.words[0],'first');assert.equal(a.delay,undefined)
h.undo();assert.equal(settings.autoCut,true);assert.equal(settings.res,0);assert.equal(name,'Original')
h.undo();assert.equal(a.edits[0].kind,'text')
h.undo();assert.equal(a.edits.length,0)
h.undo();assert.equal(clips[0],a)
h.undo();assert.equal(clips.length,0);assert.ok(!h.canUndo())
h.redo();assert.equal(clips[0].words[0],'first');assert.ok(h.canRedo())
h.record();assert.ok(!h.canRedo())
assert.ok(updates>10)
for(const c of clips)URL.revokeObjectURL(c.url)
console.log('Project history checks passed')
