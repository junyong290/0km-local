import { W, H, type Point, type Frame } from './handFrame'

// A geometric matte in preview. For the photograph refine the two edges
// independently along each finger, within a narrow band of the tracked bone.
// Compare local colours, never assume a specific skin tone.
type Context = CanvasRenderingContext2D
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
function refine(pixels:Uint8ClampedArray,x:number,y:number,dx:number,dy:number,r:number){
  const colour=(offset:number)=>{
    const u=Math.round(x+dx*offset),v=Math.round(y+dy*offset)
    return u<0||v<0||u>=W||v>=H?-1:4*(u+v*W)
  }
  const ref=colour(0)
  if(ref<0)return r
  let best=28,edge=r
  for(let i=Math.ceil(.62*r);i<1.48*r;i+=2){
    const a=colour(i-2),b=colour(i+2)
    if(a<0||b<0)break
    // Seek a local gradient away from the centre colour. Ignore creases.
    let grad=0,change=0
    for(let j=0;j<3;j++){
      grad+=Math.abs(pixels[a+j]-pixels[b+j])
      change+=Math.abs(pixels[ref+j]-pixels[b+j])-Math.abs(pixels[ref+j]-pixels[a+j])
    }
    const score=(.32*grad+.68*change)/(1+Math.abs(i/r-1))
    if(score>best){best=score;edge=i}
  }
  return edge
}

function finger(ctx:Context,a:Point,b:Point,r:number,pixels?:Uint8ClampedArray){
  const len=distance(a,b)
  if(len<1)return
  ctx.beginPath()
  ctx.moveTo(a.x,a.y)
  ctx.lineTo(b.x,b.y)
  ctx.lineWidth=2*r*(pixels ? .68 : 1)
  ctx.stroke()
  if(!pixels)return
  const dx=(b.y-a.y)/len,dy=(a.x-b.x)/len
  const steps=Math.ceil(len/4)
  ctx.beginPath()
  for(const sign of [-1,1]){
    let width=r
    for(let i=0;i<=steps;i++){
      const t=sign<0?i/steps:1-i/steps
      const x=a.x+t*(b.x-a.x),y=a.y+t*(b.y-a.y)
      width=.4*width+.6*refine(pixels,x,y,sign*dx,sign*dy,r)
      ctx.lineTo(x+sign*dx*width,y+sign*dy*width)
    }
    const tip=sign<0?b:a
    const angle=Math.atan2(sign*dy,sign*dx)
    ctx.arc(tip.x,tip.y,width,angle,angle-Math.PI,true)
  }
  ctx.fill()
}

export function handMask(ctx:Context,frame:Frame,hands:Point[][],photo?:HTMLCanvasElement){
  const {x,y,w,h,angle}=frame
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.beginPath()
  if(ctx.roundRect)ctx.roundRect(-w/2,-h/2,w,h,Math.min(w,h)*.055)
  else ctx.rect(-w/2,-h/2,w,h)
  ctx.fillStyle='#fff'
  ctx.fill()
  ctx.restore()
  if(!hands.length)return
  const pixels=photo?.getContext('2d')!.getImageData(0,0,W,H).data
  ctx.save()
  ctx.globalCompositeOperation='destination-out'
  ctx.lineCap=ctx.lineJoin='round'
  for(const hand of hands){
    const p=hand.map(q=>({x:q.x*W,y:q.y*H}))
    const size=Math.max(distance(p[0],p[9]),distance(p[0],p[5]),distance(p[0],p[17]),distance(p[5],p[17]))
    ctx.beginPath()
    for(const i of [0,1,2,5,9,13,17])ctx.lineTo(p[i].x,p[i].y)
    ctx.closePath()
    ctx.fill()
    ctx.lineWidth=.2*size
    ctx.stroke()
    for(const root of [1,5,9,13,17]){
      for(let j=0;j<3;j++){
        const radius=size*(root===1?.148:root===17?.095:.122)*(1-j*.085)
        finger(ctx,p[root+j],p[root+j+1],radius,pixels)
      }
    }
  }
  ctx.restore()
}
