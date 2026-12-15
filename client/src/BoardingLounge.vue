<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
import {useRouter} from 'vue-router'
import {CalendarDays, Check, LogOut, Maximize, Minimize, Music2, Ticket, Users, X} from 'lucide-vue-next'
import {api} from './api'
import Lounge from './Lounge.vue'
import RouteMap from './RouteMap.vue'
import StudyShare from './StudyShare.vue'
import FlightMix from './FlightMix.vue'
import {unlockSound} from './flightSound'
import {guestRoom} from './guest'
import {change, departureText, explain, path, type Party} from './studyFlights'
import {flightTime} from './components/destinations'
import {countdown} from './departure'

const props=defineProps<{initial:Party;full:boolean}>()
const emit=defineEmits<{fly:[trip:any];seats:[];fullscreen:[]}>()
const departed=ref(false)
const router=useRouter(), room=ref(props.initial)
const details=path(props.initial.id)
const passengers=computed(()=>room.value.people??[])
const crew=computed(()=>passengers.value.map(p=>({
  id:p.speaker,seat:p.seat,name:p.nickname,host:!!p.host,ready:!!p.readyMs,
  outfit:p.outfit,online:!!p.mine || room.value.serverMs-p.seen<16000
})))
const me=computed(()=>passengers.value.find(p=>p.mine)?.speaker??'')
const panel=ref<'invite'|'sound'|'leave'>(), dialog=ref<HTMLDialogElement>()
const busy=ref(false), error=ref(''), ready=computed(()=>!!room.value.mine?.readyMs)
const now=ref(room.value.serverMs)
const left=computed(()=>Math.max(0,room.value.departure-now.value))
const final=computed(()=>ready.value && !error.value && left.value<=3000 ? Math.ceil(left.value/1000) : null)
const tip=computed(()=>error.value || (!ready.value ? room.value.mine?.ticket?'준비 완료를 눌러 출발을 기다려 주세요.':'좌석을 선택하고 탑승권을 찢으면 준비가 끝나요.'
  : '예약 시각에 준비된 동행과 함께 출발해요.'))
let base=room.value.serverMs-performance.now(), due=0, dirty=false, disposed=false, clock=0, reconnect=0
let socket:WebSocket|undefined
function show(which:typeof panel.value){
  panel.value=which
  dialog.value?.showModal()
}
function refresh(){dirty=true;void tick()}
function connect(){
  if(disposed)return
  socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+room.value.id)
  socket.onmessage=e=>{if(e.data==='refresh'||e.data==='joined')refresh()}
  socket.onclose=()=>{if(!disposed)reconnect=window.setTimeout(connect,2500)}
}
function stop(){
  disposed=true
  clearInterval(clock);clearTimeout(reconnect);socket?.close()
  document.removeEventListener('visibilitychange',refresh)
}
async function update(action:string, extra:Record<string,string>={}){
  const r=await change(room.value,action,extra)
  if(disposed)return
  // Each server stamp is a lower bound at receipt. A slow response must
  // not rewind the countdown or the first visible frame.
  const at=performance.now()
  base=Math.max(base,r.serverMs-at)
  now.value=base+at
  room.value=r
  due=at+(r.departure-r.serverMs<4200?450:3500)
  if(action==='leave'){
    stop()
    if(guestRoom)departed.value=true
    else await router.replace('/study-flights')
  } else if(!r.mine || r.phase==='CANCELLED'|| r.phase==='ARRIVED'|| (!r.mine.readyMs && r.serverMs>r.cutoff)){
    stop();await router.replace(details)
  } else if(r.phase==='FLYING'&&r.mine.journeyId){
    const trip=await api<any>('/journeys/'+r.mine.journeyId)
    if(disposed)return
    stop()
    if(trip.state==='ACTIVE')emit('fly',{...trip,boardingClock:base})
    else await router.replace(details)
  }
}
let queued:Promise<void>|undefined
async function tick(){
  if(disposed||document.hidden)return
  now.value=base+performance.now()
  if(final.value!=null)dialog.value?.close()
  const launch=left.value===0 && room.value.phase==='SCHEDULED' && !error.value
  if(busy.value || queued || (!dirty && performance.now()<due && !launch))return
  dirty=false
  try{
    queued=update('presence')
    await queued
    if(error.value.startsWith('다시 연결'))error.value=''
  }catch(e){
    error.value='다시 연결 중 · '+explain(e)
    due=performance.now()+1800
  }finally{queued=undefined}
}
async function act(action:string,text?:string){
  if(busy.value||disposed)return
  const ticket=room.value.mine?.ticket||''
  busy.value=true;error.value=''
  if(action==='ready')unlockSound()
  try{
    await queued?.catch(()=>{})
    if(!disposed)await update(action,text?{text,clientId:crypto.randomUUID()}:{ticket})
  }catch(e){error.value=explain(e)}
  finally{busy.value=false}
}
onMounted(()=>{
  connect()
  document.addEventListener('visibilitychange',refresh)
  clock=window.setInterval(tick,100)
  refresh()
})
onBeforeUnmount(stop)
</script>
<template>
  <p v-if="departed" class="surface" role="status">비행방에서 나왔어요. 이 창을 닫아도 됩니다.</p>
  <Lounge v-else class="departure-wait-room" mode="flight" :title="room.name" :capacity="room.capacity"
    :people="crew" :me="me" :messages="room.messages||[]" :busy="busy" :notice="tip" :countdown="final"
    @send="act('chat',$event)">
    <template #toolbar>
      <button aria-label="비행 사운드" @click="show('sound')"><Music2 :size="17"/></button>
      <button :aria-label="full?'전체화면 종료':'전체화면'" @click="emit('fullscreen')"><component :is="full?Minimize:Maximize" :size="17"/></button>
      <button @click="router.push(details)">예약 정보</button>
    </template>
    <template #summary>
      <RouteMap v-if="room.route.arrivalAirportInfo" class="gate-map" :route="room.route" preview
        :origin="room.route.origin" :arrival="room.route.arrivalAirport" :progress="0" :expanded="false"/>
      <small>{{room.route.flightNumber}}　·　{{flightTime(room.route.durationMinutes)}}　·　{{room.mine?.seat||'좌석 미선택'}}</small>
      <h3>{{room.route.origin}} → {{room.route.arrivalAirport}} · {{room.route.name}}</h3>
      <p>{{departureText(room.departure,room.zone)}}</p>
      <div class="gate-clock">출발까지 {{countdown(left)}}</div>
      <p>준비 완료 {{crew.filter(g=>g.ready).length}} / {{crew.length}}명</p>
    </template>
    <template #actions>
      <button v-if="room.host" @click="show('invite')"><Users :size="16"/>친구 초대</button>
      <button v-if="room.host && !guestRoom && left" aria-label="일정 변경" @click="router.push(details+'?action=edit')"><CalendarDays :size="17"/></button>
      <button aria-label="비행방 나가기" @click="show('leave')"><LogOut :size="17"/></button>
      <button v-if="ready && left" :disabled="busy" @click="act('standby')">준비 취소</button>
      <button v-else-if="room.mine?.ticket && !ready" class="lounge-primary" :disabled="busy" @click="act('ready')"><Check :size="17"/>{{room.host?'출발 준비':'준비 완료'}}</button>
      <button v-else-if="!ready" class="lounge-primary" :disabled="busy" @click="emit('seats')"><Ticket :size="17"/>좌석 선택</button>
    </template>
    <dialog ref="dialog" class="gate-sheet sf-page sf-lobby" @close="panel=undefined" @keydown.stop>
      <button aria-label="닫기" class="gate-close" @click="dialog?.close()"><X :size="18"/></button>
      <StudyShare v-if="panel==='invite' && room.host" :room="room"/>
      <FlightMix v-if="panel==='sound'"/>
      <template v-if="panel==='leave'">
        <h3>비행방에서 나갈까요?</h3>
        <p>내 좌석과 예약이 해제됩니다.{{room.host?' 남은 동행에게 방장을 넘겨요.':''}}</p>
        <button class="sf-primary" :disabled="busy" @click="dialog?.close();act('leave')">비행방 나가기</button>
      </template>
    </dialog>
  </Lounge>
</template>
<style scoped>
.gate-map.route-chart{width:min(100%,clamp(146px,29vh,248px));margin:0 auto 10px;box-shadow:none;pointer-events:none}
@media (max-height:640px) and (min-width:821px){.gate-map.route-chart{width:136px;margin-bottom:5px}}
.gate-clock{font-variant-numeric:tabular-nums;font-weight:750;margin-top:10px}
dialog.gate-sheet{position:fixed;inset:0;margin:auto;width:min(560px,94vw);max-height:85dvh;overflow:auto;padding:24px;border:1px solid var(--line);border-radius:24px;color:var(--ink);background:var(--panel)}
.gate-sheet:not([open]){display:none}
.gate-sheet::backdrop{background:#16161d77;backdrop-filter:blur(6px)}
.gate-close{margin-left:auto;display:flex;padding:10px}
</style>
