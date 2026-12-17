import { duration, place, type Page } from './passport'

const ink = '#232329', red = '#a6452d', gray = '#655c53'
const font = '"Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'
async function picture(src: string) {
  if (!src) throw Error('Missing picture')
  const url = new URL(src, location.href)
  if (url.origin !== location.origin && !/^data:image\/(jpeg|png);base64,/.test(src)) throw Error('Unexpected artwork')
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

export async function printPage(page:Page, photo:string, memo:string) {
  const [scene] = await Promise.all([
    picture(photo),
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
  label(page.date.replaceAll('-','  ·  '),1004,121,35,gray,'right')
  rule(164)
  if(scene.naturalWidth!==1440 || scene.naturalHeight!==960)throw Error('Unexpected photo')
  ctx.drawImage(scene,75,186,930,620)

  // The stamp is a place label, never a claim that a flight arrived.
  ctx.save()
  ctx.translate(906,922);ctx.scale(.69,.69);ctx.rotate(-.19)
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
  ctx.textAlign='left'
  const title=wrap(ctx,place(page),688,page.airport?92:144,68)
  ctx.fillStyle=ink
  title.lines.forEach((s,i)=>ctx.fillText(s,75,(page.airport?896:932)+(i-(title.lines.length-1)/2)*title.step))
  if(page.airport) label(page.origin+'   →   '+page.airport,75,969,34,gray)
  rule(1026,true)
  label('집중 시간',75,1102,34,gray)
  label(duration(page),1005,1106,71,ink,'right')
  rule(1138)
  if(memo){
    const note=wrap(ctx,memo,920,159,38)
    ctx.fillStyle=ink
    ctx.textAlign='left'
    note.lines.forEach((s,i)=>ctx.fillText(s,76,1226+(i-(note.lines.length-1)/2)*note.step))
  }else{
    ctx.strokeStyle='#c7ad91';ctx.lineWidth=2
    for(let i=0;i<11;i++){
      ctx.beginPath();ctx.ellipse(540,1207,425,10+i*4,i*.004,0,2*Math.PI);ctx.stroke()
    }
    ctx.fillStyle='#f3ebdd';ctx.beginPath();ctx.arc(540,1208,66,0,Math.PI*2);ctx.fill()
    label('✈',540,1231,66,red,'center')
  }
  return canvas
}
export async function downloadPage(page:Page,photo:string,memo:string){
  const canvas=await printPage(page,photo,memo)
  const blob=await new Promise<Blob>((resolve,reject)=>
    canvas.toBlob(b=>b?.size && b.type==='image/png'?resolve(b):reject(Error('PNG failed')),'image/png'))
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download='0km-study-'+page.date+'.png'
  try {link.click()} finally {window.setTimeout(()=>URL.revokeObjectURL(link.href),30000)}
}
