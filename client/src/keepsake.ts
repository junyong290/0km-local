import type { Page } from './passport'

const width=1440, height=960
type Brush=CanvasRenderingContext2D
// Contact points in the 880 × 506 atlas previews, then horizontal crop in the same units.
type View=[number,number,number]
const desks:Record<string,View[]>={
  'hangang-sunset':[[540,456,15],[594,445,110],[503,441,118]],
  'gwangalli-ocean':[[360,417,60],[427,430,0],[312,417,104]],
  'eiffel-atelier':[[388,427,98],[425,420,14],[356,420,42]],
  'louvre-secret-study':[[710,405,120],[759,415,117],[692,412,120]]
}
export async function decode(src:string){
  const image=new Image()
  image.src=src
  await image.decode()
  if(!image.naturalWidth)throw Error('No pixels')
  return image
}
function cover(ctx:Brush,img:HTMLImageElement,offset=.5){
  const scale=Math.max(width/img.naturalWidth,height/img.naturalHeight)
  const w=scale*img.naturalWidth,h=scale*img.naturalHeight
  ctx.drawImage(img,(width-w)*offset,(height-h)/2,w,h)
}
function gradient(ctx:Brush,top:number,bottom:number,...colors:string[]){
  const fill=ctx.createLinearGradient(0,top,0,bottom)
  colors.forEach((c,i)=>fill.addColorStop(i/(colors.length-1),c))
  return fill
}
function tray(ctx:Brush){
  ctx.fillStyle=gradient(ctx,730,height,'#ead7be','#fff4dc','#d9bc9e')
  ctx.beginPath()
  ctx.moveTo(-10,804)
  ctx.quadraticCurveTo(720,670,1450,804)
  ctx.lineTo(width,height);ctx.lineTo(0,height);ctx.closePath()
  ctx.shadowColor='#28142088';ctx.shadowBlur=42
  ctx.fill()
  ctx.shadowBlur=0
  ctx.lineWidth=5;ctx.strokeStyle='#fff6e5';ctx.stroke()
}
function cabin(ctx:Brush,page:Page,img:HTMLImageElement,view:number):View{
  // Reuse the in-flight sky panorama. The window and tray are independent of the avatar.
  const left=/[ABC]$/i.test(page.seat||'A'), mid=left?604:836
  ctx.fillStyle=gradient(ctx,0,800,'#615263','#b2988e','#c5a693','#544350')
  ctx.fillRect(0,0,width,height)
  for(const [pad,start,end] of [[128,'#493842','#d9bba4'],[118,'#f4deca','#bca08f'],
    [78,'#d5bba7','#fff1d6'],[69,'#705150','#705754'],[60,'#584049','#e4ac87'],
    [22,'#f1cdaa','#ffefd2'],[10,'#30222e','#674941'],[0,'','']] as const){
    ctx.beginPath()
    ctx.roundRect(mid-441-pad,-450-pad,882+2*pad,1068+2*pad,260+pad)
    if(pad){
      ctx.fillStyle=gradient(ctx,0,670+pad,start,end)
      ctx.fill()
    }else{
      ctx.save()
      ctx.clip()
      cover(ctx,img,view/2)
      ctx.strokeStyle='#362335';ctx.lineWidth=8
      ctx.shadowColor='#211927cc';ctx.shadowBlur=53
      ctx.stroke()
      ctx.restore()
    }
  }
  tray(ctx)
  ctx.save()
  ctx.translate(left?743:116,798)
  ctx.transform(.94,left?.08:-.04,-.37,.58,0,0)
  ctx.shadowColor='#4c292261';ctx.shadowOffsetY=11;ctx.shadowBlur=18
  ctx.beginPath();ctx.roundRect(0,0,590,206,20)
  ctx.fillStyle='#fffbeb';ctx.fill();ctx.shadowColor='transparent'
  ctx.clip()
  ctx.fillStyle='#35344a';ctx.fillRect(0,0,590,52)
  ctx.fillStyle='#ffbc8a';ctx.font='italic bold 36px Georgia'
  ctx.fillText('0km',28,38)
  ctx.font='600 21px sans-serif';ctx.fillStyle='#fffaf4'
  ctx.fillText('B O A R D I N G   P A S S',265,34)
  ctx.fillStyle='#333042';ctx.font='700 52px sans-serif'
  ctx.fillText([page.origin,page.airport].filter(Boolean).join(' → '),28,135)
  ctx.font='700 36px sans-serif';ctx.fillText(page.seat||'',452,132)
  ctx.font='500 22px sans-serif';ctx.fillText(page.date,30,177)
  ctx.fillStyle='#cf7152';ctx.fillRect(0,195,590,11)
  ctx.restore()
  const x=[438,571,352][view]
  return [left?x:width-x,[866,827,898][view],left?-.24:.24]
}
export function surface(){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  return canvas
}
export async function backdrop(page:Page){
  const canvas=surface(),ctx=canvas.getContext('2d')!
  const view=Array.from(page.id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%3
  let anchor:View|undefined
  const slug=page.slug
  try{
    if(page.airport)anchor=cabin(ctx,page,await decode('/media/cabin-sky.jpg'),view)
    else if(slug && Object.hasOwn(desks,slug)){
      const [x,y,crop]=desks[slug][view]
      cover(ctx,await decode('/art/atlas/'+slug+'.webp'),crop/(880-506*1.5))
      anchor=[(x-crop)*height/506,y*height/506,[-.34,.25,-.1][view]]
    }
  }catch{/* offline or absent art uses an unlocated studio backdrop */}
  if(!anchor){
    ctx.fillStyle=gradient(ctx,0,840,'#46475c','#bc8276','#ffd9a7')
    ctx.fillRect(0,0,width,height)
    ctx.font='italic bold 112px Georgia';ctx.fillStyle='#ffedd77d'
    ctx.fillText('0km',128,248)
    tray(ctx)
    anchor=[[508,959,625][view],860,[.22,-.31,.08][view]]
  }
  const shade=ctx.createRadialGradient(720,450,276,720,450,895)
  shade.addColorStop(0,'#28121c00');shade.addColorStop(1,'#29121c51')
  ctx.fillStyle=shade;ctx.fillRect(0,0,width,height)
  return {canvas,anchor,view}
}

// Measure the dressed silhouette, including hats/ears, rather than scaling a model's preview box.
function ground(ctx:Brush,figure:HTMLCanvasElement,[x,y]:View,view:number){
  const sample=document.createElement('canvas')
  sample.width=sample.height=figure.width
  const pixels=sample.getContext('2d')!
  pixels.drawImage(figure,0,0)
  const rgba=pixels.getImageData(0,0,sample.width,sample.height).data
  let top=sample.height,bottom=0
  for(let i=3;i<rgba.length;i+=4){
    if(rgba[i]<60)continue
    const row=Math.floor(i/(4*sample.width))
    top=Math.min(top,row);bottom=Math.max(bottom,row)
  }
  if(top>=bottom)throw Error('Figure unavailable')
  const h=height*[.32,.295,.34][view],scale=h/(bottom+1-top)
  const side=sample.width*scale
  ctx.save()
  ctx.translate(x,y)
  for(const [w,d,opacity] of [[.42,.085,.47],[.26,.046,.84]]){
    ctx.save()
    ctx.scale(w*h,d*h)
    const shadow=ctx.createRadialGradient(0,0,0,0,0,1)
    shadow.addColorStop(0,'rgba(35,14,9,'+opacity+')');shadow.addColorStop(1,'rgba(35,14,9,0)')
    ctx.fillStyle=shadow;ctx.fillRect(-1,-1,2,2)
    ctx.restore()
  }
  ctx.imageSmoothingQuality='high'
  ctx.filter='brightness(.96) saturate(.96)'
  ctx.drawImage(sample,-side/2,-(bottom+1)*scale+3,side,side)
  ctx.restore()
}
export async function spaceShot(page:Page,signal:AbortSignal){
  const {canvas,anchor,view}=await backdrop(page)
  let included=false
  signal.throwIfAborted()
  if(page.outfit){
    try{
      const {figure}=await import('./keepsakeAvatar')
      const model=await figure(page.outfit,false,anchor[2],signal)
      try{
        ground(canvas.getContext('2d')!,model.draw(400+view*820)!,anchor,view)
        included=true
      }finally{model.dispose()}
    }catch{signal.throwIfAborted()}
  }
  const blob=await new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(b=>b?resolve(b):reject(Error('Photo unavailable')),'image/jpeg',.95)
  })
  return {blob,included}
}
export async function savedShot(page:Page,signal:AbortSignal){
  const res=await fetch('/api/v1/me/passport/'+encodeURIComponent(page.id)+'/photo',{
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),cache:'no-store'
  })
  if(!res.ok||!res.headers.get('content-type')?.startsWith('image/jpeg'))throw Error('Photo unavailable')
  return res.blob()
}
export function source(blob:Blob){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
