// Positions are pixels in the mirrored 1440 × 960 photograph. All rotations
// are radians, clockwise on screen, positive towards the right and down.
export type Pose = {
  x:number; y:number; width:number; angle:number; yaw:number; pitch:number
  blink:number; smile:number; mouth:number; shoulder:number
}

type Point = {x:number;y:number;z:number;visibility?:number}
export type Features = {
  eyes: [Point,Point,Point,Point]
  cheeks: [Point,Point]
  nose: Point
  chin: Point
  shoulders?: [Point,Point]
  blink:number; smile:number; mouth:number
}

const limit=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
const strength=(n:number)=>limit(n,0,1)
const sx=1440,sy=960
const distance=(a:Point,b:Point)=>Math.hypot((b.x-a.x)*sx,(b.y-a.y)*sy)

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
  const yaw=.65*Math.atan2((right.z-left.z)*sx,eyes)+.35*(noseOffset/eyes)*2
  const pitch=(down(f.nose)/chin-.4)*2
  let shoulder=0
  if(f.shoulders){
    const [a,b]=f.shoulders
    const [p,q]=a.x<b.x?[a,b]:[b,a]
    // Lose shoulders independently of the face when hands or furniture
    // occlude them. Never apply a bystander's distant shoulder line.
    if(Math.min(p.visibility??1,q.visibility??1)>.45 && (q.x-p.x)*sx>width*.62 &&
       x>p.x*sx && x<q.x*sx && (p.y+q.y)*sy/2>y)
      shoulder=limit(Math.atan2((q.y-p.y)*sy,(q.x-p.x)*sx),-.55,.55)
  }
  const pose={x,y,width,angle:limit(angle,-.85,.85),yaw:limit(yaw,-.95,.95),
    pitch:limit(pitch,-.65,.65),shoulder,blink:strength(f.blink),
    smile:strength(f.smile),mouth:strength(f.mouth)}
  if(Object.values(pose).every(Number.isFinite))return pose
}

export function smoothPortrait(previous:Pose|undefined, current:Pose, delta:number) {
  if(!previous || delta>360 || delta<=0)return current
  const out={...current}
  // Fast facial events must survive even on a device with a low sample rate.
  const motion=1-Math.exp(-delta/68), expression=1-Math.exp(-delta/32)
  for(const k of ['x','y','width','angle','yaw','pitch','shoulder','smile','blink','mouth'] as const){
    const fraction=k==='blink'||k==='smile'||k==='mouth'?expression:motion
    out[k]=previous[k]+fraction*(current[k]-previous[k])
  }
  return out
}

export function startPortrait(onPose:(pose:Pose|undefined)=>void,onError:()=>void) {
  let worker:Worker|undefined,ready=false,waiting=false,stopped=false
  let previous:Pose|undefined,seen=-Infinity,sent=-Infinity,timer=0
  const low=(navigator.hardwareConcurrency||4)<=4
  const minInterval=low?132:90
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
    worker.onmessage=({data}:MessageEvent<{ready?:boolean;failed?:boolean;time:number;face?:Features}>)=>{
      if(stopped)return
      clearTimeout(timer)
      if(data.failed)return fail()
      if(data.ready){ready=true;return}
      waiting=false
      const latency=performance.now()-data.time
      // Leave CPU time for the hand tracker; never build a backlog.
      interval=limit(interval*.65+latency*.55,minInterval,350)
      if(!data.face || latency>580)return
      const pose=portraitPose(data.face)
      if(!pose)return
      previous=smoothPortrait(previous,pose,data.time-seen)
      seen=data.time
      onPose(previous)
    }
  }catch{fail()}

  async function submit(source:HTMLCanvasElement,time:number) {
    waiting=true
    sent=time
    timer=window.setTimeout(fail,4000)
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
    if(previous && time-seen>Math.max(360,interval*2+140)){
      previous=undefined
      onPose(undefined)
    }
    if(!waiting && time-sent>=interval)void submit(source,time)
  }
  return {sample,stop}
}
