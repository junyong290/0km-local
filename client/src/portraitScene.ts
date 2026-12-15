import { H, W, type Frame, type Point } from './handFrame'
import type { Pose } from './portraitTrack'
import { handMask } from './handMask'

export const previewWidth=720, previewHeight=previewWidth*H/W
export type Portrait={
  background:HTMLImageElement
  avatar:HTMLImageElement
  animate:(time:number,pose:Pose|undefined,photo?:boolean)=>HTMLCanvasElement|undefined
  metrics:()=>{eyeCenter:Point;faceWidth:number}
}
export type Composition={frame:Frame;hands:Point[][];time:number;pose?:Pose}
export type Snapshot=Composition & {camera:HTMLCanvasElement}

export function surface(width=W,height=H){
  const out=document.createElement('canvas')
  out.width=width
  out.height=height
  return out
}

export function cameraFrame(video:HTMLVideoElement,canvas:HTMLCanvasElement){
  const ctx=canvas.getContext('2d')!
  const scale=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight)
  const vw=video.videoWidth*scale,vh=video.videoHeight*scale
  ctx.setTransform(-1,0,0,1,canvas.width,0)
  ctx.drawImage(video,(canvas.width-vw)/2,(canvas.height-vh)/2,vw,vh)
  ctx.resetTransform()
}

// The projected eye is measured after moving the bones. No hand coordinate
// is used to place, scale or rotate the character.
function locate(model:Portrait,pose?:Pose){
  const {eyeCenter,faceWidth}=model.metrics()
  const w=pose?pose.width/faceWidth:420,h=w*1.625
  const left=pose?pose.x-eyeCenter.x*w:(W-w)/2
  const top=pose?pose.y-eyeCenter.y*h:(H-w)/2
  return {left,top,w,h}
}

// Translation and perspective scale remain full rate. Skip a new 3D pass
// for changes smaller than a projected pixel, including resting expressions.
function changed(a:Pose|undefined,b:Pose){
  if(!a || Boolean(a.shoulders)!==Boolean(b.shoulders))return true
  for(const k of ['yaw','pitch','angle','shoulder','bodyYaw','mouth','smile','blink'] as const){
    if(Math.abs((a[k]??0)-(b[k]??0))>(k==='blink' || k==='mouth' || k==='smile' ? .02 : .008))return true
  }
  if((a.blink>.56)!==(b.blink>.56))return true
  return b.shoulders?.some((p,i)=>{
    const q=a.shoulders![i]
    return Math.hypot((p.x-b.x)/b.width-(q.x-a.x)/a.width,
      (p.y-b.y)/b.width-(q.y-a.y)/a.width)>.018
  })??false
}

export function compositor(model:Portrait){
  const scene=surface(previewWidth,previewHeight),mask=surface(previewWidth,previewHeight)
  const sky=surface(previewWidth,previewHeight)
  sky.getContext('2d')!.drawImage(model.background,0,0,previewWidth,previewHeight)
  const texture=surface(416,676)
  const probe=surface(48,78)
  let drawn:Pose|undefined
  let solid:Point[]=[]
  let last:Frame|undefined
  function reset(){
    drawn=last=undefined
    solid=[]
    for(const c of [scene,mask,probe,texture])c.getContext('2d')!.clearRect(0,0,c.width,c.height)
  }
  function measure(img:HTMLImageElement|HTMLCanvasElement){
    const ctx=probe.getContext('2d',{willReadFrequently:true})!
    ctx.clearRect(0,0,48,78)
    ctx.drawImage(img,0,0,48,78)
    const data=ctx.getImageData(0,0,48,78).data
    solid=[]
    for(let y=1;y<78;y+=2)for(let x=1;x<48;x+=2){
      if(data[4*(y*48+x)+3]>170)solid.push({x:x/48,y:y/48})
    }
  }
  // Require visible avatar pixels, including a torso-only window. A closing
  // hand cannot replace this frame: FrameTracker rejects collapsed windows.
  function visible(frame:Frame,pose?:Pose){
    const {w,left,top}=locate(model,pose)
    const c=Math.cos(frame.angle),s=Math.sin(frame.angle)
    let inside=0
    for(const p of solid){
      const x=left+p.x*w-frame.x,y=top+p.y*w-frame.y
      if(Math.abs(c*x+s*y)<frame.w*.46 && Math.abs(c*y-s*x)<frame.h*.46)inside++
    }
    return inside>=5 && inside*w*w/576>=Math.min(w*w,frame.w*frame.h)*.055
  }
  function paint(target:HTMLCanvasElement,shot:Composition,raw?:HTMLCanvasElement,debug=5){
    const {time,pose,frame,hands}=shot
    const photo=!!raw
    let actor:HTMLImageElement|HTMLCanvasElement
    if(photo){
      const render=model.animate(time,pose,true)
      if(!render)return false
      actor=render
      measure(actor)
    }else if(pose){
      if(changed(drawn,pose)){
        const render=model.animate(time,pose)
        if(!render)return false
        const ctx=texture.getContext('2d')!
        ctx.clearRect(0,0,texture.width,texture.height)
        ctx.drawImage(render,0,0,texture.width,texture.height)
        if(!drawn || !solid.length)measure(texture)
        drawn=pose
      }
      actor=texture
    }else{
      if(drawn || !solid.length)measure(model.avatar)
      drawn=undefined
      actor=model.avatar
    }
    if(!solid.length)return false
    const ctx=target.getContext('2d')!
    const scale=target.width/W
    if(scene.width!==target.width){
      for(const c of [scene,mask]){c.width=target.width;c.height=target.height}
      last=undefined
    }
    if(last!==frame || photo){
      const m=mask.getContext('2d')!
      m.setTransform(scale,0,0,scale,0,0)
      m.clearRect(0,0,W,H)
      handMask(m,frame,hands,raw)
      last=frame
    }
    const {left,top,w,h}=locate(model,pose)
    if(!Number.isFinite(left+top+w+h))return false
    const layer=scene.getContext('2d')!
    layer.save()
    layer.scale(scale,scale)
    layer.imageSmoothingQuality=photo?'high':'low'
    layer.clearRect(0,0,W,H)
    if(debug!==3){
      const bg=photo?model.background:sky
      const zoom=Math.max(W/bg.width,H/bg.height)
      const sw=bg.width*zoom,sh=bg.height*zoom
      layer.drawImage(bg,(W-sw)/2,(H-sh)/2,sw,sh)
    }
    layer.drawImage(actor,left,top,w,h)
    if(debug!==3){
      layer.globalCompositeOperation='destination-in'
      if(photo)layer.filter='blur(1px)'
      layer.drawImage(mask,0,0,W,H)
    }
    layer.restore()
    if(raw)ctx.drawImage(raw,0,0)
    if(debug>=3 && debug<=4){
      ctx.fillStyle='#232329'
      ctx.fillRect(0,0,target.width,target.height)
    }
    if(debug>=3)ctx.drawImage(debug===4?mask:scene,0,0)
    return visible(frame,pose)
  }
  return {paint,visible,reset}
}
