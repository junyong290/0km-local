<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowRight, ArrowUpRight, ChevronRight, Compass, MapPin, Orbit,
  Plane, UsersRound,
} from 'lucide-vue-next'
import { quiet } from './motion'
import { concepts } from './catalog'
import { useStudio } from './store'
import './landing.css'

const store = useStudio()
const localPreview = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname)
const life = new AbortController()
const hero = ref<HTMLElement>(), story = ref<HTMLElement>()
const ready = ref(false)
const reveal = ref(!quiet.value)
try { reveal.value &&= !sessionStorage.getItem('atlas.intro') } catch {}
function prepared(){
  if(ready.value || life.signal.aborted)return
  ready.value=true
  try { sessionStorage.setItem('atlas.intro','seen') } catch {}
}
async function poster(e:Event){
  const img=e.target as HTMLImageElement
  try { await img.decode() } catch { return }
  prepared()
}
function playing(i:number){
  const v=film(i)
  const show=()=>{
    if(!v || v.paused || current!==i || quiet.value || life.signal.aborted)return
    clips.value[i].playing=true
    if(!i)prepared()
  }
  if(v?.requestVideoFrameCallback)v.requestVideoFrameCallback(show)
  else show()
}
const clips = ref([
  {id:'intro-flight', source:localPreview ? '/media/intro-flight.mp4' : '', poster:localPreview ? '/media/intro-flight.jpg' : '/models/hangang-sunset.jpg', playing:false, failed:false},
  {id:'departure-web', source:localPreview ? '/media/departure-web.mp4' : '', poster:localPreview ? '/media/departure.jpg' : '/models/gwangalli-ocean.jpg', playing:false, failed:false},
])
const film = (i:number) => (i === 0 ? hero : story).value?.querySelector('video')
const list = computed(() => store.catalogStatus === 'ready'
  ? concepts.filter(s => store.spaces.some(row => row.slug === s.slug)) : concepts)
const resume = computed(() => {
  if (!store.me) return null
  if (store.journey) return {title:'여행 이어가기',to:'/flight'}
  const space = store.spaces.find(s => s.roomId === store.membership?.roomId)
  if (space) return { title:'공부 이어가기',to:'/rooms/'+space.slug }
  return store.focus ? { title:'집중 기록 이어가기',to:'/journal' } : null
})

// The introduction owns its own video elements, never a travel player or clock.
let current = -1
function switchTo(index:number, force=false) {
  if (index === current && !force) return
  current = index
  for (let i=0;i<2;i++) if (i !== index) film(i)?.pause()
  if (index < 0 || document.hidden || quiet.value) return
  const video = film(index)
  if (!video || clips.value[index].failed) return
  void video.play().catch(() => { if (video.paused) clips.value[index].playing=false })
}
let frame = 0
function update() {
  frame = 0
  const h = hero.value?.getBoundingClientRect(), s = story.value?.getBoundingClientRect()
  if (!h || !s) return
  const visible = (r:DOMRect) => Math.max(0, Math.min(innerHeight,r.bottom)-Math.max(60,r.top))
  const a=visible(h), b=visible(s)
  switchTo(document.hidden || !(a+b) ? -1 : b>a ? 1 : 0)
  if (quiet.value || story.value?.classList.contains("entered") || b<=0) return
  story.value?.classList.add('entered')
}
function schedule() { if (!frame) frame=requestAnimationFrame(update) }
watch(quiet,()=>{
  reveal.value=false
  switchTo(-1)
  schedule()
})
function visibility() { if (document.hidden) switchTo(-1); else schedule() }
let observer:IntersectionObserver|undefined
onMounted(async () => {
  const signal = life.signal
  window.addEventListener('scroll',schedule,{passive:true,signal})
  window.addEventListener('resize',schedule,{passive:true,signal})
  document.addEventListener('visibilitychange',visibility,{signal})
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries=>{
      for (const e of entries) if(e.isIntersecting) {
        e.target.classList.add('atlas-enter')
        observer?.unobserve(e.target)
      }
    },{threshold:.08})
    document.querySelectorAll('.chapter-copy,.landing-space,.invite-art,.landing-end').forEach(e=>observer!.observe(e))
  }
  update()
  if (store.me) void store.restore().catch(()=>{})
  if (localPreview) return
  try {
    const manifest=await (await fetch('/media/manifest.json',{signal})).json()
    for (const clip of clips.value) {
      const row=manifest.assets?.find((r:{id:string})=>r.id===clip.id)
      if (row?.status==='READY' && row.usageRightsConfirmed && row.path) {
        clip.poster=row.posterPath||clip.poster
        clip.source=row.path
      }
    }
    await nextTick()
    if (!signal.aborted) switchTo(current,true)
  } catch { /* Public deployments keep studio stills until media is cleared. */ }
})
onBeforeUnmount(()=>{
  life.abort()
  observer?.disconnect()
  cancelAnimationFrame(frame)
  for (let i=0;i<2;i++) {
    const v=film(i)
    if (v) { v.pause(); v.removeAttribute('src'); v.load() }
  }
})
</script>
<template>
  <div class="atlas-landing">
    <section ref="hero" class="landing-hero" :class="{reveal,ready}" aria-labelledby="landing-title">
      <div class="landing-visual">
        <img :src="clips[0].poster" alt="" class="landing-poster" @load="poster" fetchpriority="high"/>
        <video v-if="clips[0].source" class="landing-film" :src="clips[0].source" :poster="clips[0].poster"
          muted aria-hidden="true" :class="{playing:clips[0].playing}" playsinline loop preload="metadata" aria-label="노을 속을 비행하는 0km 항공기"
          @playing="playing(0)" @pause="clips[0].playing=false"
          @error="clips[0].failed=true;clips[0].playing=false"/>
      </div>
      <div class="landing-intro">
        <div class="landing-copy">
          <span class="departure-label">0KM AIRWAYS <i/> STUDY FLIGHT</span>
          <h1 id="landing-title">몸은 여기,<br/><em>몰입은 저 멀리.</em></h1>
          <p>함께 떠나, 각자의 속도로 집중하는 공간. 0km.</p>
          <div class="landing-links">
            <RouterLink class="landing-primary" to="/flight"><Plane :size="16"/>여행 시작하기<ArrowUpRight :size="16"/></RouterLink>
            <RouterLink class="landing-secondary" to="/explore">공부 공간 둘러보기<ArrowRight :size="16"/></RouterLink>
            <RouterLink v-if="resume" class="landing-resume" :to="resume.to">{{resume.title}}<ChevronRight :size="15"/></RouterLink>
          </div>
        </div>

      </div>
    </section>

    <section class="flight-chapter" aria-labelledby="focus-heading">
      <div class="chapter-copy chapter-head">
        <div><span class="chapter-label"><Plane :size="16"/>01 &nbsp; STUDY FLIGHT</span>
          <h2 id="focus-heading">구름 위, 나만의 집중 시간</h2>
          <p>공부할 시간에 맞춰 목적지를 고르세요. 창가에 앉아 탑승권을 찢으면 비행이 시작됩니다.</p>
        </div>
        <RouterLink class="chapter-action" to="/flight">목적지 선택 <ArrowUpRight :size="18"/></RouterLink>
      </div>
      <div ref="story" class="flight-frame">
        <img :src="clips[1].poster" loading="lazy" alt=""/>
        <video v-if="clips[1].source" :src="clips[1].source" :poster="clips[1].poster" muted playsinline loop
          preload="none" aria-label="활주로에서 출발하는 항공기"
          aria-hidden="true" :class="{playing:clips[1].playing}" @playing="playing(1)" @pause="clips[1].playing=false"
          @error="clips[1].failed=true;clips[1].playing=false"/>

      </div>
    </section>

    <section class="together" aria-labelledby="together-heading">
      <div class="chapter-copy">
        <span class="chapter-label"><UsersRound :size="18"/>02 &nbsp; FLY TOGETHER</span>
        <h2 id="together-heading">같은 비행기에서,<br/>각자의 속도로.</h2>
        <p>출발할 시간을 정하고 친구에게 초대장을 보내세요. 같은 객실에서 함께 출발해도 집중과 휴식은 각자 조절할 수 있어요.</p>
        <RouterLink class="chapter-action" to="/study-flights">친구와 비행하기 <ArrowRight :size="17"/></RouterLink>
      </div>
      <div class="invite-art" aria-hidden="true">
        <img v-if="localPreview" src="/media/cruise.jpg" alt="" loading="lazy"/>
        <div class="sample-pass">
          <div class="pass-strip"><span><Orbit :size="16"/> 0km AIRWAYS</span> INVITATION</div>
          <div class="sample-route"><strong>GMP<small>서울 김포</small></strong><i/><Plane :size="23"/><i/><strong>CJU<small>제주</small></strong></div>
          <div class="sample-foot">함께 떠나는 공부 <b/></div>
        </div>
      </div>
    </section>

    <section class="landing-collection" aria-labelledby="collection-heading">
      <div class="chapter-copy chapter-head">
        <div><span class="chapter-label"><Compass :size="16"/>03 &nbsp; SPACE ATLAS</span>
          <h2 id="collection-heading">오늘, 어디에서 공부할까요?</h2>
          <p>한강의 노을부터 파리의 창가까지. 익숙한 도시에서 나만의 자리를 찾아보세요.</p>
        </div>
        <RouterLink class="chapter-action" to="/explore">공간 전체 보기 <ArrowUpRight :size="16"/></RouterLink>
      </div>
      <div class="landing-spaces">
        <RouterLink v-for="s in list" :key="s.slug" class="landing-space" :to="'/spaces/'+s.slug">
          <div><img :src="'/models/'+s.slug+'.jpg'" :alt="s.name+' 창작 공간 렌더'" loading="lazy"/>
            <span><MapPin :size="12"/>{{s.city}}</span>
          </div>
          <h3>{{s.name}}<ArrowUpRight :size="18"/></h3>
          <p>{{s.landmark}}<i/>{{s.type}}</p>
        </RouterLink>
      </div>
    </section>
    <section class="mate-home">
      <img src="/mate/hodu-approved.webp" loading="lazy" alt="우편 가방을 멘 호두" width="148" height="148">
      <div><span class="eyebrow">0km MATE</span><h2>호두의 항공 우편</h2><p>신청서를 건네면 호두가 작성할 칸을 찾아요. 내 정보로 채우고, 확인한 사본을 한 통의 우편으로 보내세요.</p>
      <RouterLink to="/mate">파일을 건네 보세요 ↗</RouterLink>　<RouterLink :to="{path:'/mate',hash:'#install'}">Windows 앱 다운로드</RouterLink></div>
    </section>
    <section class="landing-end" aria-label="시작하기">
      <Orbit :size="32" :stroke-width="1.4"/>
      <h2>지금, 어디로 떠날까요?</h2>
      <div class="landing-links">
        <RouterLink class="landing-primary" to="/flight">비행 시작하기 <ArrowRight :size="17"/></RouterLink>
        <RouterLink class="landing-secondary" to="/explore">공간 둘러보기 <ArrowRight :size="17"/></RouterLink>
      </div>
    </section>
  </div>
</template>
<style scoped>.mate-home{display:flex;justify-content:center;align-items:center;gap:clamp(12px,4vw,52px);padding:36px 16px;background:#f3f0ea;color:#232329}.mate-home img{object-fit:contain;max-width:29vw}.mate-home a{color:inherit;text-decoration:underline}.mate-home h2{margin:4px 0;font-size:clamp(22px,4vw,40px)}</style>
