<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, Camera, Move, Scan, RotateCcw } from 'lucide-vue-next'
import { W, H, FrameTracker, type Frame, type Point } from './handFrame'

import { startPortrait, type Pose } from './portraitTrack'
import { useInteractionAudio } from './interactionAudio'

const effects=useInteractionAudio()
const props=defineProps<{
  background:HTMLImageElement
  avatar:HTMLImageElement
  animate:(time:number,pose:Pose)=>HTMLCanvasElement|undefined
  metrics:()=>{eyeCenter:Point;faceWidth:number}
  retake:boolean
}>()
const emit=defineEmits<{capture:[blob:Blob];back:[]}>()
const canvas=ref<HTMLCanvasElement>()
const state=ref<'idle'|'opening'|'live'|'saving'>('idle')
const mode=ref<'loading'|'tracking'|'manual'>('loading')
const privacy='미리보기 전체가 사진에 담겨요. 프레임 밖의 실제 얼굴과 주변을 확인하세요.'
const instructions='양손으로 네모를 만들어 보세요.'
const issue=ref(''), hint=ref(''), present=ref(false), ready=ref(false), framed=ref(false)
const size=ref(44), tilt=ref(0), centre={x:W/2,y:H/2}
const tracker=new FrameTracker()
const retry='프레임을 다시 만들어 주세요'
const status=computed(()=>{
  if(state.value==='idle')return instructions
  if(state.value==='saving')return '찰칵!'
  if(state.value==='opening')return '카메라 연결을 기다리고 있어요.'
  if(mode.value==='loading')return '손 인식을 준비하고 있어요.'
  if(mode.value==='manual')return '프레임을 끌거나 방향키로 옮겨 보세요.'
  if(ready.value)return '엄지와 검지를 맞대면 찰칵!'
  if(!present.value)return instructions
  return framed.value?'손가락을 벌리고 잠깐 멈춰 주세요.':'얼굴 전체가 손 안에 보이게 해 주세요.'
})
let generation=0, raf=0, videoCallback=0, deadline=0, lastDraw=0
let active:MediaStream|undefined, video:HTMLVideoElement|undefined
let worker:Worker|undefined, analysing=false, lastRequest=0, lastResult=0, lastFrame=-1
let portrait:ReturnType<typeof startPortrait>|undefined, pose:Pose|undefined, drawn:Pose|undefined
let sample:HTMLCanvasElement|undefined, dragging:number|undefined
let faceFailed=false, hadFace=false, slowFrames=0

function surface(width=W,height=H){
  const out=document.createElement('canvas')
  out.width=width
  out.height=height
  return out
}

// The previous complete composite and a pending preview are swapped only
// after the matching hand inference confirms the window was still intact.
const maxAge=250
let candidate=surface(), pending=surface(), pendingTime=-1, expires=0
let capturedAt=-Infinity
function discard(){
  clearTimeout(expires)
  if(Number.isFinite(capturedAt))candidate.getContext('2d')!.clearRect(0,0,W,H)
  capturedAt=-Infinity
  ready.value=false
}
function promote(time:number){
  if(performance.now()-time>maxAge){
    pending.getContext('2d')!.clearRect(0,0,W,H)
    return
  }
  clearTimeout(expires)
  const previous=candidate
  candidate=pending
  pending=previous
  pending.getContext('2d')!.clearRect(0,0,W,H)
  capturedAt=time
  ready.value=true
  issue.value=''
  expires=window.setTimeout(discard,Math.max(0,time+maxAge-performance.now()))
}
function stopTracker(){
  clearTimeout(deadline)
  worker?.terminate()
  worker=undefined
  analysing=false
  slowFrames=0
  if(sample)sample.width=0
  sample=undefined
  tracker.clear()
  discard()
  pending.getContext('2d')!.clearRect(0,0,W,H)
  pendingTime=-1
  present.value=framed.value=false
}
function closeCamera(){
  generation++
  cancelAnimationFrame(raf)
  if(videoCallback)video?.cancelVideoFrameCallback(videoCallback)
  videoCallback=0
  stopTracker()
  active?.getTracks().forEach(t=>{t.onended=null;t.stop()})
  active=undefined
  if(video){video.pause();video.srcObject=null;video=undefined}
  portrait?.stop()
  portrait=undefined
  pose=drawn=undefined
  bounds=[]
  faceFailed=hadFace=false
  dragging=undefined
}
function stop(message=''){
  closeCamera()
  state.value='idle'
  issue.value=message
  hint.value=''
  mode.value='loading'
  canvas.value?.getContext('2d')?.clearRect(0,0,W,H)
}
function back(){
  stop()
  emit('back')
}
function leave(){
  if(state.value==='live'||state.value==='opening')stop('카메라를 껐어요. 다시 시작할 수 있어요.')
}
function hidden(){if(document.hidden)leave()}
onMounted(()=>{
  if(props.retake)void start()
  document.addEventListener('visibilitychange',hidden)
  window.addEventListener('pagehide',leave)
})
onBeforeUnmount(()=>{
  document.removeEventListener('visibilitychange',hidden)
  window.removeEventListener('pagehide',leave)
  closeCamera()
  pending.width=candidate.width=0
})

async function start(){
  if(state.value!=='idle')return
  if(!isSecureContext || !navigator.mediaDevices?.getUserMedia){
    issue.value='카메라를 사용할 수 없는 환경이에요. HTTPS 또는 로컬 주소에서 열어 주세요.'
    return
  }
  const id=++generation
  issue.value=hint.value=''
  state.value='opening'
  try{
    const stream=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'user'},width:{ideal:1600},height:{ideal:1080}},audio:false
    })
    if(id!==generation){
      stream.getTracks().forEach(t=>t.stop())
      return
    }
    active=stream
    for(const t of stream.getVideoTracks())t.onended=()=>stop('카메라 연결이 끊어졌어요.')
    video=document.createElement('video')
    video.muted=true
    video.playsInline=true
    video.srcObject=stream
    await video.play()
    if(id!==generation)return
    if(!canvas.value?.getContext('2d'))throw Error()
    state.value='live'
    lastDraw=lastRequest=0
    lastFrame=-1
    portrait=startPortrait(next=>{
      pose=next
      if(next)hadFace=true
    },()=>{
      faceFailed=true
      pose=drawn=undefined
      bounds=[]
      hadFace=false
      hint.value='얼굴 추적을 사용할 수 없어 기본 포즈로 보여드려요.'
    })
    automatic()
    schedule()
  }catch(e){
    if(id!==generation)return
    stop(e instanceof DOMException && e.name==='NotAllowedError'
      ?'카메라 권한을 확인하거나 공간 사진을 선택하세요.'
      :'카메라를 열 수 없어요. 연결 상태를 확인하거나 공간 사진을 선택하세요.')
  }
}

function manual(failed=false){
  stopTracker()
  issue.value=''
  hint.value=failed?'손 인식을 준비하지 못해 수동으로 전환했어요.':''
  mode.value='manual'
}
function automatic(){
  stopTracker()
  issue.value=hint.value=''
  mode.value='loading'
  try{
    if(!window.createImageBitmap || !window.OffscreenCanvas)return manual(true)
    const runner=new Worker(new URL('./handFrame.worker.ts',import.meta.url),{type:'module'})
    worker=runner
    deadline=window.setTimeout(()=>manual(true),20000)
    runner.onerror=()=>{if(worker===runner)manual(true)}
    runner.onmessage=({data}:{data:{ready?:boolean;failed?:boolean;landmarks:Point[][];time:number}})=>{
      if(worker!==runner)return
      clearTimeout(deadline)
      if(data.failed)return manual(true)
      lastResult=performance.now()
      if(data.ready){
        sample=surface(480,320)
        mode.value='tracking'
        return
      }
      analysing=false
      const latency=lastResult-data.time
      tracker.adjustLatency(latency)
      slowFrames=latency>95?slowFrames+1:Math.max(0,slowFrames-2)
      if(slowFrames>=5 && !hint.value)hint.value='손 인식이 느려요. 수동 프레임으로도 찍을 수 있어요.'
      if(!slowFrames && !faceFailed)hint.value=''
      const take=tracker.update(latency<=tracker.tolerance?data.landmarks:[],data.time)
      if(take){capture();return}
      present.value=!!tracker.frame
      if(!tracker.ready)discard()
      if(tracker.valid && tracker.ready && data.time===pendingTime)promote(data.time)
      else if(pendingTime>=0)pending.getContext('2d')!.clearRect(0,0,W,H)
      pendingTime=-1
    }
  }catch{manual(true)}
}

async function inspect(runner:Worker,input:HTMLCanvasElement,time:number){
  analysing=true
  lastRequest=time
  deadline=window.setTimeout(()=>manual(true),4500)
  try{
    const ctx=input.getContext('2d')!
    ctx.drawImage(canvas.value!,0,0,input.width,input.height)
    const image=await createImageBitmap(input)
    ctx.clearRect(0,0,input.width,input.height)
    if(worker!==runner){image.close();return}
    try{runner.postMessage({image,time},[image])}
    catch(e){image.close();throw e}
  }catch{if(worker===runner)manual(true)}
}

function dragFrame():Frame{
  const w=W*size.value/100,h=w*.78,angle=tilt.value*Math.PI/180
  const cos=Math.cos(angle),sin=Math.abs(Math.sin(angle))
  const xMin=(w*cos+h*sin)/2,yMin=(h*cos+w*sin)/2
  centre.x=Math.max(xMin,Math.min(W-xMin,centre.x))
  centre.y=Math.max(yMin,Math.min(H-yMin,centre.y))
  return {...centre,w,h,angle}
}
function drag(e:PointerEvent){
  if(mode.value!=='manual'||!canvas.value||state.value!=='live')return
  if(e.type==='pointerdown'){
    canvas.value.setPointerCapture(e.pointerId)
    dragging=e.pointerId
  }
  if(dragging!==e.pointerId)return
  const rect=canvas.value.getBoundingClientRect()
  centre.x=W*(e.clientX-rect.left)/rect.width
  centre.y=H*(e.clientY-rect.top)/rect.height
}
function move(e:KeyboardEvent){
  if(mode.value!=='manual'||!e.key.startsWith('Arrow'))return
  e.stopPropagation()
  e.preventDefault()
  if(e.key==='ArrowLeft')centre.x-=20
  if(e.key==='ArrowRight')centre.x+=20
  if(e.key==='ArrowUp')centre.y-=20
  if(e.key==='ArrowDown')centre.y+=20
}

// Only the mask follows the hands. Position, scale and expression come from
// the portrait tracker in the same mirrored coordinates as the video.
const layer=surface(640,1040), probe=surface(48,78)
const portraitRatio=layer.height/layer.width
let bounds:Point[]=[]
function silhouette(img:CanvasImageSource){
  // Measure opaque pixels in the head region, including ears and headwear.
  // This also rejects an empty WebGL frame on context loss.
  const ctx=probe.getContext('2d',{willReadFrequently:true})!
  ctx.clearRect(0,0,48,78)
  ctx.drawImage(img,0,0,48,78)
  const rgba=ctx.getImageData(0,0,48,48).data
  const edges:Point[]=[]
  for(let y=0;y<35;y++){
    let l=48,r=-1
    for(let x=0;x<48;x++)if(rgba[(y*48+x)*4+3]>75){l=Math.min(l,x);r=x}
    if(r>=l)edges.push({x:l/48,y:y/48},{x:(r+1)/48,y:y/48})
  }
  return edges
}
function compose(ctx:CanvasRenderingContext2D,frame:Frame,now:number){
  const {x,y,w,h,angle}=frame
  let img:CanvasImageSource=props.avatar
  let side=420,left=(W-side)/2,top=(H-side)/2
  if(pose){
    // Translation and scale are cheap canvas operations. Do not redraw the
    // complete rig just because the eye position changed by a few pixels.
    if(!drawn || Math.abs(drawn.yaw-pose.yaw)>.012 || Math.abs(drawn.pitch-pose.pitch)>.012 ||
      Math.abs(drawn.angle-pose.angle)>.012 || Math.abs(drawn.shoulder-pose.shoulder)>.012 ||
      (drawn.blink>.42)!==(pose.blink>.42) || Math.abs(drawn.smile-pose.smile)>.025 ||
      Math.abs(drawn.mouth-pose.mouth)>.025){
      const face=props.animate(now,pose)
      if(!face)return false
      const copy=layer.getContext('2d')!
      copy.clearRect(0,0,layer.width,layer.height)
      copy.drawImage(face,0,0,layer.width,layer.height)
      bounds=silhouette(layer)
      drawn=pose
    }
    const {eyeCenter,faceWidth}=props.metrics()
    if(!Number.isFinite(faceWidth)||faceWidth<=0)return false
    side=pose.width/faceWidth
    left=pose.x-eyeCenter.x*side
    top=pose.y-eyeCenter.y*side*portraitRatio
    img=layer
  }else{
    if(hadFace || (!faceFailed && mode.value!=='manual'))return false
    if(!bounds.length)bounds=silhouette(img)
  }
  if(bounds.length<16 || !Number.isFinite(side+left+top))return false
  const scale=Math.max(W/props.background.naturalWidth,H/props.background.naturalHeight)
  const sw=props.background.naturalWidth*scale,sh=props.background.naturalHeight*scale
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.beginPath()
  if(ctx.roundRect)ctx.roundRect(-w/2,-h/2,w,h,Math.min(w,h)*.045)
  else ctx.rect(-w/2,-h/2,w,h)
  ctx.clip()
  ctx.resetTransform()
  ctx.drawImage(props.background,(W-sw)/2,(H-sh)/2,sw,sh)
  ctx.drawImage(img,left,top,side,side*portraitRatio)
  ctx.restore()
  const cos=Math.cos(angle),sin=Math.sin(angle)
  return bounds.every(p=>{
    const dx=left+side*p.x-x,dy=top+side*p.y-y
    return Math.abs(dx*cos+dy*sin)<w/2-4 && Math.abs(dy*cos-dx*sin)<h/2-4
  })
}
function render(now:number){
  if(!video || video.readyState<2 || !video.videoWidth || !canvas.value)return
  if(mode.value==='tracking' && now-lastResult>tracker.tolerance){
    tracker.clear()
    present.value=false
    discard()
  }
  const ctx=canvas.value.getContext('2d')!
  const scale=Math.max(W/video.videoWidth,H/video.videoHeight)
  const vw=video.videoWidth*scale,vh=video.videoHeight*scale
  ctx.setTransform(-1,0,0,1,W,0)
  ctx.drawImage(video,(W-vw)/2,(H-vh)/2,vw,vh)
  ctx.resetTransform()
  portrait?.sample(canvas.value,now)
  const manualMode=mode.value==='manual'
  const check=mode.value==='tracking' && !analysing && now-lastRequest>=24
  if(check && worker && sample)void inspect(worker,sample,now)
  const frame=manualMode?dragFrame():tracker.frame
  framed.value=!!frame && compose(ctx,frame,now)
  if(framed.value && (manualMode || (check && tracker.ready && tracker.valid))){
    pending.getContext('2d')!.drawImage(canvas.value,0,0)
    pendingTime=now
    if(manualMode)promote(now)
  }else if(manualMode)discard()
}
function schedule(){
  if(video?.requestVideoFrameCallback){
    // Count distinct camera frames, not repeated animation ticks over a
    // frozen image. A stalled camera must never confirm a pinch.
    videoCallback=video.requestVideoFrameCallback((_,metadata)=>draw(metadata.mediaTime))
  }else raf=requestAnimationFrame(()=>draw(video?.currentTime ?? -1))
}
function draw(frameTime:number){
  if(state.value!=='live')return
  const now=performance.now()
  if(frameTime!==lastFrame && now-lastDraw>=22){
    lastFrame=frameTime
    lastDraw=now
    try{render(now)}catch{stop('미리보기를 만들 수 없어요. 공간 사진으로 돌아가세요.');return}
  }
  schedule()
}
function capture(){
  const display=canvas.value
  if(state.value!=='live'||!display)return
  if(performance.now()-capturedAt>maxAge){
    discard()
    issue.value=retry
    return
  }
  // Both triggers acquire the same lock before copying or encoding. The
  // shutter flash is a DOM overlay, never drawn onto the frozen photograph.
  state.value='saving'
  const failure='사진을 만들지 못했어요. 다시 시작하거나 공간 사진을 선택하세요.'
  try{
    display.getContext('2d')!.drawImage(candidate,0,0)
    closeCamera()
    const id=generation
    void effects.play('shutter',()=>id===generation)
    const flash=new Promise<void>(resolve=>window.setTimeout(resolve,180))
    display.toBlob(async blob=>{
      await flash
      if(id!==generation)return
      if(!blob || !blob.size || blob.type!=='image/jpeg'){stop(failure);return}
      emit('capture',blob)
    },'image/jpeg',.93)
  }catch{stop(failure)}
}
</script>
<template>
  <section class="hf" aria-label="손가락 프레임">
    <div class="hf-top">
      <button type="button" @click="back"><ArrowLeft :size="16"/>공간 사진으로</button>
      <span>손가락 프레임</span>
    </div>
    <div class="hf-stage">
      <canvas ref="canvas" :width="W" :height="H"
        :class="{adjust:mode==='manual'}" :tabindex="mode==='manual'?0:-1"
        aria-label="촬영되는 전체 화면" @pointerdown="drag" @pointermove="drag"
        @lostpointercapture="dragging=undefined" @keydown="move"/>
      <div v-if="state==='idle'" class="hf-intro" aria-hidden="true">
        <img :src="background.src" alt=""/><img :src="avatar.src" alt=""/>
      </div>
      <div v-if="state==='saving'" class="hf-flash" aria-hidden="true"/>
    </div>
    <div class="hf-notes">
      <span role="status">{{status}}</span>
      <p v-if="issue || hint" role="alert">{{issue || hint}}</p>
      <small>{{privacy}}</small>
    </div>
    <div v-if="mode==='manual'" class="hf-sliders">
      <label>크기<input v-model.number="size" type="range" min="17" max="56"/></label>
      <label>기울기<input v-model.number="tilt" type="range" min="-32" max="32"/></label>
    </div>
    <div class="hf-actions">
      <button v-if="state==='idle'" type="button" class="hf-main" @click="start">
        <Camera :size="18"/>촬영 시작
      </button>
      <template v-else-if="state==='live'">
        <button v-if="mode!=='manual'" type="button" @click="manual()"><Move :size="16"/>수동 프레임</button>
        <template v-else>
          <button type="button" @click="automatic"><Scan :size="16"/>자동 인식</button>
        </template>
        <button v-if="mode!=='loading'" type="button" class="hf-main" :disabled="!ready" @click="capture">
          <Camera :size="18"/>사진 찍기
        </button>
      </template>
      <button v-if="state==='opening'||state==='live'" type="button" @click="stop()"><RotateCcw :size="15"/>촬영 취소</button>
    </div>
  </section>
</template>
<style scoped>
.hf {display:grid;gap:12px;color:var(--ink);text-align:center}
.hf-top,.hf-actions,.hf-sliders,.hf-sliders label {display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center}
.hf-top {justify-content:space-between;font-size:14px;font-weight:700}
.hf-stage {position:relative;overflow:hidden;aspect-ratio:3/2;width:min(100%,78dvh);margin-inline:auto;
  border-radius:18px;background:radial-gradient(ellipse at 50% 120%,#6a4f44,#24252f 75%);box-shadow:var(--paper-depth)}
.hf canvas {display:block;width:100%;height:100%}
.hf canvas.adjust {touch-action:none;cursor:move}
.hf canvas:focus-visible {outline:3px solid var(--apricot);outline-offset:-5px}
.hf-intro,.hf-flash {position:absolute;inset:0;pointer-events:none}
.hf-intro img {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hf-intro img+img {top:8%;margin:auto;width:64%;height:92%;object-fit:contain}
.hf-flash {animation:hf-shutter .18s ease-out both;background:#fff8ec}
@keyframes hf-shutter {from{opacity:.55}to{opacity:0}}
@media(prefers-reduced-motion:reduce){.hf-flash{animation:none;background:none;box-shadow:inset 0 0 0 3px var(--apricot)}}
.hf button:disabled {opacity:.6;cursor:default}
.hf-notes {display:grid;gap:5px;line-height:1.5;word-break:keep-all}
.hf-notes span {font-size:16px;font-weight:700}
.hf-notes p {margin:0;color:var(--ink);font-size:14px;font-weight:630}
.hf-notes small {font-size:13px;color:var(--muted)}
.hf-sliders {column-gap:20px}
.hf-sliders label {font-size:14px;font-weight:650;color:var(--ink)}
.hf-sliders input[type=range] {accent-color:var(--focus);height:36px;min-height:0;width:120px;padding:0}
.hf button {cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:42px;
  padding:7px 14px;border:var(--paper-edge);border-radius:22px;background:var(--panel);color:var(--ink);font-size:14px;font-weight:650}
.hf button.hf-main {background:var(--apricot);color:var(--graphite);padding-inline:20px;border-color:transparent}
.hf button:focus-visible,.hf button:enabled:hover {outline:2px solid var(--focus);outline-offset:2px}
@media(max-width:520px){
  .hf {gap:10px}
  .hf button,.hf button.hf-main {font-size:13px;min-height:42px;padding-inline:10px}
  .hf-top {font-size:13px}
  .hf-sliders label {font-size:13px}
  .hf-sliders input[type=range]{width:90px}
}
</style>
