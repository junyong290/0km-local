<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Clock3 } from 'lucide-vue-next'
import AtlasCover from './AtlasCover.vue'
import StudyPassport from './StudyPassport.vue'
import DiaryView from './DiaryView.vue'
import { concepts } from './catalog'
import { useStudio } from './store'
import { api, errorText } from './api'
import type { Focus } from './types'
import { countdown, shiftDay } from './departure'
import { invalidate, onOtherTab, today, useTasks, zone, type Plan } from './diary'
import './diary.css'

const covers = new Set(concepts.map(s=>s.slug))
// Only cities represented by a studio scene receive an illustration.
// Other destinations keep their real airport stamp.
const cityArt:Record<string,[string,string]>={
  GMP:['hangang-sunset','서울 한강'],PUS:['gwangalli-ocean','부산 광안리'],
  CDG:['eiffel-atelier','파리 에펠탑'],ORY:['eiffel-atelier','파리 에펠탑']
}

const route=useRoute(), store=useStudio(), tasks=useTasks()
const tabs=['다이어리','나의 여권','기록·통계','찜한 공간']
const section=ref(tabs[0]),target=ref(''), finished=ref(''), busy=ref(false), error=ref('')
const trips=ref<Array<{id:string;pageId?:string;state:string;focusedMs?:number;startedMs:number;seat?:string;origin?:string;airport?:string}>>([])
const records=ref<Array<{date:string;localDate?:string;focusedSeconds:number;seconds?:number}>>([])
const range=ref(7), nav=ref<HTMLElement>(),clock=ref(Date.now())
const elapsed=computed(()=>{
  const f=store.focus
  return countdown(f ? f.focusedSeconds*1000+(f.state==='FOCUS'?Math.floor(Math.max(0,clock.value-store.focusReceived)/1000)*1000:0) : 0)
})
const resumeTo=computed(()=>{
  if(store.journey)return '/flight'
  const room=store.spaces.find(s=>s.roomId===store.membership?.roomId)
  return room?'/rooms/'+room.slug:''
})
const router=useRouter(), shoot=ref(false)
function dismiss(){
  shoot.value=false
  if(route.query.shot)void router.replace({query:{...route.query,shot:undefined}})
}
function showPassport(id:string,photo=false){
  shoot.value=photo
  target.value=id
  section.value='나의 여권'
}
watch(()=>route.query.passport,id=>{if(id)showPassport(String(id),route.query.shot==='1')},{immediate:true})
function select(s:string){
  dismiss()
  if(s!==section.value)target.value=''
  section.value=s
}
let ticket=0
async function load(){
  if(!store.me)return
  const n=++ticket
  error.value=''
  try {
    if(section.value==='기록·통계'){
      const end=today()
      const [totals,travel]=await Promise.all([
        api<typeof records.value>('/me/focus-records?from='+shiftDay(end,1-range.value)+'&to='+end),
        api<typeof trips.value>('/me/travel-records')
      ])
      if(n===ticket){records.value=totals;trips.value=travel}
    }else if(section.value==='찜한 공간')await store.restore()
  }catch(e){if(n===ticket)error.value=errorText(e)}
}
watch([()=>store.me?.id,section,range,finished],load,{immediate:true})
watch(()=>store.me?.id,()=>{finished.value='';trips.value=[];records.value=[]})
onOtherTab(()=>{if(store.me)void store.restore().then(load).catch(e=>error.value=errorText(e))})
const timer=window.setInterval(()=>{if(store.focus)clock.value=Date.now()},1000)
onBeforeUnmount(()=>clearInterval(timer))
async function control(verb:string,plan?:Plan){
  if(busy.value || !store.me)return
  const f=store.focus
  if((verb==='start')===!!f)return
  busy.value=true
  error.value=''
  try{
    const next=await api<Focus>(f?'/focus-sessions/'+f.id+'/'+verb:'/focus-sessions','POST',
      f?{expectedVersion:f.version}:{timezone:zone,targetMinutes:plan?.goalMinutes||25,planId:plan?.id},crypto.randomUUID())
    finished.value=next.state==='ENDED'?next.id:''
    store.setFocus(finished.value?null:next)
    invalidate()
    if(verb==='start')await nextTick(()=>nav.value?.scrollIntoView({block:'center'}))
  }catch(e){
    error.value=errorText(e)
    await store.restore().catch(()=>{})
  }finally{busy.value=false}
}
</script>
<template>
  <section class="wrap subpage column-edition hero-page">
    <AtlasCover view="journal"/>
    <div v-if="!store.me" class="surface">
      <h2>내 공부 기록</h2>
      <p>로그인하면 다이어리와 나의 여권, 공부 기록을 확인할 수 있어요.</p>
      <RouterLink class="btn dark" to="/auth?next=/journal">로그인</RouterLink>
    </div>
    <template v-else>
      <div ref="nav" class="filters journal-nav dy-tabs">
        <button v-for="s in tabs" :key="s" :class="{selected:s===section}" :aria-pressed="section===s" @click="select(s)">{{s}}</button>
      </div>
      <div v-if="store.focus" class="dy dy-active">
        <Clock3 :size="18"/><strong>{{store.focus.state==='PAUSED'?'휴식 중':'공부 중'}} · {{elapsed}}</strong>
        <span>{{tasks.active.map(t=>t.title).join(' · ')}}</span>
        <RouterLink v-if="resumeTo" class="btn dark" :to="resumeTo">이어서 공부하기</RouterLink>
        <button :disabled="busy" @click="control(store.focus.state==='PAUSED'?'resume':'pause')">
          {{store.focus.state==='PAUSED'?'공부 재개':'일시정지'}}</button>
        <button :disabled="busy" @click="control('end')">공부 종료</button>
      </div>
      <div v-else-if="finished && section!=='나의 여권'" class="dy dy-active">
        <button @click="showPassport(finished,true)">오늘의 한 컷 남기기</button>
        <button @click="showPassport(finished)">여권에 기록했어요 · 보기</button>
      </div>
      <p v-if="tasks.issue" role="alert" class="notice">{{tasks.issue}} <button @click="tasks.refresh">다시 시도</button></p>
      <p v-if="error" class="notice" role="alert">{{error}}</p>
      <DiaryView v-show="section==='다이어리'" :key="store.me.id" :tasks="tasks" :busy="busy"
        :visible="section==='다이어리'" :finished="finished" @passport="showPassport" @start="control('start',$event)"/>
      <StudyPassport v-if="section==='나의 여권'" :key="store.me.id" :owner="store.me" :shoot="shoot" @dismiss="dismiss" :target="target" :finished="finished"/>
      <div v-else-if="section!=='다이어리'" class="surface">
        <template v-if="section === '기록·통계'"
          ><div class="panel-heading">
            <h2>집중 기록</h2>
            <select v-model.number="range" aria-label="조회 기간">
              <option :value="7">최근 7일</option>
              <option :value="30">최근 30일</option>
            </select>
          </div>
          <p v-if="!records.length">이 기간의 집중 기록이 없습니다.</p>
          <p v-for="(r, i) in records" :key="i">
            {{ r.date || r.localDate }} ·
            {{ Math.floor((r.focusedSeconds ?? r.seconds ?? 0) / 60) }}분
            {{ (r.focusedSeconds ?? r.seconds ?? 0) % 60 }}초
          </p></template
        >
        <template v-else-if="section === '찜한 공간'"
          ><h2>찜한 공간</h2>
          <p v-if="!store.favorites.length">저장한 공간이 없습니다.</p>
          <RouterLink
            v-for="s in store.spaces.filter((x) => store.favorites.includes(x.id))"
            :key="s.id"
            class="post-row"
            :to="'/spaces/' + s.slug"
            ><img v-if="covers.has(s.slug)" class="journal-thumb" :src="'/models/'+s.slug+'.jpg'" alt="" loading="lazy"/>{{ s.name }}</RouterLink
          ></template
        >
        <template v-if="section === '기록·통계'">
          <h2>여행 기록</h2>
          <p v-if="!trips.length">아직 탑승한 비행이 없습니다. <RouterLink class="btn dark" to="/flight">첫 목적지 고르기</RouterLink></p>
          <small v-else>최근 탑승한 비행부터 최대 100건까지 표시합니다.</small>
          <article v-for="trip in trips" :key="trip.id" class="post-row">
            <img v-if="trip.airport && cityArt[trip.airport]" class="journal-thumb" loading="lazy"
              :src="'/models/'+cityArt[trip.airport][0]+'.jpg'" :alt="cityArt[trip.airport][1]+' 공간 일러스트'"/>
            <span v-else class="trip-stamp" aria-hidden="true">{{trip.airport}}</span><strong>{{trip.origin || '출발지'}} → {{trip.airport || '목적지'}} · {{trip.seat}}</strong>
            <p>{{new Date(trip.startedMs).toLocaleString('ko-KR')}} · {{trip.state === 'ARRIVED' ? '도착' : trip.state === 'ACTIVE' ? '비행 중' : trip.state === 'LEFT' ? '중도 종료' : '취소'}}</p>
            <button v-if="trip.pageId" class="btn outline" @click="showPassport(trip.pageId)">여권 보기</button>
            <RouterLink v-if="trip.state==='LEFT'" class="btn outline" :to="'/flight-summary/'+trip.id">집중 {{ Math.floor((trip.focusedMs||0)/60000) }}분 {{ Math.floor((trip.focusedMs||0)/1000)%60 }}초 · 요약 보기</RouterLink>
            <RouterLink v-if="trip.state === 'ACTIVE'" class="btn outline" to="/flight">비행 이어가기</RouterLink>
          </article>
        </template>
      </div>
    </template>
  </section>
</template>
