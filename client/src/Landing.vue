<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowRight, ArrowUpRight, ChevronRight, Compass, MapPin, Orbit,
  Plane, UsersRound, Shirt, BookOpen, FileText, Send, ChevronDown,
} from 'lucide-vue-next'
import { privateBeta } from './guest'
import { quiet } from './motion'
import { concepts } from './catalog'
import { useStudio } from './store'
import './landing.css'

const store = useStudio()
const localPreview = privateBeta || import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname)
const life = new AbortController()
const hero = ref<HTMLElement>(), story = ref<HTMLElement>()
const reveal = ref(!quiet.value && !location.search && !location.hash.includes('?') && scrollY < 10)
try {
  reveal.value &&= !sessionStorage.getItem('atlas.intro')
  sessionStorage.setItem('atlas.intro','seen')
} catch {}
let finish = 0
function skip(){
  clearTimeout(finish)
  window.removeEventListener('keydown',onKey)
  reveal.value=false
}
function onKey(e:KeyboardEvent){
  if (e.key==='Escape'||e.key==='Tab'||e.key==='Enter'||e.key===' ') skip()
}
function playing(i:number){
  const v=film(i)
  const show=()=>{
    if(!v || v.paused || current!==i || quiet.value || life.signal.aborted)return
    clips.value[i].playing=true
  }
  if(v?.requestVideoFrameCallback)v.requestVideoFrameCallback(show)
  else show()
}
const clips = ref([
  {id:'intro-flight', source:privateBeta ? '/beta-media/home/intro-flight.mp4' : localPreview ? '/media/intro-flight.mp4' : '', poster:localPreview ? '/media/intro-flight.jpg' : '/models/hangang-sunset.jpg', playing:false, failed:false},
  {id:'departure-web', source:privateBeta ? '/beta-media/home/departure-web.mp4' : localPreview ? '/media/departure-web.mp4' : '', poster:localPreview ? '/media/departure.jpg' : '/models/gwangalli-ocean.jpg', playing:false, failed:false},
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
const root = ref<HTMLElement>()
// Native view timelines keep motion on the compositor. Use the same poses
// in browsers without view timelines, sampled once per rendered frame.
const nativeScroll = CSS.supports('animation-timeline: view()') && CSS.supports('animation-range: cover 48%')
let panels: HTMLElement[] = []
let frame = 0
let visibilityObserver: IntersectionObserver | undefined
function update() {
  frame = 0
  const h = hero.value?.getBoundingClientRect(), s = story.value?.getBoundingClientRect()
  if (!h || !s) return
  const visible = (r:DOMRect) => Math.max(0, Math.min(innerHeight,r.bottom)-Math.max(60,r.top))
  const a=visible(h), b=visible(s)
  switchTo(document.hidden || !(a+b) ? -1 : b>a ? 1 : 0)
  if (scrollY>12 && reveal.value) skip()
  if (nativeScroll || quiet.value || document.hidden) return
  // Read all bounds before writes. Each pose depends only on scroll position.
  const top = panels.map(n => n.getBoundingClientRect().top)
  panels.forEach((node,i) => {
    const t = Math.min(1,Math.max(0,(innerHeight-top[i])/(innerHeight*.94)))
    const value=(t*t*(3-2*t)).toFixed(4)
    if(node.style.getPropertyValue('--pan')!==value)node.style.setProperty('--pan',value)
  })
}
function schedule() { if (!frame) frame=requestAnimationFrame(update) }
watch(quiet,()=>{
  skip()
  switchTo(-1)
  schedule()
})
function visibility() { if (document.hidden) switchTo(-1); else schedule() }
onMounted(async () => {
  const signal = life.signal
  if (nativeScroll && 'IntersectionObserver' in window) {
    // Only sample media visibility at the viewport edges. Scrolling the rest
    // of the story should not require synchronous bounds reads each frame.
    visibilityObserver = new IntersectionObserver(schedule, {
      rootMargin:'-60px 0px 0px', threshold:[0,.01,.25,.5,.75,1],
    })
    if (hero.value) visibilityObserver.observe(hero.value)
    if (story.value) visibilityObserver.observe(story.value)
    if (reveal.value) window.addEventListener('scroll',skip,{passive:true,signal,once:true})
  } else window.addEventListener('scroll',schedule,{passive:true,signal})
  window.addEventListener('resize',schedule,{passive:true,signal})
  document.addEventListener('visibilitychange',visibility,{signal})
  if (!nativeScroll) panels = Array.from(root.value?.querySelectorAll<HTMLElement>('[data-pan]') ?? [])
  if (reveal.value) {
    window.addEventListener('keydown',onKey,{signal})
    finish=window.setTimeout(skip,2450)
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
  visibilityObserver?.disconnect()
  clearTimeout(finish)
  cancelAnimationFrame(frame)
  for (let i=0;i<2;i++) {
    const v=film(i)
    if (v) { v.pause(); v.removeAttribute('src'); v.load() }
  }
})
</script>
<template>
  <div ref="root" class="atlas-landing" :class="{'first-visit':reveal}">
    <button v-if="reveal" class="overture" aria-label="인트로 건너뛰기" @click="skip">
      <span class="overture-title" aria-hidden="true">
        <b><Orbit :size="27"/>0km</b>
        <span><i>몸은 여기,</i></span>
        <span><i>몰입은 저 멀리.</i></span>
        <small>Go nowhere. Focus anywhere.</small>
      </span>
      <span class="skip-title">건너뛰기 <ChevronRight :size="15"/></span>
    </button>
    <section ref="hero" class="landing-hero" aria-labelledby="landing-title">
      <div class="landing-visual">
        <img decoding="async" :src="clips[0].poster" alt="" class="landing-poster" fetchpriority="high"/>
        <video v-if="clips[0].source" class="landing-film" :src="clips[0].source" :poster="clips[0].poster"
          muted aria-hidden="true" :class="{playing:clips[0].playing}" playsinline loop preload="metadata" aria-label="노을 속을 비행하는 0km 항공기"
          @playing="playing(0)" @pause="clips[0].playing=false"
          @error="clips[0].failed=true;clips[0].playing=false"/>
      </div>
      <div class="landing-intro">
        <div class="landing-copy">
          <span class="departure-label">0KM AIRWAYS <i/> STUDY FLIGHT</span>
          <h1 id="landing-title">몸은 여기,<br/><em>몰입은 저 멀리.</em></h1>
          <p>공부할 시간만큼, 좋아하는 곳으로 떠나세요.</p>
          <div class="landing-links">
            <RouterLink class="landing-primary" to="/flight"><Plane :size="16"/>여행 시작하기<ArrowUpRight :size="16"/></RouterLink>
            <RouterLink class="landing-secondary" to="/explore">공부 공간 둘러보기<ArrowRight :size="16"/></RouterLink>
            <RouterLink v-if="resume" class="landing-resume" :to="resume.to">{{resume.title}}<ChevronRight :size="15"/></RouterLink>
          </div>
        </div>

      </div>
      <div class="scroll-sign" aria-hidden="true">SCROLL <ChevronDown :size="17"/></div>
    </section>

    <section class="manifesto" data-pan>
      <span class="chapter-label"><Orbit :size="18"/> 0km &nbsp; STUDY ATLAS</span>
      <h2>책상에 앉아<br/>어디까지 갈 수 있을까요?</h2>
      <p>0km는 공부하는 동안 여행을 떠나는 공간입니다.<br/>구름 위 창가나 강이 보이는 카페에서 오늘의 집중을 시작하세요.</p>
    </section>

    <section class="flight-chapter" aria-labelledby="focus-heading" data-pan ref="story">
      <div class="flight-frame">
        <img :src="clips[1].poster" decoding="async" loading="lazy" alt=""/>
        <video v-if="clips[1].source" :src="clips[1].source" :poster="clips[1].poster" muted playsinline loop
          :preload="quiet?'none':'metadata'" aria-label="활주로에서 출발하는 항공기"
          aria-hidden="true" :class="{playing:clips[1].playing}" @playing="playing(1)" @pause="clips[1].playing=false"
          @error="clips[1].failed=true;clips[1].playing=false"/>
      </div>
      <div class="chapter-copy">
        <span class="chapter-label"><Plane :size="16"/>01 &nbsp; STUDY FLIGHT</span>
        <h2 id="focus-heading">구름 위,<br/>나만의 집중 시간.</h2>
        <p>공부할 시간에 맞춰 목적지를 고르세요.<br/>창가에 앉아 탑승권을 찢으면 비행이 시작됩니다.</p>
        <RouterLink class="chapter-action" to="/flight">목적지 선택 <ArrowUpRight :size="18"/></RouterLink>
      </div>
    </section>

    <section class="landing-collection" data-pan aria-labelledby="collection-heading">
      <div class="chapter-copy chapter-head">
        <div><span class="chapter-label"><Compass :size="16"/>02 &nbsp; SPACE ATLAS</span>
          <h2 id="collection-heading">오늘, 어디에서 공부할까요?</h2>
          <p>한강의 노을부터 파리의 창가까지. 익숙한 도시에서 나만의 자리를 찾아보세요.</p>
        </div>
        <RouterLink class="chapter-action" to="/explore">공간 전체 보기 <ArrowUpRight :size="16"/></RouterLink>
      </div>
      <RouterLink v-if="list[0]" class="window-view" :to="'/spaces/'+list[0].slug">
        <img :src="'/models/'+list[0].slug+'.jpg'" loading="lazy" alt=""/>
        <span><MapPin :size="16"/>{{list[0].city}} · {{list[0].name}} <ArrowUpRight :size="16"/></span>
      </RouterLink>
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

    <section class="together" data-pan aria-labelledby="together-heading">
      <div class="chapter-copy">
        <span class="chapter-label"><UsersRound :size="18"/>03 &nbsp; FLY TOGETHER</span>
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

    <section class="crew-story" data-pan>
      <div class="crew-line" aria-hidden="true">
        <img v-for="name in ['giraffe','boy','girl','sheep']" :key="name" :src="'/models/portraits/crew-'+name+'.webp'" loading="lazy" alt=""/>
      </div>
      <div class="chapter-copy">
        <span class="chapter-label"><Shirt :size="17"/>04 &nbsp; AVATAR STUDIO</span>
        <h2>오늘의 여행자는<br/>어떤 모습인가요?</h2>
        <RouterLink class="chapter-action" to="/avatar-studio">내 캐릭터 꾸미기 <ArrowRight :size="16"/></RouterLink>
      </div>
    </section>
    <section class="journal-story" data-pan>
      <div class="chapter-copy"><span class="chapter-label"><BookOpen :size="17"/>05 &nbsp; STUDY JOURNAL</span>
        <h2>떠난 곳과<br/>몰입한 시간.</h2>
        <p>다녀온 여행과 공부한 시간을 한곳에 모아요.<br/>지난 기록을 돌아보고 다음 목표를 정해 보세요.</p>
        <RouterLink to="/journal" class="chapter-action">내 기록 펼치기 <ArrowUpRight :size="16"/></RouterLink>
      </div>
      <img src="/art/folio.svg" loading="lazy" alt="0km 여권과 노트"/>
    </section>
    <section class="mate-home" data-pan>
      <div class="mail-sky" aria-hidden="true">
        <FileText class="letter" :size="42"/><img src="/mate/hodu-approved.webp" loading="lazy" alt=""/><Send class="plane" :size="42"/>
      </div>
      <div class="chapter-copy">
        <span class="chapter-label">06 &nbsp; 0km MATE</span><h2>호두의 항공 우편</h2>
        <p>신청서를 건네면 호두가 작성할 칸을 찾아요.<br/>내 정보와 서명을 확인하고 PDF 사본을 저장하세요.</p>
        <RouterLink class="chapter-action" to="/mate">호두에게 파일 건네기 <ArrowUpRight :size="16"/></RouterLink>
        <RouterLink class="download" :to="{path:'/mate',hash:'#install'}">Windows 앱 다운로드</RouterLink>
      </div>
    </section>

    <section class="landing-end" data-pan aria-label="시작하기">
      <Orbit :size="32" :stroke-width="1.4"/>
      <h2>지금, 어디로 떠날까요?</h2>
      <div class="landing-links">
        <RouterLink class="landing-primary" to="/flight">비행 시작하기 <ArrowRight :size="17"/></RouterLink>
        <RouterLink class="landing-secondary" to="/explore">공간 둘러보기 <ArrowRight :size="17"/></RouterLink>
      </div>
    </section>
  </div>
</template>
