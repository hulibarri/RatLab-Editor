// Strokes go from the outside in. Distances are relative to a 100px em.
// The same recipes paint the picker, the timeline and the exported frames.
const black='#070607',white='#fff',red='#ee1516'
const rim=[[31,white],[24,black]]
const depth=[[13,black,4,10],[9,black]]
const lift=[[9,black,1,8],[5,black]]
export const templates=[
  {id:'show',label:'Show',font:'archivo',intro:'spring',strokes:[[40,'#ffdb21'],[32,'#b40904'],[21,black]],glow:['#ffd910',19],tilt:-.025},
  {id:'deal',label:'Deal',font:'archivo',intro:'slam',strokes:[[33,red,1,4],[17,black,0,3],[11,black]],glow:['#ff1212',26],metal:true,tilt:-.03,skew:.08},
  {id:'cloud',label:'Cloud',font:'anton',intro:'wave',strokes:[[31,white],[25,black]],glow:[white,22],skew:.19},
  {id:'goal',label:'Goal!',font:'caption',intro:'slam',strokes:[[42,white,2,5],[36,'#e51b22',2,5],[31,black]],tilt:.025},
  {id:'pulse',label:'Pulse',font:'inter',intro:'beat',strokes:[[14,black,8,15],[12,'#27262a',5,8],[7,black]],metal:true},
  {id:'comment',label:'Comment',font:'anton',intro:'write',strokes:[[24,white],[17,black]],mixed:true,skew:.2},
  {id:'warm',label:'Warm',font:'caption',intro:'bounce',strokes:depth,ink:'#fffaf1',tilt:-.027},
  {id:'art',label:'Art',font:'archivo',intro:'pop',strokes:[[38,black],[32,white],[26,black]]},
  {id:'zest',label:'Zest',font:'anton',intro:'focus',strokes:lift},
  {id:'scenes',label:'Scenes',font:'inter',intro:'spring',strokes:[[28,'#df0712'],[11,'#27050e']],glow:['#ff101e',25]},
  {id:'inner',label:'Inner Peace',sample:'Inner\nPeace',font:'caption',intro:'cascade',strokes:depth,metal:true},
  {id:'sword',label:'Sword',font:'inter',intro:'spring',strokes:rim,skew:.11,tilt:.025},
  {id:'dream',label:'Dream',font:'archivo',intro:'swing',strokes:rim,tilt:-.04},
  {id:'simple',label:'Simple Text',font:'anton',intro:'step',strokes:lift},
  {id:'nook',label:'Nook',font:'inter',intro:'pop',strokes:lift},
  {id:'handy',label:'Handy',font:'archivo',intro:'rise',strokes:[[8,black,4,8]],ink:'#fffcf5'},
  {id:'chapter',label:'Chapter End',font:'anton',intro:'write',strokes:lift,mixed:true,skew:.16},
  {id:'vlogger',label:'Vlogger',sample:'Vlogger.',font:'anton',intro:'write',strokes:[[5,black]],mixed:true},
  {id:'motion',label:'Clean Motion',sample:'Clean\nMotion',font:'serif',intro:'cascade',strokes:[[4,'#131215',1,3]],mixed:true},
  {id:'default',label:'Default',font:'inter',intro:'still',mixed:true}
]

export const animations=[
  ['auto','Template'],['still','Still'],['pop','Pop'],['bounce','Bounce'],
  ['rise','Rise'],['drop','Drop'],['reveal','Reveal'],['fade','Fade']
]
const clamp=t=>Math.max(0,Math.min(1,t))
const ease=t=>1-(1-t)**3
const spring=t=>1-(1-t)**2*Math.cos(4.7*t)
const stagger=new Set(['wave','spring','focus','step','cascade','write'])

// Apply an optional entrance to the entire title. Never use wall clock time
// for playback, so an A/B range crossing a cut animates just once.
export function entranceProgress(kind,time,seconds){
  if(seconds<.12)return 1
  const duration=stagger.has(kind) ? .76 : .46
  return clamp(time/Math.min(.45,duration/seconds))
}

export function enter(c,kind,t,w,h){
  if(t>=1||kind==='still'||stagger.has(kind))return
  const left=1-ease(t)
  let zoom=1
  switch(kind){
    case 'pop':zoom=.52+.48*spring(t);break
    case 'slam':zoom=1+.16*left-.045*Math.sin(2*Math.PI*t)*(1-t);break
    case 'beat':zoom=1-.14*(1-t)*Math.cos(3*Math.PI*t);break
    case 'swing':c.rotate(Math.min(.25,44/w)*left);zoom=1-.28*left;break
    case 'bounce':c.translate(0,31*(1-spring(t)));break
    case 'rise':case 'drop':c.translate(0,(kind==='rise'?1:-1)*31*left);c.globalAlpha*=ease(t);break
    case 'reveal':
      c.beginPath();c.rect(-w/2,-h/2,w*t,h);c.clip();break
    case 'fade':c.globalAlpha*=ease(t);break
  }
  if(zoom!==1)c.scale(zoom,zoom)
}

// Cache advances once per layout. Use prefix widths to include kerning.
// Keep joined scripts together instead of breaking cursive shaping apart.
function glyphs(c,line){
  if(line.glyphs)return line.glyphs
  let prefix='',i=0
  line.glyphs=[]
  for(const ch of line.chars){
    prefix+=ch
    if(!ch.trim())continue
    const x=c.measureText(prefix).width-(line.advance+c.measureText(ch).width)/2
    line.glyphs.push({ch,x,i:i++})
  }
  return line.glyphs
}

function movingRun(c,line,kind,t,offset,count){
  if(t>=1||!stagger.has(kind)||/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(line.row))return null
  const run=[]
  for(const {ch,x,i} of glyphs(c,line)){
    const u=clamp((t-.62*(i+offset)/Math.max(1,count-1))/.38)
    if(!u&&i+offset)continue
    let y=0,z=1
    const left=1-ease(u)
    switch(kind){
      case 'spring':z=.28+.72*spring(u);break
      case 'focus':z=1+.32*Math.sin(Math.PI*u);y=-9*(1-u);break
      case 'wave':y=30*left-33*Math.sin(Math.PI*u);z=.68+.32*spring(u);break
      case 'step':y=-24*Math.sin(Math.PI*u);break
      case 'cascade':y=24*left;z=.36+.64*spring(u);break
    }
    run.push({ch,x,y,z})
  }
  return run
}

export function paintTemplate(c,style,layout,scale,kind,t){
  const {lines,ascent,height,pitch}=layout
  let offset=0
  for(const [index,line] of lines.entries()){
    if(!line.row)continue
    const baseline=ascent-height/2+index*pitch
    c.save()
    c.translate(0,baseline-ascent/2)
    if(style.skew)c.transform(1,0,-style.skew,1,0,0)
    const run=movingRun(c,line,kind,t,offset,layout.count)
    offset+=line.count
    // Stroke all moving letters before their faces to keep each fill legible.
    function paint(outline,dx=0,dy=0){
      const op=outline?'strokeText':'fillText'
      if(!run){c[op](line.row,dx,ascent/2+dy);return}
      for(const {ch,x,y,z} of run){
        c.save();c.translate(x,y);c.scale(z,z)
        c[op](ch,dx,ascent/2+dy);c.restore()
      }
    }
    if(style.glow){
      c.shadowColor=style.glow[0];c.shadowBlur=scale*style.glow[1]
    }
    for(const [width,color,dx,dy] of style.strokes||[]){
      c.strokeStyle=color;c.lineWidth=width
      paint(true,dx,dy)
      if(style.glow){c.shadowBlur=0;c.shadowColor='transparent'}
    }
    c.fillStyle=style.ink||white
    if(style.metal&&c.createLinearGradient){
      const g=c.createLinearGradient(0,-ascent/2,0,ascent/2)
      g.addColorStop(0,white);g.addColorStop(.48,'#f7f6f4');g.addColorStop(1,'#a09fa2')
      c.fillStyle=g
    }
    paint(false)
    c.restore()
  }
}
