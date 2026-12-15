<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, Camera, Move, Scan, RotateCcw } from 'lucide-vue-next'
import { W, H, FrameTracker, type Frame, type Point } from './handFrame'

import { cameraFrame, compositor, previewHeight, previewWidth, surface, type Portrait, type Snapshot } from './portraitScene'
import { startPortrait, type Pose } from './portraitTrack'
import { useInteractionAudio } from './interactionAudio'

const effects=useInteractionAudio()
const props=defineProps<Portrait & {retake:boolean}>()
const scene=compositor(props)
const diagnostics=import.meta.env.DEV && new URLSearchParams(location.search).get('shotDebug')==='1'
const view=ref(5), perf=ref('')
let markers:typeof import('./portraitDiagnostics').markers|undefined
if(import.meta.env.DEV && diagnostics)void import('./portraitDiagnostics').then(m=>{markers=m.markers})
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
  if(state.value==='saving')return '오늘의 여행을 기록하고 있어요'
  if(state.value==='opening')return '카메라 연결을 기다리고 있어요.'
  if(mode.value==='loading')return '손 인식을 준비하고 있어요.'
  if(mode.value==='manual')return '프레임을 끌거나 방향키로 옮겨 보세요.'
  if(ready.value)return '엄지와 검지를 맞대면 찰칵!'
  if(!present.value)return instructions
  return framed.value?'손가락을 벌리고 잠깐 멈춰 주세요.':'얼굴은 카메라를 향하고 손 안에 아바타가 보이게 해 주세요.'
})
let generation=0, raf=0, videoCallback=0, deadline=0, lastDraw=0
let active:MediaStream|undefined, video:HTMLVideoElement|undefined
let worker:Worker|undefined, analysing=false, lastRequest=0, lastResult=0, lastFrame=-1
let portrait:ReturnType<typeof startPortrait>|undefined, pose:Pose|undefined
let sample:HTMLCanvasElement|undefined, dragging:number|undefined
let cpuFallback=false
let faceFailed=false, hadFace=false, slowFrames=0

// One pending camera sample and one confirmed sample. A Worker result
// validates only the matching image, never the next video frame.
const maxAge=250
let raw=surface(), spare=surface(), expires=0
let pending:{time:number;pose?:Pose}|undefined
let candidate:Snapshot|undefined
let observations:Point[][]=[]
let draws=0, since=0, handMs=0
function wipe(c:HTMLCanvasElement){c.getContext('2d')!.clearRect(0,0,c.width,c.height)}
function discard(){
  clearTimeout(expires)
  if(candidate)wipe(candidate.camera)
  candidate=undefined
  ready.value=false
}
function promote(time:number,frame:Frame,hands:Point[][],actor?:Pose){
  if(performance.now()-time>maxAge || !scene.visible(frame,actor))return
  discard()
  // Filtered landmarks and poses are replaced, never changed in place.
  candidate={time,frame,hands,pose:actor,camera:raw}
  raw=spare
  spare=candidate.camera
  ready.value=true
  issue.value=''
  expires=window.setTimeout(discard,Math.max(0,time+maxAge-performance.now()))
}
function stopTracker(){
  clearTimeout(deadline)
  worker?.terminate()
  worker=undefined
  analysing=false
  slowFrames=handMs=0
  if(sample)sample.width=0
  sample=undefined
  tracker.clear()
  observations=[]
  discard()
  wipe(raw)
  pending=undefined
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
  pose=undefined
  scene.reset()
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
  raw.width=spare.width=0
})

async function start(){
  if(state.value!=='idle')return
  if(!isSecureContext || !navigator.mediaDevices?.getUserMedia){
    issue.value='카메라를 사용할 수 없는 환경이에요. HTTPS 또는 로컬 주소에서 열어 주세요.'
    return
  }
  const id=++generation
  issue.value=hint.value=''
  if(canvas.value){canvas.value.width=previewWidth;canvas.value.height=previewHeight}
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
    since=performance.now()
    draws=0
    automatic()
    schedule()
  }catch(e){
    if(id!==generation)return
    stop(e instanceof DOMException && e.name==='NotAllowedError'
      ?'카메라 권한을 확인하거나 공간 사진을 선택하세요.'
      :'카메라를 열 수 없어요. 연결 상태를 확인하거나 공간 사진을 선택하세요.')
  }
}

function beginPortrait(){
  if(portrait)return
  portrait=startPortrait(next=>{
    pose=next
    if(next)hadFace=true
    if(next && pending && pending.time===next.time)pending.pose=next
  },()=>{
    faceFailed=true
    pose=undefined
    scene.reset()
    hadFace=false
    hint.value='얼굴 추적을 사용할 수 없어 기본 포즈로 보여드려요.'
  })
}
function manual(failed=false){
  beginPortrait()
  stopTracker()
  issue.value=''
  hint.value=failed?'손 인식을 준비하지 못해 수동으로 전환했어요.':''
  mode.value='manual'
}
function automatic(cpu=false){
  stopTracker()
  cpuFallback=cpu
  issue.value=hint.value=''
  mode.value='loading'
  try{
    if(!window.createImageBitmap || !window.OffscreenCanvas)return manual(true)
    const runner=new Worker(new URL('./handFrame.worker.ts',import.meta.url),{type:'module',name:cpu?'hands-cpu':'hands'})
    worker=runner
    const failed=()=>{
      if(worker!==runner)return
      if(cpu)manual(true)
      else automatic(true)
    }
    deadline=window.setTimeout(failed,20000)
    runner.onerror=runner.onmessageerror=failed
    runner.onmessage=({data}:{data:{ready?:boolean;failed?:boolean;landmarks:Point[][];time:number}})=>{
      if(worker!==runner)return
      clearTimeout(deadline)
      if(data.failed)return failed()
      lastResult=performance.now()
      if(data.ready){
        sample=surface(480,320)
        mode.value='tracking'
        return
      }
      analysing=false
      // Initialise the other models after the first hand inference. Warming
      // three graphs at once can stall all of them on software renderers.
      beginPortrait()
      if(import.meta.env.DEV && diagnostics)observations=data.landmarks
      const latency=handMs=lastResult-data.time
      tracker.adjustLatency(latency)
      slowFrames=latency>95?slowFrames+1:Math.max(0,slowFrames-2)
      if(slowFrames>=5 && !hint.value)hint.value='손 인식이 느려요. 수동 프레임으로도 찍을 수 있어요.'
      if(!slowFrames && !faceFailed)hint.value=''
      const take=tracker.update(latency<=tracker.tolerance?data.landmarks:[],data.time)
      if(take){pending=undefined;wipe(raw);capture();return}
      present.value=!!tracker.frame
      if(!tracker.ready)discard()
      if(tracker.valid && tracker.ready && tracker.frame && pending?.time===data.time){
        promote(data.time,tracker.frame,tracker.landmarks,pending.pose)
      }
      pending=undefined
      wipe(raw)
    }
  }catch{manual(true)}
}

async function inspect(runner:Worker,input:HTMLCanvasElement,time:number){
  analysing=true
  lastRequest=time
  deadline=window.setTimeout(()=>{
    if(worker!==runner)return
    if(cpuFallback)manual(true)
    else automatic(true)
  },cpuFallback && !handMs?12000:4500)
  try{
    const ctx=input.getContext('2d')!
    ctx.drawImage(raw,0,0,input.width,input.height)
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

function render(now:number){
  const display=canvas.value
  if(!video || video.readyState<2 || !video.videoWidth || !display)return
  if(mode.value==='tracking' && now-lastResult>tracker.tolerance){
    tracker.clear()
    present.value=false
    discard()
  }
  const ctx=display.getContext('2d')!
  const manualMode=mode.value==='manual'
  const check=mode.value==='tracking' && !analysing && now-lastRequest>=22
  if(check || manualMode){
    cameraFrame(video,raw)
    ctx.drawImage(raw,0,0,display.width,display.height)
  }else cameraFrame(video,display)
  portrait?.sample(display,now)
  const frame=manualMode?dragFrame():tracker.frame
  const hands=manualMode?[]:tracker.landmarks
  const useActor=!!pose || (!hadFace && (faceFailed || manualMode))
  const stage=diagnostics?view.value:5
  if(check && worker && sample){
    pending=useActor?{time:now,pose}:undefined
    void inspect(worker,sample,now)
  }
  framed.value=false
  if(stage===4 && !frame){ctx.fillStyle='#232329';ctx.fillRect(0,0,display.width,display.height)}
  if((frame && (useActor || stage===4)) || stage===3){
    const placement=frame??{x:W/2,y:H/2,w:W,h:H,angle:0}
    const valid=scene.paint(display,{time:now,frame:placement,hands,pose},undefined,stage)
    framed.value=!!frame && useActor && valid
  }
  if(manualMode){
    if(framed.value && frame)promote(now,frame,[],pose)
    else discard()
  }
  if(import.meta.env.DEV && diagnostics){
    markers?.(ctx,stage,observations,pose)
    draws++
    if(now-since>=800){
      const faceMs=pose?.time?Math.round(now-pose.time)+'ms':'–'
      perf.value=Math.round(1000*draws/(now-since))+' fps · 손 응답 '+Math.round(handMs)+'ms · 얼굴 경과 '+faceMs
      draws=0
      since=now
    }
  }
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
  if(frameTime!==lastFrame && now-lastDraw>=16){
    lastFrame=frameTime
    lastDraw=now
    try{render(now)}catch{stop('미리보기를 만들 수 없어요. 공간 사진으로 돌아가세요.');return}
  }
  schedule()
}
function capture(){
  const display=canvas.value,shot=candidate
  if(state.value!=='live'||!display)return
  if(!shot || performance.now()-shot.time>maxAge){
    discard()
    pending=undefined
    issue.value=retry
    return
  }
  state.value='saving'
  // Detach the winning sample before stopping the stream. Never use the
  // closing coordinates, the diagnostic overlay or a later pose.
  candidate=undefined
  const failure='사진을 만들지 못했어요. 다시 시작하거나 공간 사진을 선택하세요.'
  closeCamera()
  const id=generation
  void effects.play('shutter',()=>id===generation)
  // Let Vue paint the shutter before the one full-quality WebGL pass.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(id!==generation)return
    try{
      display.width=W
      display.height=H
      if(!scene.paint(display,shot,shot.camera))throw Error('Empty portrait')
      display.toBlob(blob=>{
        if(id!==generation)return
        if(!blob?.size || blob.type!=='image/jpeg'){stop(failure);return}
        emit('capture',blob)
      },'image/jpeg',.96)
    }catch{
      display.width=previewWidth
      display.height=previewHeight
      stop(failure)
    }finally{
      wipe(shot.camera)
      scene.reset()
    }
  }))
}
</script>
<template>
  <section class="hf" aria-label="손가락 프레임">
    <div class="hf-top">
      <button type="button" @click="back"><ArrowLeft :size="16"/>공간 사진으로</button>
      <span>손가락 프레임</span>
    </div>
    <div class="hf-stage">
      <canvas ref="canvas" :width="previewWidth" :height="previewHeight"
        :class="{adjust:mode==='manual'}" :tabindex="mode==='manual'?0:-1"
        aria-label="촬영되는 전체 화면" @pointerdown="drag" @pointermove="drag"
        @lostpointercapture="dragging=undefined" @keydown="move"/>
      <div v-if="state==='idle'" class="hf-intro" aria-hidden="true">
        <img :src="background.src" alt=""/><img :src="avatar.src" alt=""/>
      </div>
      <div v-if="state==='saving'" class="hf-flash" aria-hidden="true"/>
    </div>
    <div v-if="diagnostics && state==='live'" class="hf-debug">
      <label>진단
        <select v-model.number="view">
          <option v-for="(label,i) in ['카메라','양손 관절','얼굴 · 어깨','아바타','가림 마스크','최종 합성']"
            :key="label" :value="i">{{label}}</option>
        </select>
      </label> {{perf}}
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
          <button type="button" @click="automatic()"><Scan :size="16"/>자동 인식</button>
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
