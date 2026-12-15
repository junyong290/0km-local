import { W, H, type Point } from './handFrame'
import type { Pose } from './portraitTrack'

// Dynamically imported from the dev server only. Draw on the display
// after inference input has been copied, never on the photograph.
export function markers(ctx:CanvasRenderingContext2D,stage:number,hands:Point[][],pose?:Pose){
  if(stage!==1 && stage!==2)return
  ctx.save()
  ctx.scale(ctx.canvas.width/W,ctx.canvas.height/H)
  ctx.lineWidth=5
  ctx.strokeStyle='#50ffe5'
  ctx.fillStyle='#ffb08a'
  function line(points:Point[]){
    ctx.beginPath()
    for(const p of points)ctx.lineTo(p.x,p.y)
    ctx.stroke()
    for(const p of points){
      ctx.beginPath()
      ctx.arc(p.x,p.y,8,0,Math.PI*2)
      ctx.fill()
    }
  }
  if(stage===1)for(const h of hands){
    for(const chain of [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]){
      line(chain.map(i=>({x:h[i].x*W,y:h[i].y*H})))
    }
  }
  if(stage===2 && pose){
    if(pose.shoulders)line(pose.shoulders)
    const {x,y,width:w,angle,yaw,pitch}=pose
    ctx.translate(x,y)
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.ellipse(0,w*.1,w*.5,w*.65,0,0,Math.PI*2)
    ctx.stroke()
    line([{x:-w*.3,y:0},{x:0,y:0},{x:w*.3,y:0}])
    line([{x:0,y:0},{x:yaw*w*.5,y:(.28+pitch*.43)*w}])
  }
  ctx.restore()
}
