// Positions are pixels in the mirrored 1440 × 960 photograph. All rotations
// are radians, clockwise on screen, positive towards the right and down.
export type Pose = {
  x:number; y:number; width:number; angle:number; yaw:number; pitch:number
  blink:number; smile:number; mouth:number; shoulder:number
  shoulders?:[{x:number;y:number},{x:number;y:number}]
  bodyYaw?:number; time?:number
}

type Point = {x:number;y:number;z:number;visibility?:number}
export type Features = {
  eyes: [Point,Point,Point,Point]
  cheeks: [Point,Point]
  nose: Point
  chin: Point
  matrix?:number[]
  shoulders?: [Point,Point]
  worldShoulders?: [Point,Point]
  bodyNose?:Point
  blink:number; smile:number; mouth:number
}

const limit=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
const strength=(n:number)=>limit(n,0,1)
const sx=1440,sy=960
const distance=(a:Point,b:Point)=>Math.hypot((b.x-a.x)*sx,(b.y-a.y)*sy)

export type Body=Pick<Features,'shoulders'|'worldShoulders'|'bodyNose'>
function upperBody({shoulders,worldShoulders,bodyNose}:Body,{x,y,width}:Pick<Pose,'x'|'y'|'width'>){
  if(!shoulders)return
  const i=shoulders[0].x<shoulders[1].x?0:1
  const p=shoulders[i],q=shoulders[1-i]
  const dx=(q.x-p.x)*sx,dy=(q.y-p.y)*sy
  const gap=(p.y+q.y)*sy/2-y
  // Match the pose to the tracked face even when the user leans sideways.
  // Never borrow a bystander's shoulders or a barely visible shoulder line.
  if(!(Math.min(p.visibility??1,q.visibility??1)>.45 && dx>width*.62 && dx<width*4.5 &&
    Math.abs((p.x+q.x)*sx/2-x)<width*1.45 && gap>width*.25 && gap<width*2.8))return
  if(bodyNose && Math.hypot(bodyNose.x*sx-x,bodyNose.y*sy-y)>width*.82)return
  // World coordinates avoid perspective distortion. Normalized depth also
  // uses image width as its unit when metric landmarks are unavailable.
  const a=worldShoulders?.[i],b=worldShoulders?.[1-i]
  const yaw=a && b && b.x>a.x
    ? Math.atan2(b.z-a.z,Math.hypot(b.x-a.x,b.y-a.y))
    : Math.atan2((q.z-p.z)*sx,Math.hypot(dx,dy))
  if(!Number.isFinite(yaw))return
  return {
    shoulder:limit(Math.atan2(dy,dx),-.55,.55), bodyYaw:limit(yaw,-.95,.95),
    shoulders:[{x:p.x*sx,y:p.y*sy},{x:q.x*sx,y:q.y*sy}] as NonNullable<Pose['shoulders']>
  }
}

export function portraitPose(f:Features): Pose|undefined {
  // Use fixed eye corners rather than pupils, which move with gaze.
  const [left,innerLeft,innerRight,right]=f.eyes
  const [l,r]=f.cheeks
  const eyes=distance(left,right)
  const width=Math.hypot(distance(l,r),(r.z-l.z)*sx)
  if(width<65 || width>sx || eyes<30 || eyes>width || right.x<=left.x)return
  const x=(left.x+innerLeft.x+innerRight.x+right.x)*sx/4
  const y=(left.y+innerLeft.y+innerRight.y+right.y)*sy/4
  if(x<0 || x>sx || y<0 || y>sy)return
  const angle=Math.atan2((right.y-left.y)*sy,(right.x-left.x)*sx)
  const sin=Math.sin(angle),cos=Math.cos(angle)
  // Project in the face's reference frame so roll is independent of pitch.
  const down=(p:Point)=>(p.y*sy-y)*cos-(p.x*sx-x)*sin
  const chin=down(f.chin)
  if(chin<eyes*.36)return
  const noseOffset=(f.nose.x*sx-x)*cos+(f.nose.y*sy-y)*sin
  let yaw=.65*Math.atan2((right.z-left.z)*sx,eyes)+.35*(noseOffset/eyes)*2
  let pitch=(down(f.nose)/chin-.4)*2
  // MediaPipe's column-major canonical face transform (ZYX). Using the
  // rotation rather than the chin position keeps jaw opening out of pitch.
  // Use projected eye corners for roll and registration in the actual image.
  const m=f.matrix
  if(m?.length===16 && m.every(Number.isFinite) && Math.hypot(m[0],m[1])>.01 && m[10]>0){
    yaw=Math.atan2(-m[2],Math.hypot(m[0],m[1]))
    pitch=Math.atan2(m[6],m[10])
  }
  const pose={x,y,width,angle:limit(angle,-.85,.85),yaw:limit(yaw,-.95,.95),
    pitch:limit(pitch,-.65,.65),shoulder:0,blink:strength(f.blink),
    smile:strength(f.smile),mouth:strength(f.mouth)}
  if(!Object.values(pose).every(Number.isFinite))return
  const body=upperBody(f,pose)
  return body ? {...pose,...body} : pose
}

// Adapt to the rate of motion in face widths or radians per second, so the
// same gesture settles at any subject distance or inference cadence.
function response(delta:number,speed:number,rest:number,fast:number){
  return 1-Math.exp(-delta/(fast+(rest-fast)/(1+speed*speed)))
}

export function smoothPortrait(previous:Pose|undefined, current:Pose, delta:number) {
  if(!previous || delta>360 || delta<=0)return current
  const out={...current}
  // Fast facial events must survive even on a device with a low sample rate.
  const speed=1000/delta
  const motion=response(delta,Math.hypot(current.x-previous.x,current.y-previous.y)/current.width*speed,95,13)
  const expression=1-Math.exp(-delta/15)
  for(const k of ['x','y','width','angle','yaw','pitch','smile','blink','mouth'] as const){
    const difference=Math.abs(current[k]-previous[k])
    const fraction=k==='blink'||k==='smile'||k==='mouth'?expression
      :k==='x'||k==='y'?motion
      :response(delta,difference*speed/(k==='width'?current.width:2),95,18)
    out[k]=previous[k]+fraction*(current[k]-previous[k])
  }
  if(current.shoulders && previous.shoulders){
    const a=previous.shoulders,b=current.shoulders
    const travel=Math.max(...b.map((p,i)=>Math.hypot(p.x-a[i].x,p.y-a[i].y)))
    const blend=response(delta,travel*speed/current.width,140,32)
    const point=(i:number)=>({x:a[i].x+(b[i].x-a[i].x)*blend,y:a[i].y+(b[i].y-a[i].y)*blend})
    const [left,right]=out.shoulders=[point(0),point(1)]
    out.shoulder=limit(Math.atan2(right.y-left.y,right.x-left.x),-.55,.55)
    const yaw=current.bodyYaw??0,old=previous.bodyYaw??0
    out.bodyYaw=old+(yaw-old)*response(delta,Math.abs(yaw-old)*speed/2,150,38)
  }
  return out
}

export function startPortrait(onPose:(pose:Pose|undefined)=>void,onError:()=>void) {
  let worker:Worker|undefined,ready=false,waiting=false,stopped=false
  let previous:Pose|undefined,seen=-Infinity,sent=-Infinity,bodySeen=-Infinity,timer=0
  const low=(navigator.hardwareConcurrency||4)<=4
  const minInterval=low?64:40
  let interval=minInterval
  const sampleCanvas=document.createElement('canvas')
  sampleCanvas.width=low?384:480
  sampleCanvas.height=sampleCanvas.width*2/3
  const ctx=sampleCanvas.getContext('2d',{alpha:false})
  function stop() {
    if(stopped)return
    stopped=true
    clearTimeout(timer)
    worker?.terminate()
    worker=undefined
    previous=undefined
    sampleCanvas.width=sampleCanvas.height=0
  }
  function fail(){
    if(stopped)return
    stop()
    onError()
  }
  try {
    if(!ctx || !window.createImageBitmap || !window.OffscreenCanvas)throw Error('Unsupported')
    worker=new Worker(new URL('./portraitTrack.worker.ts',import.meta.url),{type:'module'})
    worker.onerror=worker.onmessageerror=fail
    timer=window.setTimeout(fail,20000)
    worker.onmessage=({data}:MessageEvent<{
      ready?:boolean;failed?:boolean;time:number;face?:Features;pendingBody?:boolean;body?:Body
    }>)=>{
      if(stopped)return
      if(data.failed)return fail()
      if(data.ready){clearTimeout(timer);ready=true;return}
      if(!waiting || data.time!==sent)return
      waiting=!!data.pendingBody
      const latency=Math.max(0,performance.now()-data.time)
      if(!waiting){
        clearTimeout(timer)
        // Account for the full cost of a sample, including occasional body
        // inference. Never enqueue a second bitmap behind a busy worker.
        interval=limit(interval*.75+Math.min(latency,240)*.35,minInterval,210)
      }
      if(latency>320)return
      if(data.body){
        if(!previous || data.time!==seen)return
        const body=upperBody(data.body,previous)
        if(!body)return
        previous=smoothPortrait(previous,{...previous,...body},data.time-bodySeen)
        bodySeen=data.time
        onPose(previous)
        return
      }
      if(!data.face)return
      const pose=portraitPose(data.face)
      if(!pose)return
      pose.time=data.time
      // Reuse only a recent shoulder observation. Do not repeatedly filter
      // the same measurement at the higher face update rate.
      if(pose.shoulders)bodySeen=data.time
      else if(previous?.shoulders && data.time-bodySeen<(low?520:350) && data.time-seen<240){
        pose.shoulders=previous.shoulders
        pose.shoulder=previous.shoulder
        pose.bodyYaw=previous.bodyYaw
      }
      previous=smoothPortrait(previous,pose,data.time-seen)
      seen=data.time
      onPose(previous)
    }
  }catch{fail()}

  async function submit(source:HTMLCanvasElement,time:number) {
    waiting=true
    sent=time
    timer=window.setTimeout(fail,previous?4500:12000)
    try {
      ctx!.drawImage(source,0,0,sampleCanvas.width,sampleCanvas.height)
      const bitmap=await createImageBitmap(sampleCanvas)
      if(!worker){bitmap.close();return}
      // Clear the staging pixels; only the transferred bitmap is in flight.
      ctx!.clearRect(0,0,sampleCanvas.width,sampleCanvas.height)
      try{worker.postMessage({image:bitmap,time},[bitmap])}
      catch(e){bitmap.close();throw e}
    }catch{fail()}
  }
  function sample(source:HTMLCanvasElement,time:number) {
    if(stopped || !ready)return
    if(previous && time-seen>Math.max(280,interval*2+90)){
      previous=undefined
      onPose(undefined)
    }
    if(!waiting && time-sent>=interval)void submit(source,time)
  }
  return {sample,stop}
}
