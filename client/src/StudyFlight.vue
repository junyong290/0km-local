<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plane, ArrowRight, Users, Clock3, Ticket, RefreshCw, CalendarDays, LogOut, ChevronRight } from 'lucide-vue-next'
import { api } from './api'
import { useStudio } from './store'
import { flightTime, type FlightRoute } from './components/destinations'
import { change, dateText, explain, path, phaseText, type Party } from './studyFlights'
import {guestRoom} from './guest'
import StudyShare from './StudyShare.vue'
import StudyPeople from './StudyPeople.vue'
import StudyPush from './StudyPush.vue'
import './study-flights.css'

const route=useRoute(),router=useRouter(),store=useStudio()
const id=computed(()=>String(route.params.id||''))
const invitation=computed(()=>String(route.query.invite||''))
const auth=computed(()=>({path:'/auth',query:{next:route.fullPath}}))
const room=ref<Party>(),routes=ref<FlightRoute[]>([]),mine=ref<(Party & {origin:string;airport:string})[]>([])
const name=ref(''),routeId=ref(''),capacity=ref(4),busy=ref(false),error=ref(''),edit=ref(false),confirm=ref('')
const selected=computed(()=>routes.value.find(r=>r.id===routeId.value))
const zone=ref(Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Seoul')
const zones=[...new Set(['Asia/Seoul',zone.value,...((Intl as any).supportedValuesOf?.('timeZone')||[])])] as string[]
function wall(ms:number,z:string){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ms)
  const p=Object.fromEntries(parts.map(v=>[v.type,v.value]))
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute
}
const local=ref(wall(Date.now()+1800000,zone.value))
const now=ref(performance.now()),sampledAt=ref(now.value)
const clock=window.setInterval(()=>{if(room.value)now.value=performance.now()},500)
const remaining=computed(()=>Math.max(0,Math.ceil(((room.value?.departure||0)-(room.value?.serverMs||0)-now.value+sampledAt.value)/1000)))
const countdown=computed(()=>[Math.floor(remaining.value/3600),Math.floor(remaining.value/60)%60,remaining.value%60].map(n=>String(n).padStart(2,'0')).join(':'))
const accepting=computed(()=>room.value && ['SCHEDULED','FLYING'].includes(room.value.phase) && room.value.serverMs<=room.value.cutoff)
const live=computed(()=>room.value && ['SCHEDULED','FLYING'].includes(room.value.phase))
let epoch=0,timer=0
const note=ref(''),saved=ref(''),pendingKey=()=> '0km.study.pending.'+store.me?.id
type Request={name:string;routeId:string;routeVersion:string;capacity:number;local:string;zone:string}
function pending():{key:string;body:Request}|null{
  try{return JSON.parse(sessionStorage.getItem(pendingKey())||'null')}catch{return null}
}
function adopt(r:Party){
  sampledAt.value=now.value=performance.now()
  room.value=r
  if(r.mine?.journeyId && r.journeyState==='ACTIVE')void router.replace('/flight')
  else if(r.mine&&invitation.value)void router.replace(path(r.id))
}
async function refresh(init=false){
  const token=++epoch
  clearTimeout(timer)
  try{
    if(!id.value){
      if(!init)return
      const [list,bookings]=await Promise.all([api<FlightRoute[]>('/routes'),store.me?api<typeof mine.value>('/study-flights'):Promise.resolve([])])
      if(token!==epoch)return
      routes.value=list;mine.value=bookings
      if(!selected.value)routeId.value=list[0]?.id||''
      const last=store.me&&pending()?.body
      if(last){
        name.value=last.name;routeId.value=last.routeId;capacity.value=last.capacity
        local.value=last.local;zone.value=last.zone
        note.value='이전에 저장 확인이 끝나지 않았어요. 같은 내용으로 다시 누르면 같은 예약을 확인합니다.'
      }
      return
    }
    const r=!init&&room.value?.mine?await change(room.value,'presence'):await api<Party>(path(id.value)+(invitation.value?'?invite='+encodeURIComponent(invitation.value):''))
    if(token!==epoch)return
    adopt(r);error.value=''
  }catch(e){if(token===epoch)error.value=explain(e)}
  finally{
    if(token===epoch&&id.value)timer=window.setTimeout(()=>refresh(),room.value?.mine&&remaining.value<30?1200:4000)
  }
}
watch([id,invitation,()=>store.me?.id],()=>{room.value=undefined;error.value='';note.value='';edit.value=false;confirm.value='';void refresh(true)},{immediate:true})
// Push shortens the wait when a friend joins or gets ready. The regular refresh
// also covers departures, sleeping phones and unavailable WebSocket networks.
watch(()=>room.value?.mine?id.value:'',(roomId,_,cleanup)=>{
  if(!roomId)return
  let stopped=false,retry=0,socket:WebSocket
  function connect(){
    socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+roomId)
    socket.onmessage=e=>{
      if(e.data==='refresh'&&!busy.value&&!stopped){
        clearTimeout(timer)
        void refresh()
      }
    }
    socket.onclose=()=>{if(!stopped)retry=window.setTimeout(connect,8000)}
  }
  cleanup(()=>{stopped=true;clearTimeout(retry);socket?.close()})
  connect()
})
onBeforeUnmount(()=>{epoch++;clearTimeout(timer);clearInterval(clock)})
async function act(action:string){
  if(busy.value)return
  const token=++epoch
  clearTimeout(timer);busy.value=true;error.value='';note.value=''
  try {
    const schedule={local:local.value,zone:zone.value}
    if(action==='create' && selected.value){
      const body={...schedule,name:name.value,capacity:capacity.value,routeId:routeId.value,routeVersion:selected.value.routeVersion}
      const last=pending(),key=last&&JSON.stringify(last.body)===JSON.stringify(body)?last.key:crypto.randomUUID()
      const storageKey=pendingKey()
      sessionStorage.setItem(storageKey,JSON.stringify({body,key}))
      const result=await api<{id:string}>('/study-flights','POST',body,key)
      if(token!==epoch)return
      if(!result.id)throw Error('저장된 방 번호를 확인하지 못했어요. 같은 내용으로 다시 시도해 주세요.')
      saved.value=result.id
      if(!await router.push(path(result.id)))sessionStorage.removeItem(storageKey)
    }else if(room.value){
      const r=await change(room.value,action,action==='accept'?{invite:invitation.value}:action==='rotate'?{invite:room.value.inviteToken}:schedule)
      if(token!==epoch)return
      if(action==='leave')await router.replace('/study-flights')
      else adopt(r)
      if(action==='rotate')note.value='이전 초대는 닫혔어요. 새 초대장을 공유해 주세요.'
      if(action==='reschedule')note.value='일정을 변경했어요. 친구들에게 새 시간을 알려 주세요.'
      edit.value=false;confirm.value=''
    }
  }catch(e){if(token===epoch)error.value=explain(e)}
  finally{busy.value=false;if(token===epoch&&id.value)timer=window.setTimeout(()=>refresh(),2200)}
}
function startEdit(){
  if(!room.value)return
  zone.value=room.value.zone;local.value=wall(room.value.departure,zone.value);edit.value=!edit.value
}
</script>
<template>
  <div class="sf-page wrap">
    <RouterLink v-if="!guestRoom" class="sf-back" :to="id?'/study-flights':'/flight'">← {{id?'내 스터디 비행':'개인 비행'}}</RouterLink>
    <p v-if="error" role="alert" class="sf-error">{{error}}
      <RouterLink v-if="!store.me" :to="auth">로그인</RouterLink>
      <RouterLink v-else to="/journal">내 기록</RouterLink>
    </p>
    <p v-if="note" role="status" class="sf-note">{{note}}</p>
    <RouterLink v-if="saved" :to="path(saved)" class="sf-primary">저장한 대기실 열기 →</RouterLink>
    <div v-if="!id" class="sf-grid">
      <section class="sf-sheet">
        <p class="sf-label"><Plane :size="17"/> 0km &nbsp; / &nbsp; STUDY FLIGHT</p>
        <h1>함께 떠나는 공부</h1>
        <p>한 비행기를 타고 각자의 속도로 집중하세요. 출발 시각을 정하고 친구에게 탑승권을 보내세요.</p>
        <form v-if="store.me" @submit.prevent="act('create')">
          <label>방 이름<input required v-model.trim="name" maxlength="60" placeholder="예) 저녁 도서관 비행"></label>
          <label>노선<select required v-model="routeId"><option v-for="r in routes" :key="r.id" :value="r.id">{{r.origin}} → {{r.name}} {{r.arrivalAirport}} · {{flightTime(r.durationMinutes)}}</option></select></label>
          <div class="sf-pair"><label>출발 날짜와 시각<input required type="datetime-local" v-model="local"></label><label>정원<input required type="number" min="2" max="30" v-model.number="capacity"></label></div>
          <label>출발 기준 시간대<select v-model="zone"><option v-for="z in zones" :key="z">{{z}}</option></select></label>
          <small>정원에는 방장도 포함됩니다. 2~8명을 권장하며 최대 30명까지 함께할 수 있어요.</small>
          <button class="sf-primary" :disabled="busy||!selected||!!saved">{{busy?'대기실을 준비하고 있어요':'비행방 만들기'}} <ArrowRight :size="17"/></button>
        </form>
        <RouterLink v-else class="sf-primary" :to="auth">로그인하고 비행 예약하기</RouterLink>
      </section>
      <section class="sf-sheet">
        <p class="sf-label"><Users :size="17"/> MY FLIGHTS</p><h2>내 탑승권</h2>
        <p v-if="!mine.length">참여한 비행이 여기에 표시됩니다.</p>
        <RouterLink v-for="r in mine" :key="r.id" class="sf-booking" :to="path(r.id)">
          <small>{{phaseText[r.phase]}} · {{r.origin}} → {{r.airport}}</small><strong>{{r.name}}</strong><small>{{dateText(r.departure,r.zone)}}</small><span>{{r.phase==='FLYING'?'비행 확인':r.phase==='SCHEDULED'?'대기실 열기':'예약 확인'}} <ChevronRight :size="16"/></span>
        </RouterLink>
      </section>
    </div>
    <div v-else-if="room" class="sf-grid">
      <section class="sf-sheet sf-pass">
        <p class="sf-label"><Plane :size="17"/> 0km &nbsp; / &nbsp; {{room.mine?'STUDY FLIGHT':'INVITATION'}}</p>
        <h1>{{room.name}}</h1>
        <div class="sf-route"><b>{{room.route.origin}}</b><span></span><Plane :size="22"/><span></span><b>{{room.route.arrivalAirport}}</b></div>
        <p>{{room.route.origin==='GMP'?'서울 김포':room.route.origin==='ICN'?'인천':room.route.originAirportInfo?.name||room.route.origin}} 출발 · {{room.route.name}} 도착 · {{flightTime(room.route.durationMinutes)}}</p>
        <div class="sf-perf"></div>
        <small>예정 출발</small><strong>{{dateText(room.departure,room.zone)}}</strong>
        <p class="sf-clock"><Clock3 :size="17"/> {{phaseText[room.phase]}} <b v-if="remaining>0 && live">· 출발까지 {{countdown}}</b> <span>{{room.count}} / {{room.capacity}}명</span></p>
        <template v-if="room.mine && live">
          <StudyShare v-if="accepting" :key="room.id+'-'+room.revision+room.inviteToken" :room="room"/>
          <details v-if="!guestRoom&&room.phase==='SCHEDULED'" class="sf-tools"><summary>출발 10분 전 알림</summary><StudyPush/></details>
        </template>
        <template v-if="room.host && room.phase==='SCHEDULED'">
          <div class="sf-actions"><button @click="startEdit"><CalendarDays :size="15"/>일정 변경</button><button @click="confirm='rotate'"><RefreshCw :size="15"/>초대 링크 재발급</button><button @click="confirm='cancel'">비행 취소</button></div>
          <form v-if="edit" @submit.prevent="act('reschedule')">
            <label>새 출발 시각<input required type="datetime-local" v-model="local"></label>
            <label>시간대<select v-model="zone"><option v-for="z in zones" :key="z">{{z}}</option></select></label>
            <small>일정을 바꾸면 모두 좌석을 다시 선택하고 탑승권을 찢어야 해요. 기존 알림은 취소됩니다. 캘린더에 저장한 일정은 다시 추가해 주세요.</small>
            <button :disabled="busy">일정 변경 확정</button>
          </form>
        </template>
        <small v-if="confirm==='rotate'">이전 초대 링크와 QR이 즉시 만료됩니다. 이미 참가한 사람과 예약은 유지됩니다.</small>
        <div v-if="confirm && confirm!=='leave'" class="sf-actions"><button :disabled="busy" @click="act(confirm)">{{confirm==='cancel'?'모두의 비행 취소 확정':'새 링크 발급 확정'}}</button><button @click="confirm=''">돌아가기</button></div>
      </section>
      <section class="sf-sheet">
        <p class="sf-label"><Users :size="17"/> TRAVEL TOGETHER</p>
        <template v-if="!room.mine">
          <h2>스터디 비행 초대장</h2>
          <p>참여하면 동행에게 닉네임과 접속·준비 상태가 표시됩니다. 참여만 해도 지금 하던 공부를 계속할 수 있어요.</p>
          <p v-if="!accepting">{{room.phase==='CANCELLED'?'방장이 취소한 비행이에요.':room.phase==='ARRIVED'?'도착한 비행이라 초대가 만료되었어요.':'이미 출발했고 늦은 탑승 시간이 지났어요.'}}</p>
          <p v-else-if="room.count>=room.capacity">정원이 찼어요.</p>
          <RouterLink v-else-if="!store.me" class="sf-primary" :to="auth">로그인하고 초대 확인하기</RouterLink>
          <button v-else class="sf-primary" :disabled="busy" @click="act('accept')">함께 탑승하기</button>
          <RouterLink v-if="!store.me && (!accepting||room.count>=room.capacity)" :to="auth">이미 참여했다면 로그인해 내 탑승권 확인</RouterLink>
          <small>초대 수락 후 내 좌석을 고르면 개인 탑승권이 발급됩니다. 새 탑승은 출발 후 5분까지 가능해요.</small>
        </template>
        <template v-else>
          <h2>{{room.phase==='ARRIVED'?'도착 요약':'탑승 대기실'}}</h2>
          <p v-if="room.focusedSeconds!=null">이번 비행에서 {{Math.floor(room.focusedSeconds/60)}}분 {{room.focusedSeconds%60}}초 집중했어요. <RouterLink to="/journal">내 공부 기록</RouterLink></p>
          <p v-if="room.journeyState==='CANCELLED'">내 비행을 종료했어요.</p>
          <template v-else-if="live">
            <div v-if="room.mine.seat" class="sf-personal"><Ticket :size="23"/><span>내 탑승권 · {{store.me?.nickname}}</span><strong>{{room.mine.seat}}</strong></div>
            <p v-if="room.mine.readyMs">준비 완료 · 예정 시각에 함께 출발합니다. 이 화면을 열어 두세요.</p>
            <p v-else-if="accepting">좌석을 고르고 탑승권을 찢으면 준비가 끝나요. 진행 중인 공부와 공간 이용은 탑승 준비 전에 직접 마쳐 주세요.</p>
            <p v-else>늦은 탑승 시간이 지났습니다.</p>
            <RouterLink v-if="accepting&&!room.mine.readyMs" class="sf-primary" :to="{path:'/flight',query:{party:room.id}}">{{room.mine.ticket?'내 탑승권 · 탑승 준비':'좌석 선택 · 탑승권'}} <ArrowRight :size="17"/></RouterLink>
            <button v-if="room.mine.readyMs&&room.phase==='SCHEDULED'" :disabled="busy" @click="act('unready')">준비 취소 · 좌석 풀기</button>
            <small>새 탑승은 출발 후 5분까지 가능해요. 준비를 마친 분은 도착 전까지 다시 입장할 수 있습니다. 집중은 실제 탑승 때 시작해요.</small>
          </template>
          <StudyPeople :room="room"/>
          <template v-if="live && !room.mine.journeyId">
            <div v-if="confirm==='leave'" class="sf-actions"><button :disabled="busy" @click="act('leave')">예약 해제하고 나가기</button><button @click="confirm=''">돌아가기</button></div>
            <button v-else @click="confirm='leave'"><LogOut :size="16"/>방 나가기</button>
            <small v-if="room.host">남은 동행에게 방장을 넘깁니다. 마지막 사람이 나가면 방이 닫힙니다.</small>
          </template>
        </template>
      </section>
    </div>
    <p v-else-if="!error" role="status">탑승권을 확인하고 있어요.</p>
  </div>
</template>
