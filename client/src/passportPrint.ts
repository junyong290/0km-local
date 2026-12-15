import { duration, place, type Page } from './passport'

const ink = '#232329', red = '#a6452d', gray = '#655c53'
const font = '"Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'
async function picture(src: string) {
  if (!src) return null
  const url = new URL(src, location.href)
  if (url.origin !== location.origin && !src.startsWith('data:image/png;base64,')) throw Error('Unexpected artwork')
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = src
  await image.decode()
  if (!image.naturalWidth || !image.naturalHeight) throw Error('Empty artwork')
  return image
}

function wrap(ctx:CanvasRenderingContext2D, text:string, width:number, height:number, size:number) {
  // Measure whole graphemes, including Hangul jamo and emoji sequences.
  const chars = Array.from(new Intl.Segmenter("ko").segment(text), s=>s.segment)
  while (size >= 12) {
    ctx.font = '600 ' + size + 'px ' + font
    const lines:string[] = []
    let line = ''
    for (const next of chars) {
      if (ctx.measureText(line + next).width > width && line) {lines.push(line); line = ''}
      line += next
    }
    if(line) lines.push(line)
    const step = size * 1.36
    if(lines.length * step <= height) return {lines,step}
    size--
  }
  throw Error('Overflow')
}

export async function downloadPage(page:Page, photo:string, portrait:string, memo:string) {
  const [scene, person] = await Promise.all([
    picture(photo), picture(portrait),
    document.fonts.load('700 44px ' + font, place(page) + '집중 시간' + memo),
    document.fonts.load('600 32px ' + font, memo || '공부')
  ])
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width=1080
  canvas.height=1350
  const context = canvas.getContext('2d')
  if (!context) throw Error('Canvas unavailable')
  const ctx = context
  ctx.imageSmoothingQuality='high'
  const paper = ctx.createLinearGradient(0,0,920,1350)
  paper.addColorStop(0,'#fffcf5')
  paper.addColorStop(1,'#efe6d8')
  ctx.fillStyle=paper
  ctx.fillRect(0,0,1080,1350)
  function rule(y:number, dash=false) {
    ctx.strokeStyle='#bba891'
    ctx.lineWidth=2
    ctx.setLineDash(dash?[7,9]:[])
    ctx.beginPath();ctx.moveTo(75,y);ctx.lineTo(1005,y);ctx.stroke()
    ctx.setLineDash([])
  }
  function label(s:string,x:number,y:number,size:number,color=ink,align:CanvasTextAlign='left') {
    ctx.fillStyle=color
    ctx.font='700 '+size+'px '+font
    ctx.textAlign=align
    ctx.fillText(s,x,y)
  }
  ctx.strokeStyle='#cabda9'
  ctx.lineWidth=2
  ctx.beginPath();ctx.roundRect(33,33,1014,1284,26);ctx.stroke()
  ctx.fillStyle=ink
  ctx.font='italic bold 64px Georgia, serif'
  ctx.fillText('0km',74,130)
  label('S T U D Y   P A S S P O R T',1004,121,23,gray,'right')
  rule(164)
  const x=75,y=200,w=930,h=465
  ctx.save()
  ctx.beginPath();ctx.roundRect(x,y,w,h,12);ctx.clip()
  if(scene){
    const scale=Math.max(w/scene.width,h/scene.height)
    const dw=scene.width*scale,dh=scene.height*scale
    ctx.drawImage(scene,x+(w-dw)/2,y+(h-dh)/2,dw,dh)
  }else{
    const sky=ctx.createLinearGradient(0,y,w,h+y)
    sky.addColorStop(0,'#758497');sky.addColorStop(.66,'#f2b896');sky.addColorStop(1,'#674641')
    ctx.fillStyle=sky;ctx.fillRect(x,y,w,h)
  }
  const shade=ctx.createLinearGradient(0,y+h/2,0,y+h)
  shade.addColorStop(0,'#22131f00');shade.addColorStop(1,'#22131f40')
  ctx.fillStyle=shade;ctx.fillRect(x,y,w,h)
  ctx.shadowColor='#24171c5c';ctx.shadowBlur=16;ctx.shadowOffsetY=9
  if(person){
    const size=h*1.15
    ctx.drawImage(person,x+w*.44-size/2,y- .09*h,size,size)
  }else{
    ctx.fillStyle='#fffaf4';ctx.textAlign='center';ctx.font='italic bold 112px Georgia, serif'
    ctx.fillText('0km',540,470)
  }
  ctx.restore()

  // The stamp is a place label, never a claim that a flight arrived.
  ctx.save()
  ctx.translate(856,704);ctx.rotate(-.19)
  ctx.fillStyle='#fcf4e7';ctx.strokeStyle=red
  for (const radius of [136,124]){
    ctx.lineWidth=radius===136?6:2
    ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill();ctx.stroke()
  }
  label('✦   0 k m   ✦',0,-65,21,red,'center')
  const stamped=wrap(ctx,place(page),200,100,33)
  stamped.lines.forEach((s,i)=>ctx.fillText(s,0,(i-(stamped.lines.length-1)/2)*stamped.step+10))
  label('S T U D Y',0,82,20,red,'center')
  ctx.restore()
  label(page.date.replaceAll('-','  ·  '),75,747,33,red)
  const title=wrap(ctx,place(page),635,139,76)
  ctx.fillStyle=ink
  title.lines.forEach((s,i)=>ctx.fillText(s,75,842+(i-(title.lines.length-1)/2)*title.step))
  if(page.airport) label(page.origin+'   →   '+page.airport,75,940,34,gray)
  rule(978,true)
  label('집중 시간',75,1072,34,gray)
  label(duration(page),1005,1076,78,ink,'right')
  rule(1116)
  if(memo){
    const note=wrap(ctx,memo,920,159,38)
    ctx.fillStyle=ink
    ctx.textAlign='left'
    note.lines.forEach((s,i)=>ctx.fillText(s,76,1213+(i-(note.lines.length-1)/2)*note.step))
  }else{
    ctx.strokeStyle='#c7ad91';ctx.lineWidth=2
    for(let i=0;i<11;i++){
      ctx.beginPath();ctx.ellipse(540,1207,425,10+i*4,i*.004,0,2*Math.PI);ctx.stroke()
    }
    ctx.fillStyle='#f3ebdd';ctx.beginPath();ctx.arc(540,1208,66,0,Math.PI*2);ctx.fill()
    label('✈',540,1231,66,red,'center')
  }
  const blob=await new Promise<Blob>((resolve,reject)=>
    canvas.toBlob(b=>b?.size && b.type==='image/png'?resolve(b):reject(Error('PNG failed')),'image/png'))
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download='0km-study-'+page.date+'.png'
  try {link.click()} finally {window.setTimeout(()=>URL.revokeObjectURL(link.href),30000)}
}
