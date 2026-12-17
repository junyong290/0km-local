<script setup lang="ts">
import { invalidate, onOtherTab } from './diary'
import { defineAsyncComponent, computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, Camera, Download, Plane, BookOpen, Clock3 } from 'lucide-vue-next'
import { api } from './api'
import type { Member } from './types'
import { type Page, duration, place, createNote } from './passport'
import StoryEditor from './StoryEditor.vue'
const sharing=ref<{jpeg:string;id:string;title:string;hand?:string}>()
async function share(){
  const entry=page.value
  if(!entry||!art.value||generating.value)return
  generating.value=true;failure.value=false
  try{
    const {printPage}=await import('./passportPrint')
    let image=art.value,hand:string|undefined
    // A hand-frame photo may include real faces. Reconstruct a non-camera keepsake locally.
    if(entry.photoKind==='HAND'){
      hand=(await printPage(entry,image,'')).toDataURL('image/jpeg',.93)
      const {spaceShot,source}=await import('./keepsake')
      image=await source((await spaceShot(entry,new AbortController().signal)).blob)
    }
    const card=await printPage(entry,image,'')
    if(page.value===entry)sharing.value={hand,id:entry.id,title:place(entry)+'에서의 한 컷',jpeg:card.toDataURL('image/jpeg',.93)}
  }catch{failure.value=true}finally{generating.value=false}
}
import PassportPhoto from './PassportPhoto.vue'

const props = defineProps<{owner:Member, target:string, finished:string, shoot:boolean}>()
const page = ref<Page>(), desk = ref<HTMLElement>(), heading = ref<HTMLElement>()
const loading = ref(false), problem = ref(false), opened = ref(false), direct = ref(false)
const include = ref(false), generating = ref(false), failure = ref(false)
const Studio=defineAsyncComponent(()=>import('./KeepsakeStudio.vue'))
const emit=defineEmits<{dismiss:[]}>()
const shooting=shallowRef<Page>()
const draft=shallowRef<Blob>(), art=ref('')
const changed=ref(false)
function dismiss(){
  shooting.value=undefined
  emit('dismiss')
  if(changed.value){
    changed.value=false
    void load(page.value?.id)
  }
}
let arrival=''
async function developed(photo:string,blob?:Blob){
  art.value=photo
  draft.value=blob
  const current=page.value
  if(!current || arrival!==current.id+'/'+current.photoRevision)return
  arrival=''
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
  await nextTick()
  if(current!==page.value || !opened.value)return
  desk.value?.querySelector('.traveller')?.animate?.([
    {opacity:0,transform:'translateY(-12px) rotate(-3deg) scale(.95)'},
    {opacity:1,transform:'none'}
  ],{duration:330,easing:'cubic-bezier(.2,.74,.28,1)'})
  desk.value?.querySelector('.pass-stamp')?.animate?.([
    {opacity:0,transform:'rotate(-18deg) scale(1.44)'},
    {opacity:1,transform:'rotate(-11deg) scale(.94)',offset:.68},
    {opacity:1,transform:'rotate(-11deg) scale(1)'}
  ],{duration:280,delay:215,fill:'backwards',easing:'ease-out'})
}
function saved(info:Pick<Page,'photoRevision'|'photoKind'>){
  if(page.value && shooting.value?.id===page.value.id && info.photoRevision!==page.value.photoRevision){
    art.value=''
    draft.value=undefined
    arrival=page.value.id+'/'+info.photoRevision
    page.value={...page.value,...info}
  }
  invalidate()
  dismiss()
}
const notes = new Map<string,ReturnType<typeof createNote>>()
const writer = shallowRef<ReturnType<typeof createNote>>()
const hasMemo = computed(()=>!!writer.value?.state.text.trim())
watch(hasMemo,yes=>{if(!yes)include.value=false})
let request = 0, retryId = ''
async function load(id = '', jump = false) {
  const ticket = ++request
  void writer.value?.flush()
  // Keep edits that may finish after the next read starts. Never replace them with a stale response.
  for (const [key, note] of notes) {
    if (key !== page.value?.id && note.clean()) notes.delete(key)
  }
  loading.value = true
  problem.value = false
  retryId = id
  try {
    const record = await api<Page>('/me/passport'+(id?'?id='+encodeURIComponent(id):''))
    if (ticket !== request) return
    if (record.id !== page.value?.id || record.photoRevision!==page.value?.photoRevision) {
      art.value=''
      draft.value=undefined
      include.value=false
      failure.value=false
    }
    page.value = record.total ? record : undefined
    if (page.value) {
      if(!notes.has(record.id)) notes.set(record.id,createNote(record.id,record.memo || ''))
      writer.value=notes.get(record.id)
      if (id) {
        if(props.shoot && id===props.target)shooting.value=record
        direct.value = true
        opened.value = true
      }
    } else {
      writer.value=undefined
      opened.value=false
    }
  } catch { if(ticket === request)problem.value = true }
  finally {
    if(ticket===request) {
      loading.value=false
      await nextTick()
      if(jump) desk.value?.scrollIntoView({block:'center'})
    }
  }
}
onOtherTab(()=>{if(shooting.value)changed.value=true;else if(!loading.value)void load(opened.value?page.value?.id:'')})
watch(()=>[props.target,props.shoot] as const,([id,shoot],old)=>{if(id!==old?.[0]||shoot){shooting.value=undefined;void load(id,!!id)}},{immediate:true})
watch(()=>props.finished,id=>{if(id)void load(opened.value?id:'')})
onBeforeUnmount(()=>{request++;void writer.value?.flush()})
function open() {
  if (opened.value) return
  opened.value=true
  nextTick(()=>{
    heading.value?.focus({preventScroll:true})
    if (desk.value && desk.value.getBoundingClientRect().bottom > innerHeight) {
      desk.value.scrollIntoView({block:'center'})
    }
  })
}
async function save() {
  if(generating.value || !page.value || !art.value || loading.value || writer.value?.state.composing)return
  const entry=page.value, photo=art.value, memo=include.value?writer.value?.state.text || '':''
  failure.value=false
  generating.value=true
  try {
    const {downloadPage}=await import('./passportPrint')
    await downloadPage(entry,photo,memo)
  } catch { failure.value=true }
  finally { generating.value=false }
}
</script>
<template>
  <section ref="desk" class="pass-desk" aria-label="나의 여권">
    <div v-if="!page || !writer" class="pass-empty">
      <BookOpen :size="36" :stroke-width="1.35"/>
      <p v-if="loading" role="status">여권을 준비하고 있어요.</p>
      <template v-else-if="!problem">
        <p>공부를 마치면 첫 번째 여행 기록이 남아요.</p>
        <RouterLink class="btn dark" to="/explore">공간 탐색</RouterLink>
      </template>
    </div>
    <template v-else>
      <div class="pass-stage">
        <div class="pass-book" :class="{'is-open':opened}">
          <article class="pass-page" :inert="!opened">
            <header class="pass-mast">
              <span class="pass-mark">0km</span>
              <button type="button" class="shot-action" :disabled="generating||loading" @click="shooting=page">
                <Camera :size="16"/> {{page.photoRevision?'사진 교체':'한 컷 남기기'}}
              </button>
              <time :datetime="page.date">{{ page.date.replaceAll('-', ' . ') }}</time>
            </header>
            <div :key="page.id" class="pass-entry">
              <div class="pass-shot">
                <PassportPhoto v-if="opened && (page.photoRevision || !shooting || art)" :key="page.photoRevision" :page="page"
                  @ready="developed"/>
              </div>
              <div class="pass-location" aria-live="polite">
                <div class="pass-stamp" aria-hidden="true" :class="{long:place(page).length>8}">
                  <span>✦ 0km ✦</span>
                  <strong>{{place(page)}}</strong>
                  <span>STUDY</span>
                </div>
                <h2 ref="heading" tabindex="-1">{{place(page)}}</h2>
                <span v-if="page.airport"><Plane :size="14"/> {{page.origin}} → {{page.airport}}</span>
              </div>
              <div class="pass-duration"><span><Clock3 :size="16"/> 집중 시간</span>
                <strong>{{duration(page)}}</strong>
              </div>
              <div class="pass-tasks" v-if="opened && page.completed?.length">
                <strong>완료한 일</strong>
                <div v-for="t in page.completed" :key="t.id">✓ {{t.title}}</div>
              </div>
            </div>
            <div class="pass-note">
              <label for="pass-memo">오늘의 한 줄 · 선택</label>
              <span role="status">{{writer.state.status}}</span>
              <button v-if="writer.state.status==='저장 실패'" type="button" @click="writer.flush">재시도</button>
              <input id="pass-memo" :key="page.id" type="text" :value="writer.state.text"
                placeholder="오늘 공부하며 기억하고 싶은 말을 남겨보세요."
                aria-description="한 줄, 최대 100자. 입력을 멈추면 자동으로 저장됩니다."
                @input="writer.input" @blur="writer.flush" @keydown.enter="!writer.state.composing && writer.flush()"
                @compositionstart="writer.compose" @compositionend="writer.commit"/>
            </div>
          </article>
          <button v-if="!direct" type="button" class="pass-cover" :inert="opened"
            aria-label="나의 여권 열기" @click="open">
            <span class="pass-mark">0km</span>
            <span class="pass-title">STUDY PASSPORT</span>
            <svg viewBox="0 0 224 205" class="pass-emblem" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <g transform="rotate(-18 112 103)">
                <circle cx="112" cy="103" r="73"/>
                <circle cx="112" cy="103" r="80" stroke-dasharray="1 5"/>
                <ellipse cx="112" cy="103" rx="48" ry="73"/>
                <ellipse cx="112" cy="103" rx="17" ry="73"/>
                <path d="M39 103H185M47 70Q112 97 177 70M64 48Q112 65 160 48M47 136Q112 109 177 136M64 158Q112 141 160 158"/>
                <path d="M41 92C-61 159 175 146 208 92Q215 76 180 78" stroke-width="2.4"/>
              </g>
              <path d="M25 51v18M16 60h18M187 145v16M179 153h16M60 164v10M55 169h10"/>
              <circle cx="169" cy="57" r="27" class="pass-disc" stroke-width="2"/>
              <g transform="translate(155,43) scale(1.18)">
                <path fill="currentColor" stroke="none" d="M2 10l2-2 7 1 6-6c4-4 8-1 4 4l-6 6 1 7-2 2-4-7-4 3v3l-2 1-1-4-3-2 2-1 3 1 3-4Z"/>
              </g>
            </svg>
            <span class="pass-owner">{{owner.nickname}}</span>
          </button>
        </div>
      </div>
      <div v-if="opened" class="pass-controls">
        <nav aria-label="여권 페이지">
          <button type="button" :disabled="!page.newer || loading || generating" @click="load(page.newer)">
            <ChevronLeft :size="16"/>이전</button>
          <span aria-live="polite">{{page.positionNo}} / {{page.total}}</span>
          <button type="button" :disabled="!page.older || loading || generating" @click="load(page.older)">
            다음<ChevronRight :size="16"/></button>
        </nav>
        <StoryEditor v-if="sharing" :page="sharing" @close="sharing=undefined"/>
        <div class="pass-export">
          <button class="btn outline" :disabled="generating||loading||!art" @click="share">커뮤니티에 공유</button>
          <label v-if="hasMemo"><input v-model="include" type="checkbox" :disabled="generating"/> 한 줄 메모 포함</label>
          <button class="btn" :disabled="generating || loading || !art || writer.state.composing" @click="save">
            <Download :size="17"/> {{generating?'이미지 만드는 중…':!art?'사진 준비 중…':failure?'다시 저장':'이미지로 저장'}}
          </button>
        </div>
        <p v-if="failure" role="alert">이미지를 만들지 못했어요. 다시 저장해 주세요.</p>
      </div>
      <div v-else class="pass-hint"><BookOpen :size="17"/> 표지를 눌러 여권 열기</div>
    </template>
    <Studio v-if="shooting" :page="shooting" :draft="draft" @close="dismiss" @saved="saved"
      @refresh="changed=true;dismiss()"/>
    <p v-if="problem" role="alert">기록을 불러오지 못했어요. <button class="btn outline" @click="load(retryId)">다시 시도</button></p>
  </section>
</template>
<style scoped src="./passport.css"></style>
