<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, Camera, Move, Scan, RotateCcw } from 'lucide-vue-next'
import { W, H, FrameTracker, handFrame, type Frame, type Point } from './handFrame'

const props=defineProps<{
  background:HTMLImageElement
  avatar:HTMLImageElement
  animate?:(time:number)=>CanvasImageSource|undefined
}>()
const emit=defineEmits<{capture:[blob:Blob];back:[]}>()
const canvas=ref<HTMLCanvasElement>()
const state=ref<'idle'|'opening'|'live'|'saving'>('idle')
const mode=ref<'loading'|'tracking'|'manual'>('loading')
const privacy='미리보기 전체가 사진에 담겨요. 프레임 밖의 실제 얼굴과 주변을 확인하세요.'
const instructions='양손으로 네모를 만들어 보세요.'
const issue=ref(''), hint=ref(''), present=ref(false), count=ref(0)
const size=ref(38), tilt=ref(0), centre={x:W/2, y:H/2}
const tracker=new FrameTracker()
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
const guide=computed(()=>state.value==='idle'||(state.value==='live'&&mode.value!=='manual'&&!present.value))
const status=computed(()=>{
  if(state.value==='idle')return instructions
  if(state.value==='saving')return '한 컷을 준비하고 있어요.'
  if(state.value==='opening')return '카메라 연결을 기다리고 있어요.'
  if(mode.value==='loading')return '손 인식을 준비하고 있어요.'
  if(mode.value==='manual')return '프레임을 끌거나 방향키로 옮겨 보세요.'
  if(count.value)return '그대로 유지하세요. '+count.value+'초 후 촬영해요.'
  return present.value?'잠시 손을 멈추면 3초 후 촬영해요.':instructions
})
let generation=0, raf=0, deadline=0, lastDraw=0, lastMotion=0
let active:MediaStream|undefined, video:HTMLVideoElement|undefined
let worker:Worker|undefined, analysing=false, lastRequest=0, lastResult=0, lastFrame=-1
let portrait:HTMLCanvasElement|undefined, sample:HTMLCanvasElement|undefined
let dragging:number|undefined

function stopTracker(){
  clearTimeout(deadline)
  worker?.terminate()
  worker=undefined
  analysing=false
  sample=undefined
  tracker.clear()
  count.value=0
  present.value=false
}
function closeCamera(){
  generation++
  cancelAnimationFrame(raf)
  stopTracker()
  active?.getTracks().forEach(t=>{t.onended=null;t.stop()})
  active=undefined
  if(video){video.pause();video.srcObject=null;video=undefined}
  portrait=undefined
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
  document.addEventListener('visibilitychange',hidden)
  window.addEventListener('pagehide',leave)
})
onBeforeUnmount(()=>{
  document.removeEventListener('visibilitychange',hidden)
  window.removeEventListener('pagehide',leave)
  closeCamera()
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
    // Keep the preview light. The final pass uses the full 1440×960 backing store.
    canvas.value.width=864
    canvas.value.height=576
    state.value='live'
    lastMotion=lastDraw=lastRequest=0
    lastFrame=-1
    automatic()
    raf=requestAnimationFrame(draw)
  }catch(e){
    if(id!==generation)return
    stop(e instanceof DOMException && e.name==='NotAllowedError'
      ?'카메라 권한을 확인하거나 공간 사진을 선택하세요.'
      :'카메라를 열 수 없어요. 연결 상태를 확인하거나 공간 사진을 선택하세요.')
  }
}

function manual(failed=false){
  stopTracker()
  hint.value=failed?'손 인식을 준비하지 못해 수동으로 전환했어요.':''
  mode.value='manual'
}
function automatic(){
  stopTracker()
  hint.value=''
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
        sample=document.createElement('canvas')
        sample.width=576
        sample.height=384
        mode.value='tracking'
        return
      }
      analysing=false
      const latency=lastResult-data.time
      tracker.adjustLatency(latency)
      const next=latency<=780?handFrame(data.landmarks):undefined
      const take=tracker.update(next,lastResult)
      present.value=!!tracker.frame
      count.value=tracker.countdown
      if(take)capture()
    }
  }catch{manual(true)}
}

// Read the same crop and mirror as the final photograph, before drawing the
// portrait. Never queue a second inference while one is in flight.
async function inspect(time:number){
  const runner=worker
  if(!runner || !canvas.value || !sample || !video || analysing ||
    time-lastRequest<78 || lastFrame===video.currentTime)return
  lastFrame=video.currentTime
  lastRequest=time
  analysing=true
  deadline=window.setTimeout(()=>manual(true),4500)
  try{
    sample.getContext('2d')!.drawImage(canvas.value,0,0,sample.width,sample.height)
    const image=await createImageBitmap(sample)
    if(worker!==runner){image.close();return}
    runner.postMessage({image,time},[image])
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
function compose(ctx:CanvasRenderingContext2D,frame:Frame,now:number){
  if(props.animate && !reduced && (!portrait||now-lastMotion>96)){
    lastMotion=now
    try{
      const face=props.animate(now)
      if(face){
        if(!portrait){portrait=document.createElement('canvas');portrait.width=portrait.height=640}
        const copy=portrait.getContext('2d')!
        copy.clearRect(0,0,640,640)
        copy.drawImage(face,0,0,640,640)
      }
    }catch{portrait=undefined}
  }
  const {x,y,w,h,angle}=frame
  const scene=props.background
  const scale=Math.max(w/scene.naturalWidth,h/scene.naturalHeight)
  const sw=scene.naturalWidth*scale,sh=scene.naturalHeight*scale
  const face=Math.min(w,h*1.12)
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.beginPath()
  if(ctx.roundRect)ctx.roundRect(-w/2,-h/2,w,h,Math.min(w,h)*.045)
  else ctx.rect(-w/2,-h/2,w,h)
  ctx.clip()
  ctx.drawImage(scene,-sw/2,-sh/2,sw,sh)
  ctx.drawImage(portrait||props.avatar,-face/2,h/2-face+Math.max(0,face-h)*.85,face,face)
  ctx.restore()
}
function render(now:number,final=false){
  if(!video || video.readyState<2 || !video.videoWidth || !canvas.value)return false
  const ctx=canvas.value.getContext('2d')!
  const scale=Math.max(W/video.videoWidth,H/video.videoHeight)
  const vw=video.videoWidth*scale,vh=video.videoHeight*scale
  const factor=canvas.value.width/W
  ctx.setTransform(-factor,0,0,factor,canvas.value.width,0)
  ctx.drawImage(video,(W-vw)/2,(H-vh)/2,vw,vh)
  ctx.setTransform(factor,0,0,factor,0,0)
  if(mode.value==='tracking'&&!final){
    if(now-lastResult>tracker.tolerance){tracker.clear();count.value=0;present.value=false}
    void inspect(performance.now())
  }
  const frame=mode.value==='manual'?dragFrame():tracker.frame
  if(frame)compose(ctx,frame,now)
  return !!frame
}
function draw(time:number){
  if(state.value!=='live')return
  if(time-lastDraw>=(mode.value==='tracking'&&tracker.tolerance>400?60:32)){
    lastDraw=time
    try{render(time)}catch{stop('미리보기를 만들 수 없어요. 공간 사진으로 돌아가세요.');return}
  }
  raf=requestAnimationFrame(draw)
}
function capture(){
  if(state.value!=='live'||!canvas.value)return
  const failure='사진을 만들지 못했어요. 다시 시작하거나 공간 사진을 선택하세요.'
  try{
    if(!video || video.readyState<2)return
    canvas.value.width=W
    canvas.value.height=H
    if(!render(performance.now(),true))return
    state.value='saving'
    closeCamera()
    const id=generation
    canvas.value.toBlob(blob=>{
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
      <div v-if="guide" class="hf-guide" aria-hidden="true">
        <svg viewBox="0 0 260 155" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
          <path id="hf-hand" d="M32 147 C29 129 8 114 8 94 V69 a7 7 0 0 1 14 0 V86 V54 a7 7 0 0 1 14 0 V79 V47 a7 7 0 0 1 14 0 V78 V15 a8 8 0 0 1 16 0 V93 q1 13 13 10 l28 -8 q13 -2 14 10 q0 6 -9 10 l-22 9 q-15 5 -21 23"/>
          <use href="#hf-hand" transform="translate(260 0) scale(-1 1)"/>
          <rect x="76" y="22" width="108" height="62" rx="8" stroke="var(--apricot)" stroke-dasharray="8 8"/>
        </svg>
      </div>
      <b v-if="count" class="hf-clock" aria-hidden="true">{{count}}</b>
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
          <button type="button" class="hf-main" @click="capture"><Camera :size="18"/>사진 찍기</button>
        </template>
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
.hf-guide {position:absolute;inset:0;display:grid;place-items:center;background:#18182138;pointer-events:none}
.hf-guide svg {width:52%;color:#fff9f2;filter:drop-shadow(0 2px 4px #17141daa)}
.hf-clock {position:absolute;inset:5% 5% auto auto;background:#232329df;border:2px solid var(--apricot);
  color:var(--cloud,#f3f0ea);width:48px;height:48px;border-radius:100%;display:grid;place-items:center;font-size:26px}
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
.hf button:focus-visible,.hf button:hover {outline:2px solid var(--focus);outline-offset:2px}
@media(max-width:520px){
  .hf {gap:10px}
  .hf button,.hf button.hf-main {font-size:13px;min-height:42px;padding-inline:10px}
  .hf-top {font-size:13px}
  .hf-sliders label {font-size:13px}
  .hf-sliders input[type=range]{width:90px}
}
</style>
