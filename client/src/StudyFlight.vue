<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plane, ArrowRight, Users, Clock3, Ticket, RefreshCw, CalendarDays, LogOut, ChevronRight, ChevronDown, Bell, CircleX } from 'lucide-vue-next'
import { api, ApiError } from './api'
import {seatProblem,transient} from './seatSync'
import { useStudio } from './store'
import { flightTime, type FlightRoute } from './components/destinations'
import { change, dateText, departureText, explain, path, phaseText, type Party } from './studyFlights'
import {guestRoom} from './guest'
import RouteMap from './RouteMap.vue'
import TransferSheet from './TransferSheet.vue'
import {enter,handOff,type PriorStudy} from './studyFlights'
import {portrait} from './break/games'
import {invite as inviteFriends} from './social'
import StudyShare from './StudyShare.vue'
import StudyPeople from './StudyPeople.vue'
import StudyPush from './StudyPush.vue'
import FlightModes from './FlightModes.vue'
import DeparturePicker from './DeparturePicker.vue'
import {instant,wall,nextSlot,countdown as durationClock} from './departure'
import './study-flights.css'
import './booking.css'

type Booking=Pick<Party,'id'|'name'|'zone'|'departure'|'arrival'|'phase'|'count'|'capacity'|'host'>&{destination:string;origin:string;airport:string}

const route=useRoute(),router=useRouter(),store=useStudio()
const id=computed(()=>String(route.params.id||''))
const invitation=computed(()=>String(route.query.invite||''))
const auth=computed(()=>({path:'/auth',query:{next:route.fullPath}}))
const room=ref<Party>(),routes=ref<FlightRoute[]>([]),mine=ref<Booking[]>([])
const name=ref(''),routeId=ref(''),capacity=ref(4),busy=ref(false),error=ref(''),edit=ref(false),confirm=ref('')
const selected=computed(()=>routes.value.find(r=>r.id===routeId.value))
const zone=ref(Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Seoul')
const zones=[...new Set(['Asia/Seoul',zone.value,'UTC',...(Intl.supportedValuesOf?.('timeZone')||[])])]
const local=ref(''),target=ref(0),part=ref(0),manual=ref(false)
const now=ref(0),horizon=ref(366*86400000)
let sampled=0,received=0
function sync(serverMs:number){
  now.value=sampled=serverMs
  received=performance.now()
}
function updateTime(){
  if(!sampled)return
  now.value=sampled+Math.floor(performance.now()-received)
  if(!id.value&&!manual.value&&!valid.value)local.value=nextSlot(now.value,zone.value)
}
const clock=window.setInterval(updateTime,500)
const localMs=computed(()=>instant(local.value,zone.value))
const valid=computed(()=>Number.isFinite(localMs.value)&&localMs.value>now.value&&localMs.value<=now.value+horizon.value)
const remaining=computed(()=>Math.max(0,Math.ceil(((room.value?.departure||0)-now.value)/1000)))
const countdown=computed(()=>durationClock(remaining.value*1000))
function isUpcoming(r:Booking){return r.phase!=='CANCELLED'&&r.phase!=='ARRIVED'&&r.arrival>now.value}
const upcoming=computed(()=>mine.value.filter(isUpcoming))
const history=computed(()=>mine.value.filter(r=>!isUpcoming(r)))
const stages=['노선과 집중','출발 일시','탑승 인원','친구 초대']
const stage=computed(()=>!id.value?part.value:3)
const actualTarget=computed(()=>target.value||selected.value?.durationMinutes||0)
function pick(value:string){
  manual.value=true;local.value=value
}
function changeZone(value:string){
  const previous=localMs.value
  zone.value=value
  if(Number.isFinite(previous))local.value=wall(previous,value)
}
async function loadBoard(token:number){
  const [clock,bookings]=await Promise.all([
    api<{serverMs:number;horizonMs:number}>('/study-flights/clock').then(data=>({...data,at:performance.now()})),
    store.me?api<Booking[]>('/study-flights'):Promise.resolve([])])
  if(token!==epoch||id.value)return
  horizon.value=clock.horizonMs
  sync(clock.serverMs+Math.floor(performance.now()-clock.at))
  mine.value=bookings
  updateTime()
}
let checking=false
async function recheck(){
  if(document.hidden||checking||busy.value||prior.value)return
  checking=true
  try{
    if(id.value)await refresh()
    else await loadBoard(epoch)
  }catch{ /* keep the monotonic clock until the next successful sample */ }
  finally{checking=false}
}
const recheckBoard=window.setInterval(()=>{if(!id.value)void recheck()},30000)
document.addEventListener('visibilitychange',recheck)

const accepting=computed(()=>room.value && ['SCHEDULED','FLYING'].includes(room.value.phase) && room.value.serverMs<=room.value.cutoff)
const live=computed(()=>room.value && ['SCHEDULED','FLYING'].includes(room.value.phase))
let epoch=0,timer=0
const note=ref(''),saved=ref(''),pendingKey=()=> '0km.study.pending.'+store.me?.id
type Request={name:string;routeId:string;routeVersion:string;capacity:number;local:string;zone:string;targetMinutes?:number}
function pending():{key:string;body:Request}|null{
  try{return JSON.parse(sessionStorage.getItem(pendingKey())||'null')}catch{return null}
}
function adopt(r:Party){
  sync(r.serverMs)
  room.value=r
  if(r.mine?.journeyId && r.journeyState==='ACTIVE')void router.replace('/flight')
}
const fault=ref<{message:string;details:string;id?:string;login:boolean}>()
const copyState=ref('')
const full=computed(()=>room.value?.admission==='FULL'&&!room.value.mine)
const continuation=computed(()=>{
  const r=room.value
  if(r?.mine?.journeyId)return '비행 이어하기'
  if(r?.mine?.readyMs)return '대기 라운지로 돌아가기'
  if(r?.mine?.ticket)return '대기 라운지 입장하기'
  return r?.people?.some(p=>p.mine&&p.candidate)?'좌석 선택 이어하기':'내 좌석 선택하기'
})
const readRoom=()=>api<Party>(path(id.value)+(invitation.value?'?invite='+encodeURIComponent(invitation.value):''),'GET',undefined,undefined,8000)
function showFailure(e:unknown,action='enter'){
  const err=e instanceof ApiError?e:undefined
  const login=err?.status===401||err?.code==='ACCOUNT_CHANGED'
  const diagnostic=seatProblem(e,'read')
  const known=['INVITE_EXPIRED','ROOM_CANCELLED','ALREADY_LEFT','COUNTING_DOWN','ALREADY_DEPARTED','INVITE_CLOSED','DEVICE_MOVED','VERSION_CONFLICT']
  const message=login?'로그인 상태를 다시 확인해 주세요.':err?.code==='INVITE_INVALID'?'초대장이 만료되었어요.':
    err&&known.includes(err.code)?explain(err):err?.code==='ROOM_FULL'&&full.value?'현재 모든 자리가 찼어요.':
    err?.code==='CSRF_STALE'?'로그인 연결이 바뀌었어요. 다시 시도해 주세요.':
    transient(e)?'서버 연결이 지연되고 있어요. 연결을 확인한 뒤 다시 시도해 주세요.':'비행에 참여하지 못했어요. 잠시 후 다시 시도해 주세요.'
  fault.value={message,login,id:diagnostic.id,details:diagnostic.details.replace(' · read · ',' · '+action+' · ')
    .replace('REQUEST_FAILED',err&&[...known,'ROOM_FULL','AUTH_REQUIRED','INVITE_INVALID'].includes(err.code)?err.code:'REQUEST_FAILED')}
  copyState.value=''
}
async function copyFailure(){
  if(!fault.value)return
  try{await navigator.clipboard.writeText(fault.value.details);copyState.value='복사했어요.'}
  catch{copyState.value=fault.value.details}
}
async function refresh(init=false){
  if(id.value&&(busy.value||prior.value||fault.value))return
  const token=++epoch
  clearTimeout(timer)
  try{
    if(!id.value){
      if(!init)return
      const [list]=await Promise.all([api<FlightRoute[]>('/routes'),loadBoard(token)])
      if(token!==epoch)return
      routes.value=list
      if(!selected.value)routeId.value=list[0]?.id||''
      const last=store.me&&pending()?.body
      if(last){
        manual.value=true;target.value=last.targetMinutes||0
        name.value=last.name;routeId.value=last.routeId;capacity.value=last.capacity
        local.value=last.local;zone.value=last.zone
        note.value='이전에 저장 확인이 끝나지 않았어요. 같은 내용으로 다시 누르면 같은 예약을 확인합니다.'
      }
      return
    }
    if(store.identity==='loading')await store.init()
    if(token!==epoch)return
    const r=await readRoom()
    if(token!==epoch)return
    adopt(r);error.value=''
    if(init && route.query.action==='accept' && store.me && !r.mine && /^(direct|listing)-/.test(invitation.value)){void join();return}
    if(init&&r.host&&route.query.friend)inviteFriends('FLIGHT',r.id,String(route.query.friend))
    if(init&&r.mine&&!r.mine.journeyId&&(invitation.value||['join','enter'].includes(String(route.query.action)))&&live.value){
      await nextTick()
      if(token===epoch)void join()
      return
    }
    if(init&&r.mine&&route.query.action){
      const action=route.query.action
      if(r.host&&r.phase==='SCHEDULED'){
        if(action==='edit')startEdit()
        if(action==='cancel')confirm.value='cancel'
      }
      await nextTick()
      document.querySelector(action==='invite'?'.sf-share':action==='edit'?'.sf-pass form':'.sf-pass .sf-actions:last-child')?.scrollIntoView({block:'center'})
    }
  }catch(e){if(token===epoch){if(id.value)showFailure(e,'read');else error.value=explain(e)}}
  finally{
    if(token===epoch&&id.value&&!fault.value)timer=window.setTimeout(()=>refresh(),4000)
  }
}
const prior=ref<PriorStudy>(),handover=ref(''),inApp=/KAKAOTALK/i.test(navigator.userAgent)
const copyHelp=ref('')
async function copyOriginal(){
  const link=invitation.value?location.origin+'/api/v1/study-invites/'+invitation.value:location.origin+'/join'
  try{await navigator.clipboard.writeText(link);copyHelp.value='복사했어요. Chrome 또는 Safari 주소창에 붙여 넣어 주세요.'}
  catch{copyHelp.value=link}
}
async function join(close=false){
  if(busy.value||!room.value)return
  const token=++epoch
  clearTimeout(timer)
  busy.value=true;error.value=''
  try{
    const before=room.value
    const result=await enter(before,invitation.value,prior.value,close).catch(async e=>{
      if(!transient(e)&&!(e instanceof ApiError&&e.code==='ROOM_FULL'))throw e
      const state=await readRoom().catch(()=>null)
      if(token!==epoch||!state||state.id!==before.id)throw e
      room.value=state
      if(!state.mine||state.revision!==before.revision)throw e
      if(!before.mine)return {room:state,conflict:undefined}
      // A returning passenger can lose the re-entry reply after a network change.
      // Verify the device again. Do not replay a previous transfer confirmation.
      if(transient(e)&&!close&&!prior.value)return enter(state,invitation.value)
      throw e
    })
    if(token!==epoch)return
    if(result.conflict){
      handover.value=prior.value?'상태가 바뀌었어요. 다시 확인해 주세요.':''
      prior.value=result.conflict
      return
    }
    prior.value=undefined
    const joined=result.room
    if(!joined.mine||joined.id!==before.id)throw Error('membership')
    room.value=joined
    if(close||store.membership||store.journey||store.focus||joined.mine.journeyId)await store.restore()
    if(token!==epoch)return
    if(joined.mine.journeyId){await router.replace('/flight');return}
    handOff(joined)
    const failed=await router.replace({path:'/flight',query:{party:joined.id,lounge:joined.mine.readyMs?'1':undefined}})
    if(failed||router.currentRoute.value.path!=='/flight')throw Error('navigation')
  }catch(e){
    if(token===epoch){showFailure(e);prior.value=undefined}
  }finally{
    if(token===epoch){busy.value=false;if(!prior.value&&!fault.value)timer=window.setTimeout(()=>refresh(),4000)}
  }
}
async function retryJoin(){
  if(busy.value)return
  const token=++epoch
  busy.value=true
  try{
    if(!store.me){location.reload();return}
    const current=await api<{id:string}>('/me','GET',undefined,undefined,6000)
    if(current.id!==store.me.id){location.reload();return}
    const state=await readRoom()
    if(token!==epoch)return
    fault.value=undefined;room.value=state;busy.value=false
    if(state.mine||state.admission==='OPEN')await join()
    else void refresh()
  }catch(e){if(token===epoch)showFailure(e)}
  finally{if(token===epoch)busy.value=false}
}
function dismiss(){
  prior.value=undefined;handover.value=''
  void refresh()
}
watch([id,invitation,()=>store.me?.id],(_,previous)=>{
  fault.value=undefined;prior.value=undefined;handover.value='';busy.value=false; saved.value='';part.value=0;manual.value=false;local.value=''
  mine.value=[];room.value=undefined;error.value='';note.value='';edit.value=false;confirm.value=''
  if(previous?.[2]!==store.me?.id){name.value='';capacity.value=4;target.value=0;routeId.value=''}
  void refresh(true)
},{immediate:true})
// Push shortens the wait when a friend joins or gets ready. The regular refresh
// also covers departures, sleeping phones and unavailable WebSocket networks.
watch(()=>room.value?.mine?id.value:'',(roomId,_,cleanup)=>{
  if(!roomId)return
  let stopped=false,retry=0,socket:WebSocket
  function connect(){
    socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+roomId)
    socket.onmessage=e=>{
      if(e.data==='refresh'&&!busy.value&&!prior.value&&!stopped){
        clearTimeout(timer)
        void refresh()
      }
    }
    socket.onclose=()=>{if(!stopped)retry=window.setTimeout(connect,8000)}
  }
  cleanup(()=>{stopped=true;clearTimeout(retry);socket?.close()})
  connect()
})
onBeforeUnmount(()=>{epoch++;clearTimeout(timer);clearInterval(clock);clearInterval(recheckBoard);document.removeEventListener('visibilitychange',recheck)})
async function act(action:string){
  if(busy.value)return
  const token=++epoch
  clearTimeout(timer);busy.value=true;error.value='';note.value=''
  try {
    if((action==='create'||action==='reschedule')&&!valid.value)throw Error('예약 가능한 출발 시각을 선택해 주세요.')
    const schedule={local:local.value,zone:zone.value}
    if(action==='create' && selected.value){
      const body={...schedule,name:name.value||selected.value.name+'행 스터디 비행',capacity:capacity.value,
        routeId:routeId.value,routeVersion:selected.value.routeVersion,...(target.value?{targetMinutes:target.value}:{})}
      const last=pending(),key=last&&JSON.stringify(last.body)===JSON.stringify(body)?last.key:crypto.randomUUID()
      const storageKey=pendingKey()
      sessionStorage.setItem(storageKey,JSON.stringify({body,key}))
      const result=await api<{id:string}>('/study-flights','POST',body,key)
      if(token!==epoch)return
      if(!result.id)throw Error('저장된 방 번호를 확인하지 못했어요. 같은 내용으로 다시 시도해 주세요.')
      saved.value=result.id
      if(!await router.push({path:path(result.id),query:{friend:route.query.friend}}))sessionStorage.removeItem(storageKey)
    }else if(room.value){
      const r=await change(room.value,action,action==='number'?{previous:room.value.joinCode}:action==='rotate'?{invite:room.value.inviteToken}:schedule)
      if(token!==epoch)return
      if(action==='leave')await router.replace('/study-flights')
      else adopt(r)
      if(action==='number')note.value='참여 코드를 바꿨어요. 이전 코드는 더 이상 사용할 수 없어요.'
      if(action==='rotate')note.value='이전 초대는 닫혔어요. 새 초대장을 공유해 주세요.'
      if(action==='reschedule')note.value='일정을 변경했어요. 친구들에게 새 시간을 알려 주세요.'
      edit.value=false;confirm.value=''
    }
  }catch(e){if(token===epoch)error.value=explain(e)}
  finally{busy.value=false;if(token===epoch&&id.value)timer=window.setTimeout(()=>refresh(),2200)}
}
function startEdit(){
  if(!room.value)return
  confirm.value=''
  zone.value=room.value.zone;local.value=wall(room.value.departure,zone.value,true);edit.value=!edit.value
}
</script>
<template>
  <div :class="id?'wrap':'hero-page'">
    <FlightModes v-if="!id" together/>
    <div class="sf-page" :class="{'sf-new':!id}">
    <RouterLink v-if="id&&!guestRoom" class="sf-back" to="/study-flights">← 내 스터디 비행</RouterLink>
    <section v-if="fault" role="alert" class="sf-error">
      <strong>{{fault.message}}</strong>
      <span v-if="fault.id">오류 확인 번호 {{fault.id}}</span>
      <button :disabled="busy" @click="retryJoin">다시 시도</button>
      <button @click="copyFailure">오류 정보 복사</button>
      <a v-if="fault.login" :href="router.resolve(auth).href" @click.prevent="store.clearAccount();router.replace(auth)">다시 로그인</a>
      <small role="status">{{copyState}}</small>
    </section>
    <p v-if="error" role="alert" class="sf-error">{{error}}
      <RouterLink v-if="!store.me" :to="auth">로그인</RouterLink>
      <RouterLink v-else to="/journal">내 기록</RouterLink>
    </p>
    <p v-if="note" role="status" class="sf-note">{{note}}</p>
    <RouterLink v-if="saved" :to="path(saved)" class="sf-primary">저장한 대기실 열기 →</RouterLink>
    <ol v-if="(!id&&store.me)||(room?.mine&&room.phase==='SCHEDULED'&&!guestRoom)" class="sf-steps" aria-label="스터디 비행 예약 단계">
      <li v-for="(title,i) in stages" :key="title" :aria-current="i===stage?'step':undefined" :class="{past:i<stage}">
        <span>{{i+1}}</span>{{title}}
      </li>
    </ol>
    <div v-if="!id" class="sf-grid sf-planner">
      <section class="sf-sheet">
        <h2>함께 떠나는 공부</h2>
        <p v-if="route.query.friend">방을 만든 뒤 선택한 여행 친구에게 초대를 보낼 수 있어요.</p>
        <form v-if="store.me" @submit.prevent="act('create')">
          <div class="sf-group" @focusin="part=0">
            <label>목적지
              <select required v-model="routeId" @change="target=0">
                <option v-for="r in routes" :key="r.id" :value="r.id">{{r.name}} · {{r.origin}} → {{r.arrivalAirport}} · {{flightTime(r.durationMinutes)}}</option>
              </select>
            </label>
            <label>집중 시간
              <select v-model="target">
                <option :value="0">비행 내내{{selected?' · '+flightTime(selected.durationMinutes):''}}</option>
                <option v-for="m in [15,30,45,60,90,120,180,240,300,360].filter(m=>m<(selected?.durationMinutes||0))" :key="m" :value="m">{{flightTime(m)}}</option>
              </select>
            </label>
          </div>
          <div class="sf-group" @focusin="part=1">
            <div class="sf-date-heading"><strong>출발 일시</strong><label><select aria-label="출발 기준 시간대" :value="zone" @change="changeZone(($event.target as HTMLSelectElement).value)"><option v-for="z in zones" :key="z">{{z}}</option></select></label></div>
            <DeparturePicker v-if="now" :now="now" :horizon="horizon" :zone="zone" :local="local" @pick="pick"/>
            <small v-else>서버 시각을 확인하고 있어요.</small>
          </div>
          <div class="sf-group" @focusin="part=2">
            <div class="sf-cap">
              <div><label for="passengers">탑승 인원</label><small>방장 포함 2~30명</small></div>
              <div class="sf-counter">
                <button type="button" :disabled="capacity<=2" aria-label="한 명 줄이기" @click="capacity--">−</button>
                <input id="passengers" required type="number" min="2" max="30" step="1" v-model.number="capacity">
                <button type="button" :disabled="capacity>=30" aria-label="한 명 늘리기" @click="capacity++">+</button>
              </div>
            </div>
            <label>방 이름<input v-model.trim="name" maxlength="60" :placeholder="(selected?.name||'오늘')+'행 스터디 비행'"></label>
          </div>
          <button class="sf-primary" :disabled="busy||!selected||!valid||!!saved">{{busy?'대기실을 준비하고 있어요':'비행방 만들기'}} <ArrowRight :size="17"/></button>
        </form>
        <template v-else>
          <p>출발 시간을 정하고 친구에게 탑승권을 보내세요.</p>
          <RouterLink class="sf-primary" :to="auth">로그인하고 비행 예약하기</RouterLink>
        </template>
      </section>
      <aside class="sf-upcoming">
        <div v-if="store.me&&selected&&valid" class="sf-summary">
          <p class="sf-label"><Ticket :size="17"/> 탑승권 미리보기</p>
          <div class="sf-route"><b>{{selected.origin}}</b><span></span><Plane :size="22"/><span></span><b>{{selected.arrivalAirport}}</b></div>
          <strong>{{selected.name}}행 · {{flightTime(actualTarget)}} 집중</strong>
          <small>{{dateText(localMs,zone)}}</small>
          <div class="sf-perf"></div>
          <span>비행방을 만들면 카카오톡이나 링크로 초대할 수 있어요.</span>
        </div>
        <section class="sf-sheet">
          <h2>내 탑승권</h2>
          <p v-if="!upcoming.length">참여 예정인 비행이 여기에 표시됩니다.</p>
          <article v-for="r in upcoming" :key="r.id" class="sf-booking">
            <small>{{r.destination}}행 · {{r.origin}} → {{r.airport}} · {{r.count}} / {{r.capacity}}명</small>
            <strong>{{r.name}}</strong>
            <small>{{dateText(r.departure,r.zone)}}</small>
            <b class="sf-eta">{{r.departure>now?'출발까지 '+durationClock(r.departure-now):'비행 중'}}</b>
            <div class="sf-actions">
              <RouterLink class="sf-primary" :to="{path:path(r.id),query:{action:'enter'}}">비행으로 돌아가기 <ChevronRight :size="16"/></RouterLink>
              <RouterLink v-if="now<r.departure+300000" :to="{path:path(r.id),query:{action:'invite'}}">초대하기</RouterLink>
              <template v-if="r.host&&now<r.departure">
                <RouterLink :to="{path:path(r.id),query:{action:'edit'}}">예약 변경</RouterLink>
                <RouterLink :to="{path:path(r.id),query:{action:'cancel'}}">예약 취소</RouterLink>
              </template>
            </div>
          </article>
          <details v-if="history.length" class="sf-tools">
            <summary>지난 비행과 취소 내역</summary>
            <RouterLink v-for="r in history" :key="r.id" class="sf-booking" :to="path(r.id)">
              <strong>{{r.name}}</strong><small>{{phaseText[r.phase]}} · {{dateText(r.departure,r.zone)}}</small>
            </RouterLink>
          </details>
        </section>
      </aside>
    </div>

    <div v-else-if="room" class="sf-grid sf-lobby" :class="{'sf-boarding':!room.mine}">
      <TransferSheet v-if="prior" :key="prior.stamp" :previous="prior" :room="room" :note="handover" :busy="busy" @confirm="join" @cancel="dismiss"/>
      <div v-if="!room.mine" class="sf-window">
        <div><span>0km &nbsp; / &nbsp; STUDY AIRWAYS</span>
          <strong>{{room.route.name}}행 초대장</strong></div>
        <RouteMap v-if="room.route.arrivalAirportInfo" class="journey-map" :route="room.route" preview
          :origin="room.route.origin" :arrival="room.route.arrivalAirport" :progress="1" :expanded="false"/>
      </div>
      <section class="sf-sheet sf-pass">
        <div class="sf-headline">
          <p class="sf-label"><Plane :size="17"/> 0km &nbsp; / &nbsp; {{room.mine?'STUDY FLIGHT':'INVITATION'}}</p>
          <span class="sf-phase" :class="{'sf-live':live}">{{phaseText[room.phase]}}</span>
        </div>
        <h1>{{room.name}}</h1>
        <div class="sf-route"><b>{{room.route.origin}}</b><span></span><Plane :size="22"/><span></span><b>{{room.route.arrivalAirport}}</b></div>
        <p class="sf-stops">{{room.route.origin==='GMP'?'서울 김포':room.route.origin==='ICN'?'인천':room.route.originAirportInfo?.name||room.route.origin}} 출발 · {{room.route.name}} 도착 · {{flightTime(room.route.durationMinutes)}}<span v-if="room.route.studyTargetMinutes"> · {{flightTime(room.route.studyTargetMinutes)}} 집중</span></p>
        <div class="sf-itinerary">
          <div class="sf-schedule">
            <span><CalendarDays aria-hidden="true"/>예정 출발</span>
            <time :datetime="new Date(room.departure).toISOString()">{{departureText(room.departure,room.zone)}}</time>
            <small>{{room.zone}}</small>
          </div>
          <div v-if="remaining>0 && live" class="sf-clock">
            <span><Clock3 aria-hidden="true"/>출발까지</span>
            <b role="timer">{{countdown}}</b>
          </div>
          <div class="sf-capacity">
            <span><Users aria-hidden="true"/>참여 인원</span>
            <b>{{room.count}} / {{room.capacity}}명</b>
          </div>
        </div>
        <template v-if="room.mine && live">
          <StudyShare v-if="accepting" @rotate="confirm='number'" :key="room.id+'-'+room.revision+room.inviteToken+room.joinCode" :room="room"/>
          <details v-if="!guestRoom&&room.phase==='SCHEDULED'" class="sf-tools sf-fold">
            <summary><Bell aria-hidden="true"/>출발 10분 전 알림<ChevronDown aria-hidden="true"/></summary>
            <div><StudyPush/></div>
          </details>
        </template>
        <template v-if="room.host && room.phase==='SCHEDULED'">
          <div class="sf-actions sf-manage" role="group" aria-label="예약 관리">
            <button :disabled="busy" :aria-expanded="edit" @click="startEdit"><CalendarDays aria-hidden="true"/>일정 변경</button>
            <button :disabled="busy" @click="edit=false;confirm='rotate'"><RefreshCw aria-hidden="true"/>초대 링크 재발급</button>
            <button :disabled="busy" class="sf-danger" @click="edit=false;confirm='cancel'"><CircleX aria-hidden="true"/>비행 취소</button>
          </div>
          <form v-if="edit" @submit.prevent="act('reschedule')">
            <strong>새 출발 시각</strong>
            <DeparturePicker :now="now" :horizon="horizon" :local="local" :zone="zone" @pick="pick"/>
            <label>시간대<select :value="zone" @change="changeZone(($event.target as HTMLSelectElement).value)"><option v-for="z in zones" :key="z">{{z}}</option></select></label>
            <small>일정을 바꾸면 모두 좌석을 다시 선택하고 탑승권을 찢어야 해요. 기존 알림은 취소됩니다. 캘린더에 저장한 일정은 다시 추가해 주세요.</small>
            <button class="sf-primary" :disabled="busy||!valid||(localMs===room.departure&&zone===room.zone)">일정 변경 확정</button>
          </form>
        </template>
        <small v-if="confirm==='number'">이전 6자리 코드는 즉시 만료돼요. 기존 링크와 예약은 유지됩니다.</small>
        <small v-if="confirm==='rotate'">이전 초대 링크와 코드, QR이 즉시 만료됩니다. 이미 참가한 사람과 예약은 유지됩니다.</small>
        <div v-if="confirm && confirm!=='leave'" class="sf-actions"><button :disabled="busy" @click="act(confirm)">{{confirm==='cancel'?'모두의 비행 취소 확정':confirm==='number'?'새 코드 발급 확정':'새 링크 발급 확정'}}</button><button @click="confirm=''">돌아가기</button></div>
      </section>
      <section class="sf-sheet">
        <p class="sf-label"><Users :size="17"/> TRAVEL TOGETHER</p>
        <template v-if="!room.mine">
          <div v-if="room.crew?.length" class="sf-companions">
            <img v-for="(person,i) in room.crew" :key="i" :src="portrait(person.kind)" :alt="person.nickname||'동행'">
          </div>
          <h2>{{room.crew?.[0]?.nickname?room.crew[0].nickname+'님의 초대':'스터디 비행 초대장'}}</h2>
          <p>{{room.phase==='FLYING'?'지금 합류하면 현재 비행 시점부터 함께해요.':'같은 비행기에서 함께 집중해요.'}} 참여하면 동행에게 닉네임과 준비 상태가 보여요.</p>
          <p v-if="room.admission==='ENDED'">종료된 비행입니다.</p>
          <RouterLink v-else-if="!store.me" class="sf-primary" :to="auth">로그인하고 참여하기</RouterLink>
          <p v-else-if="!accepting">출발 후 신규 탑승 시간이 지났어요.</p>
          <p v-else-if="room.admission==='COUNTING_DOWN'">출발 준비 중이에요. 잠시 후 다시 확인해 주세요.</p>
          <p v-else-if="full">현재 모든 자리가 찼어요.</p>
          <button v-else-if="!fault" class="sf-primary" :disabled="busy" @click="join()">{{busy?'참여 정보를 확인하고 있어요…':'함께 비행하기'}}</button>
          <p v-if="inApp">로그인이 어렵다면 외부 브라우저에서 {{invitation?'초대 링크를 열어':'참여 코드를 다시 입력해'}} 주세요. <button @click="copyOriginal">주소 복사</button><small role="status">{{copyHelp}}</small></p>
          <small>초대 수락 후 내 좌석을 고르면 개인 탑승권이 발급됩니다. 새 탑승은 출발 후 5분까지 가능해요.</small>
        </template>
        <template v-else>
          <h2>{{room.phase==='ARRIVED'?'도착 요약':'탑승 대기실'}}</h2>
          <p v-if="room.focusedSeconds!=null">이번 비행에서 {{Math.floor(room.focusedSeconds/60)}}분 {{room.focusedSeconds%60}}초 집중했어요. <RouterLink to="/journal">내 공부 기록</RouterLink></p>
          <p v-if="room.journeyState==='CANCELLED'">내 비행을 종료했어요.</p>
          <template v-else-if="live">
            <div v-if="room.mine.seat" class="sf-personal"><Ticket :size="23"/><span>내 탑승권 · {{store.me?.nickname}}</span><strong>{{room.mine.seat}}</strong></div>
            <p v-if="room.mine.readyMs">준비 완료 · 라운지로 돌아가 출발을 기다려 주세요.</p>
            <p v-else-if="accepting">좌석을 고르고 탑승권을 찢으면 준비가 끝나요. 진행 중인 공부가 있다면 이동 전에 확인할 수 있어요.</p>
            <p v-else>늦은 탑승 시간이 지났습니다.</p>
            <button v-if="!fault&&(accepting||room.mine.readyMs)" class="sf-primary" :disabled="busy" @click="join()">{{busy?'참여 정보를 확인하고 있어요…':continuation}} <ArrowRight :size="17"/></button>
            <button v-if="room.mine.readyMs&&room.phase==='SCHEDULED'" :disabled="busy" @click="act('unready')">준비 취소 · 좌석 풀기</button>
            <small>새 탑승은 출발 후 5분까지 가능해요. 준비를 마친 분은 도착 전까지 다시 입장할 수 있습니다. 집중은 실제 탑승 때 시작해요.</small>
          </template>
          <RouterLink v-if="live && accepting && !room.mine.journeyId && !room.mine.readyMs" class="sf-primary" :to="{path:'/flight',query:{party:room.id,lounge:'1'}}"><Users :size="16"/> 탑승 라운지 · 함께 대기</RouterLink>
          <StudyPeople :room="room"/>
          <template v-if="live && !room.mine.journeyId">
            <div v-if="confirm==='leave'" class="sf-actions"><button :disabled="busy" @click="act('leave')">예약 해제하고 나가기</button><button @click="confirm=''">돌아가기</button></div>
            <button v-else class="sf-exit" @click="edit=false;confirm='leave'"><LogOut :size="16"/>방 나가기</button>
            <small v-if="room.host">남은 동행에게 방장을 넘깁니다. 마지막 사람이 나가면 방이 닫힙니다.</small>
          </template>
        </template>
      </section>
    </div>
    <p v-else-if="!error&&!fault" role="status">탑승권을 확인하고 있어요.</p>
    </div>
  </div>
</template>

<style scoped>
.sf-boarding{row-gap:18px}
.sf-window{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:.6rem;min-height:clamp(150px,18vw,245px);padding:clamp(20px,3vw,36px);border-radius:24px;background:linear-gradient(80deg,#1a1925cd,transparent 85%),url('/media/apron-2172.webp') center 52%/cover;color:#fff8ef}
.sf-window span{font-size:.73rem;letter-spacing:.15em;font-weight:750}
.sf-window .journey-map{width:clamp(116px,28%,282px);pointer-events:none;flex:none;margin:0}
.sf-window strong{display:block;line-height:1.2;margin-top:9px;font-size:clamp(1.75rem,3vw,2.8rem);letter-spacing:-.04em}
.sf-companions{display:flex;flex-wrap:wrap;margin:0 0 1rem 8px}
.sf-companions img{width:68px;height:68px;object-fit:cover;margin-left:-8px;border-radius:50%;border:2px solid var(--paper);background:#ffe2ce}
@media(max-width:680px){.sf-boarding .sf-sheet{padding:18px}.sf-boarding .sf-label{margin-bottom:12px}.sf-window{min-height:125px;padding:16px}.sf-window span{font-size:9px}.sf-window strong{font-size:1.42rem}}
</style>
