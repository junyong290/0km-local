<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { X, Image as Landscape, Scan, Check, RotateCcw } from 'lucide-vue-next'
import { api, ApiError } from './api'
import { place, type Page } from './passport'
import { backdrop, spaceShot, decode, source } from './keepsake'
import type { Pose } from './portraitTrack'
import type { Outfit } from './wardrobe'

const props=defineProps<{page:Page;draft?:Blob}>()
type Result=Pick<Page,'photoRevision'|'photoKind'>
const emit=defineEmits<{close:[];refresh:[];saved:[info:Result]}>()
const modal=ref<HTMLDialogElement>(),mode=ref<'SPACE'|'HAND'>('SPACE')
const preview=ref(''),alert=ref(''),caption=ref(''),saving=ref(false),conflict=ref(false)
const camera=shallowRef<typeof import('./HandFrame.vue')['default']>()
const portrait=shallowRef<{background:HTMLImageElement;avatar:HTMLImageElement;retake:boolean
  animate:(time:number,pose:Pose|undefined,photo?:boolean)=>HTMLCanvasElement|undefined
  metrics:()=>{eyeCenter:{x:number;y:number};faceWidth:number}}>()
let controller=new AbortController(), candidate:Blob|undefined
let space=props.draft
function release(){
  controller.abort()
  portrait.value=undefined
  camera.value=undefined
}
function close(){
  if(!saving.value)emit('close')
}
onMounted(()=>{
  modal.value?.showModal()
  void select('SPACE')
})
onBeforeUnmount(()=>{
  release()
  modal.value?.close()
})
async function select(next:'SPACE'|'HAND',retake=false){
  if(saving.value)return
  release()
  controller=new AbortController()
  const {signal}=controller
  candidate=undefined
  preview.value=alert.value=caption.value=''
  mode.value=next
  try{
    if(next==='SPACE'){
      const shot=space ? {blob:space,included:true} : await spaceShot(props.page,signal)
      const url=await source(shot.blob)
      signal.throwIfAborted()
      if(shot.included)space=shot.blob
      else caption.value=props.page.outfit?'아바타를 불러오지 못해 배경만 담았어요.':'당시 아바타 정보가 없어 배경만 담았어요.'
      candidate=shot.blob
      preview.value=url
    }else{
      const [wardrobe,scene,renderer,hand]=await Promise.all([
        api<{outfit:Outfit}>('/me/wardrobe'),backdrop(props.page),
        import('./keepsakeAvatar'),import('./HandFrame.vue')
      ])
      signal.throwIfAborted()
      const model=await renderer.figure(wardrobe.outfit,true,0,signal)
      const [background,avatar]=await Promise.all([
        decode(scene.canvas.toDataURL('image/jpeg',.94)),decode(model.canvas.toDataURL())
      ])
      signal.throwIfAborted()
      portrait.value={background,avatar,retake,animate:model.draw,
        metrics:()=>({eyeCenter:model.eyeCenter,faceWidth:model.faceWidth})}
      camera.value=hand.default
    }
  }catch{
    if(!signal.aborted){
      release()
      alert.value=next==='SPACE'?'사진을 만들지 못했어요. 다시 시도해 주세요.':'아바타를 준비하지 못했어요. 다시 시도하거나 공간 사진을 선택하세요.'
    }
  }
}
async function captured(blob:Blob){
  const attempt=controller
  try{
    const url=await source(blob)
    await decode(url)
    if(attempt!==controller || attempt.signal.aborted)return
    release()
    candidate=blob
    preview.value=url
    caption.value='프레임 밖의 내 모습과 주변도 함께 저장돼요.'
  }catch{
    if(attempt===controller && !attempt.signal.aborted){
      release()
      alert.value='사진을 읽지 못했어요. 다시 촬영해 주세요.'
    }
  }
}
async function save(){
  if(saving.value||!candidate||conflict.value)return
  const {id,photoRevision}=props.page
  saving.value=true
  alert.value=''
  try{
    const info=await api<Result>('/me/passport/'+encodeURIComponent(id)+'/photo?revision='+photoRevision+'&kind='+mode.value,
      'PUT',candidate,undefined,30000)
    emit('saved',info)
  }catch(e){
    conflict.value=e instanceof ApiError && e.status===409
    alert.value=conflict.value?'다른 화면에서 사진을 바꿨어요. 여권을 다시 확인해 주세요.':'저장을 확인할 수 없어요. 사진을 다시 저장해 주세요.'
  }finally{saving.value=false}
}
</script>
<template>
  <dialog ref="modal" class="postcard" aria-labelledby="post-title" @cancel.prevent="close">
    <header>
      <div><h2 id="post-title">오늘의 한 컷</h2><p>{{place(page)}} · {{page.date}}</p></div>
      <button type="button" aria-label="촬영 화면 닫기" :disabled="saving" @click="close"><X :size="19"/></button>
    </header>
    <div v-if="!portrait" class="post-options">
      <button type="button" :disabled="saving" :aria-pressed="mode==='SPACE'" @click="mode!=='SPACE' && select('SPACE')">
        <Landscape :size="17"/>공간 사진
      </button>
      <button type="button" :disabled="saving" :aria-pressed="mode==='HAND'" @click="mode!=='HAND' && select('HAND')">
        <Scan :size="17"/>손가락 프레임
      </button>
    </div>
    <component v-if="portrait && camera" :is="camera" v-bind="portrait" @capture="captured" @back="select('SPACE')"/>
    <template v-else>
      <img v-if="preview" class="post-preview" :src="preview" alt="여권에 넣을 사진 전체 미리보기"/>
      <div v-else-if="!alert" class="post-preview" role="status">사진을 준비하고 있어요.</div>
      <p v-if="preview">{{caption || '카메라 없이 공부한 공간과 그날의 아바타를 담았어요.'}}</p>
      <p v-if="alert" role="alert">{{alert}}</p>
      <footer>
        <button v-if="conflict" type="button" @click="emit('refresh')">여권 다시 열기</button>
        <template v-else>
          <button v-if="mode==='HAND' && preview" type="button" :disabled="saving" @click="select('HAND',true)">
            <RotateCcw :size="16"/>다시 찍기
          </button>
          <button v-if="(!preview && alert) || (preview && mode==='SPACE' && !space && page.outfit)"
            type="button" :disabled="saving" @click="select(mode)">다시 시도</button>
          <button v-if="preview" type="button" class="post-accept" :disabled="saving" @click="save">
            <Check :size="17"/>{{saving?'저장 중…':alert?'다시 저장':mode==='HAND'?'여권에 저장':'이 사진 사용'}}
          </button>
        </template>
      </footer>
    </template>
  </dialog>
</template>
<style scoped>
.postcard {
  box-sizing:border-box;width:min(680px,calc(100vw - 20px));max-width:none;max-height:94dvh;margin:auto;
  border:var(--paper-edge);box-shadow:var(--paper-depth);border-radius:26px;padding:clamp(14px,3vw,26px);
  background:color-mix(in srgb,var(--panel) 80%,var(--paper));color:var(--ink);backdrop-filter:blur(24px);
  overflow:auto;overscroll-behavior:contain;text-align:left
}
.postcard::backdrop {background:#13111bdd;backdrop-filter:blur(5px)}
.postcard header,.post-options,.postcard footer {display:flex;align-items:center;justify-content:space-between;gap:9px}
.postcard header {margin-bottom:16px}
.postcard h2 {margin:0;font-size:23px;letter-spacing:-.045em;color:inherit}
.postcard p {margin:7px 0 0;font-size:14px;color:inherit;line-height:1.5;word-break:keep-all}
.postcard>p {text-align:center;margin-top:14px}
.post-options {margin-bottom:14px}
.post-options button {flex:1;min-width:0}
.postcard button {
  display:inline-flex;justify-content:center;align-items:center;gap:6px;border:1px solid var(--border);
  min-height:44px;padding-inline:12px;border-radius:24px;font:inherit;font-size:14px;font-weight:650;
  color:var(--ink);background:var(--panel);cursor:pointer
}
.postcard button[aria-pressed=true],.postcard button.post-accept {
  color:var(--graphite);background:var(--apricot);border-color:transparent
}
.postcard button:not(:disabled):hover {box-shadow:0 0 0 2px var(--copper)}
.postcard button:disabled {cursor:wait;opacity:.62}
.post-preview {display:grid;place-items:center;aspect-ratio:3/2;width:min(100%,76dvh);margin:auto;
  border-radius:16px;background:#403840;color:#fff8ef}
.postcard footer {justify-content:center;flex-wrap:wrap;margin-top:15px}
.postcard button.post-accept {padding-inline:24px}
@media(max-width:420px){.post-options button {font-size:13px;padding-inline:5px}}
</style>
