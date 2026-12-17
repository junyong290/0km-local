<script setup lang="ts">
import {computed,defineAsyncComponent,nextTick,onMounted,onBeforeUnmount,ref,watch,shallowRef} from 'vue'
import {Bell,UsersRound,Plane,X,UserPlus,CheckCheck,Ellipsis,Coffee} from 'lucide-vue-next'
import {useRoute,useRouter} from 'vue-router'
import {api,ApiError,errorText} from './api'
import {portrait} from './break/games'
import {useStudio} from './store'
import TravelerLink from './Traveler.vue'
import {type Notice,type Traveler,type Trip,picker,profile,invite,traveler,panel,ago,label,statusText,span,when,visible} from './social'
const props=defineProps<{uid:string;header:boolean}>()
const store=useStudio(),router=useRouter(),route=useRoute()
const users=ref<Traveler[]>([]),items=ref<Notice[]>([]),unread=ref(0),onlyNew=ref(false),latest=ref(0),more=ref(false)
const now=ref(Date.now()),busy=ref(false),error=ref(''),message=ref(''),search=ref(''),toast=ref<Notice>()
const person=ref<Traveler>(),look=ref<string[]>([]),selected=ref<string[]>([]),trip=ref<Trip>(),bookings=ref<Trip[]>([])
const overlay=ref<HTMLDialogElement>(),mini=ref<HTMLElement>(),drop=ref<HTMLElement>()
const StoryReader=defineAsyncComponent(()=>import('./Community.vue'))
const reading=ref<{post:string;comment?:string}>(),reader=ref<HTMLDialogElement>()
const surface=shallowRef<Element>(document.fullscreenElement||document.body)
function fullscreen(){
  if(profile.value)profile.value=undefined
  surface.value=document.fullscreenElement||document.body
}
const miniRoot=shallowRef<Element>(document.body)
const place=ref({left:'0px',top:'0px'})
const friends=computed(()=>users.value.filter(u=>u.relation==='FRIEND'))
const matches=(u:Traveler)=>u.nickname.toLowerCase().includes(search.value.trim().toLowerCase())
const sections=computed(()=>[
  {name:'받은 친구 요청',rows:users.value.filter(u=>u.relation==='RECEIVED')},
  {name:'접속 중',rows:friends.value.filter(u=>u.activity&&u.activity!=='오프라인')},
  {name:'친구 목록',rows:friends.value.filter(u=>!u.activity)},
  {name:'오프라인',rows:friends.value.filter(u=>u.activity==='오프라인')},
  {name:'보낸 요청',rows:users.value.filter(u=>u.relation==='SENT')},
  {name:'차단한 사용자',rows:users.value.filter(u=>u.relation==='BLOCKED')}
].map(s=>({...s,rows:s.rows.filter(matches)})).filter(s=>s.rows.length))
let stopped=false,ws:WebSocket|undefined,timer=0,retry=0,seq=0,cardSeq=0,hide=0,initial=true
function hint(msg:string){message.value=msg;clearTimeout(hide);hide=window.setTimeout(()=>{message.value='';toast.value=undefined},4600)}
function close(){
  if(profile.value){const src=profile.value.source;profile.value=undefined;src?.focus?.({preventScroll:true})}
  else if(picker.value)picker.value=undefined
  else panel.value=undefined
  error.value=''
}
function outside(e:Event){
  if(!(e.target instanceof Element)||e.target.closest('.travel-layer,#travel-tools,.traveler-link'))return
  if(profile.value||panel.value)close()
}
function key(e:KeyboardEvent){
  if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229&&(profile.value||panel.value||picker.value)){
    e.preventDefault();e.stopPropagation();close()
  }
}
type Inbox={items:Notice[];latest:number;unread:number}
async function sync(older=false){
  const n=++seq
  try{
    const [data,list]=await Promise.all([
      api<Inbox>('/me/notices?unread='+onlyNew.value+(older?'&before='+items.value.at(-1)?.id:'')),
      api<Traveler[]>('/me/friends')])
    if(stopped||n!==seq)return
    users.value=list
    if(!older){
      const fresh=data.items.find(x=>x.id>latest.value&&!x.seen&&['REQUEST','SPACE','FLIGHT'].includes(x.kind))
      if(!initial&&fresh&&!panel.value&&!picker.value&&!profile.value&&props.header&&!store.journey&&!store.focus&&!store.membership&&!document.fullscreenElement&&!document.hidden&&!route.query.party){
        toast.value=fresh;hint('')
      }
      initial=false
      const ids=new Set(data.items.map(x=>x.id))
      items.value=[...data.items,...(panel.value==='notices'&&items.value.length>20?items.value.filter(x=>!ids.has(x.id)&&x.id<(data.items.at(-1)?.id??0)):[])]
    }else items.value.push(...data.items)
    more.value=data.items.length===20;latest.value=data.latest;unread.value=data.unread
    if(profile.value)void loadCard()
  }catch{if(panel.value)error.value='목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'}
}
async function beat(){
  try{const result=await api<{visible:boolean}>('/me/presence','POST',{});if(!stopped)visible.value=result.visible}catch{}
}
function connect(){
  if(stopped)return
  ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/inbox')
  ws.onmessage=()=>void sync()
  ws.onclose=()=>{if(!stopped)retry=window.setTimeout(connect,4000)}
}
function resume(){if(!document.hidden){void sync();void beat()}}
onMounted(()=>{
  connect();void sync();void beat()
  let ticks=0
  timer=window.setInterval(()=>{
    now.value=Date.now()
    if(++ticks%6===0)void beat()
    if(panel.value||ticks%6===0||ws?.readyState!==WebSocket.OPEN)void sync()
  },5000)
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true)
  document.addEventListener('visibilitychange',resume)
  document.addEventListener('fullscreenchange',fullscreen)
})
onBeforeUnmount(()=>{
  stopped=true;clearInterval(timer);clearTimeout(retry);clearTimeout(hide);ws?.close()
  document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true)
  document.removeEventListener('visibilitychange',resume)
  document.removeEventListener('fullscreenchange',fullscreen)
  panel.value=profile.value=picker.value=undefined;visible.value=false
})
watch(()=>route.fullPath,()=>{reader.value?.close();reading.value=undefined;profile.value=picker.value=panel.value=undefined;error.value='';toast.value=undefined},{flush:'sync'})
watch(panel,async p=>{
  search.value='';error.value='';toast.value=undefined;profile.value=undefined;onlyNew.value=false
  if(p){void sync();await nextTick();drop.value?.focus({preventScroll:true})}
})
watch(onlyNew,()=>{items.value=[];void sync()})
watch(profile,async val=>{
  cardSeq++;person.value=undefined;look.value=[];error.value='';bookings.value=[]
  if(!val){miniRoot.value=document.body;return}
  miniRoot.value=val.source?.closest("dialog[open]")||document.fullscreenElement||document.body
  place.value={left:Math.max(10,Math.min(innerWidth-324,val.anchor.left))+'px',top:Math.max(10,Math.min(innerHeight-380,val.anchor.bottom+8))+'px'}
  void loadCard()
  await nextTick();mini.value?.focus({preventScroll:true})
})
async function loadCard(){
  const card=profile.value,n=++cardSeq
  if(!card)return
  try{
    const user=await api<Traveler>('/me/friends/'+card.id+(card.flight?'?flight='+card.flight:''))
    if(n!==cardSeq||stopped)return
    person.value=user
    if(user.outfit){
      const outfit=JSON.parse(user.outfit)
      const {pieces,preview}=await import('./fashion')
      if(n===cardSeq)look.value=[outfit.top,outfit.bottom,outfit.foot].filter(id=>id&&id!=='none').map(id=>pieces[id]?preview(id):'/models/atelier/thumb-'+id+'.webp')
    }
  }catch{if(n===cardSeq)error.value='지금은 이 프로필을 열 수 없어요.'}
}
async function run(task:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value=''
  try{await task()}catch(e){
    error.value=e instanceof ApiError && e.status===429?'잠시 후 다시 요청해 주세요.':e instanceof ApiError && e.code==='ALREADY_INVITED'?'이미 초대했거나 함께하는 여행자예요.':errorText(e)
  }finally{busy.value=false;void sync()}
}
function change(u:Pick<Traveler,'id'|'requestId'>,action:string){
  if(['remove','block'].includes(action)&&!confirm((action==='block'?'이 사용자를 차단':'친구 목록에서 삭제')+'할까요? 대기 중인 초대도 취소됩니다.'))return
  return run(async()=>{
    await api('/me/friends','POST',{id:u.id,requestId:u.requestId,action})
    if(action==='request')hint('친구 요청을 보냈어요.')
    if(action==='accept')hint('여행 친구가 되었어요.')
  })
}
function read(n?:Notice){return api('/me/notices/read','POST',n?{id:n.id}:{through:latest.value})}
function openNotice(n:Notice,e:Event){
  void read(n).then(()=>sync()).catch(()=>error.value='읽음 상태를 저장하지 못했어요.')
  if(['COMMENT','LIKE'].includes(n.kind)){
    if(!n.title){error.value='삭제된 게시글이에요.';return}
    panel.value=undefined
    const query={post:n.target,comment:n.snippet?n.detail:undefined}
    if(store.membership||store.focus||store.journey||route.query.party){
      reading.value=query
      reader.value?.showModal()
    }else void router.push({path:'/community',query})
  }else if(['FRIEND','REQUEST'].includes(n.kind))traveler(n.actor,e)
  else if(n.trip?.status==='OPEN'){
    panel.value=undefined
    const invite='direct-'+n.target
    void router.push(n.kind==='FLIGHT'?{path:'/study-flights/'+n.trip.id,query:{invite}}:
      {path:'/spaces/'+n.trip.slug,query:{offer:invite}})
  }else if(n.phase&&n.phase!=='CANCELLED'){panel.value=undefined;void router.push('/study-flights/'+n.target)}
  else if(n.kind==='VISIT'&&store.membership?.roomId===n.target){panel.value=undefined;void router.push('/rooms/'+store.membership.slug)}
  else if(n.kind==='VISIT'){
    const space=store.spaces.find(x=>x.roomId===n.target)
    if(space){panel.value=undefined;void router.push('/spaces/'+space.slug)}
    else error.value='이미 나온 공간이에요. 공간 탐색에서 다시 입장할 수 있어요.'
  }
}
function offer(n:Notice,accept:boolean){
  return run(async()=>{
    if(!accept){await api('/me/offers/decline','POST',{id:n.target});return}
    if(!n.trip||n.trip.status!=='OPEN')return
    const token='direct-'+n.target
    panel.value=undefined
    await router.push(n.kind==='FLIGHT'?{path:'/study-flights/'+n.trip.id,query:{action:'accept',invite:token}}:
      {path:'/spaces/'+n.trip.slug,query:{action:'accept',offer:token}})
  })
}
function fly(id:string){
  return run(async()=>{
    const rooms=await api<(Trip&{host:boolean;phase:string})[]>('/study-flights')
    const live=rooms.filter(r=>r.phase==='SCHEDULED'&&r.departure>Date.now())
    const owned=live.filter(r=>r.host)
    if(owned.length===1)invite('FLIGHT',owned[0].id,id)
    else if(owned.length)bookings.value=owned
    else if(live.length)error.value='참여 중인 비행은 방장만 직접 초대할 수 있어요.'
    else{profile.value=panel.value=undefined;await router.push({path:'/study-flights',query:{friend:id}})}
  })
}
const reason=(id:string)=>trip.value?.aboard?.includes(id)?'이미 함께해요':trip.value?.sent?.includes(id)?'초대 보냄':''
watch(picker,async v=>{
  selected.value=[];trip.value=undefined;error.value='';search.value=''
  if(!v){overlay.value?.close();return}
  await nextTick();overlay.value?.showModal()
  void sync()
  try{
    const data=await api<Trip>('/me/offers?mode='+v.mode+'&id='+v.id)
    if(picker.value!==v)return
    trip.value=data
    if(v.friend&&!reason(v.friend))selected.value=[v.friend]
  }catch(e){error.value=errorText(e)}
})
function send(){
  return run(async()=>{
    await api('/me/offers','POST',{mode:picker.value?.mode,id:picker.value?.id,friends:selected.value})
    picker.value=undefined;hint('친구의 알림함에 초대장을 보냈어요.')
  })
}
</script>
<template>
  <Teleport v-if="header" to="#travel-tools" defer>
    <button class="hub-icon" aria-label="여행 친구" :aria-expanded="panel==='friends'" @click="panel=panel==='friends'?undefined:'friends'"><UsersRound/></button>
    <button class="hub-icon" :aria-label="'알림 '+unread+'개'" :aria-expanded="panel==='notices'" @click="panel=panel==='notices'?undefined:'notices'"><Bell/><b v-if="unread">{{unread>99?'99+':unread}}</b></button>
  </Teleport>
  <Teleport :to="surface">
    <dialog class="travel-layer story-reader" ref="reader" @close="reading=undefined" @keydown.stop @pointerdown.stop @wheel.stop aria-label="공부 중 이야기 보기">
      <header><h2>여행자들의 이야기</h2><button @click="reader?.close()" aria-label="이야기 닫기"><X/></button></header>
      <StoryReader v-if="reading" :peek="reading" :key="reading.post"/>
    </dialog>
    <section class="travel-layer hub-drop" ref="drop" v-if="panel" tabindex="-1" @keydown.stop>
      <header><h2>{{panel==='friends'?'여행 친구':'알림'}} <em>{{panel==='friends'?friends.length:unread}}</em></h2>
        <button v-if="panel==='notices'&&unread" :disabled="busy" @click="run(async()=>{await read()})"><CheckCheck/>모두 읽음</button>
        <button aria-label="닫기" @click="close"><X/></button>
      </header>
      <p v-if="error&&!profile" role="alert">{{error}}</p>
      <template v-if="panel==='friends'">
        <input type="search" placeholder="닉네임 검색" v-model="search"/>
        <p v-if="!sections.length">{{search?'일치하는 친구가 없어요.':'닉네임이나 아바타를 눌러 여행 친구를 만들어 보세요.'}}</p>
        <template v-for="s in sections" :key="s.name">
          <h4>{{s.name}}</h4>
          <div class="hub-line" v-for="u in s.rows" :key="u.id">
            <TravelerLink :id="u.id" :avatar="u.avatar" :name="u.nickname"><span>{{u.nickname}}<small v-if="u.activity" :class="{online:u.activity!=='오프라인'}">{{u.activity}}</small></span></TravelerLink>
            <button v-if="u.relation==='FRIEND'" aria-label="비행 초대" @click="traveler(u.id,$event);fly(u.id)"><Plane/>비행</button>
            <button v-if="u.relation==='FRIEND'&&store.membership" aria-label="공간 초대" @click="invite('SPACE',store.membership.roomId,u.id)"><Coffee/></button>
            <button v-if="u.relation==='RECEIVED'" class="accent" @click="change(u,'accept')">수락</button>
            <button v-if="u.relation==='RECEIVED'" @click="change(u,'decline')">거절</button>
            <button v-if="u.relation==='SENT'" @click="change(u,'cancel')">요청 취소</button>
            <button v-if="u.relation==='BLOCKED'" @click="change(u,'unblock')">차단 해제</button>
          </div>
        </template>
      </template>
      <template v-else>
        <div class="hub-row"><button :aria-pressed="!onlyNew" @click="onlyNew=false">전체</button><button :aria-pressed="onlyNew" @click="onlyNew=true">읽지 않음</button></div>
        <p v-if="!items.length">{{onlyNew?'모두 읽었어요.':'아직 도착한 알림이 없어요.'}}</p>
        <div v-for="n in items" :key="n.id" class="hub-notice" :class="{fresh:!n.seen}">
          <TravelerLink v-if="n.actor" :id="n.actor" :name="n.nickname" :avatar="n.avatar"><i/></TravelerLink><Plane v-else/>
          <div>
            <button class="hub-text" @click="openNotice(n,$event)">{{n.nickname}}{{label[n.kind]}}
              <small v-if="n.kind==='COMMENT'||n.kind==='LIKE'">{{n.title||'삭제된 글'}} {{n.kind==='COMMENT'?(n.snippet||'삭제된 댓글'):''}}</small>
              <small v-else-if="n.kind==='CHANGE'">{{n.detail.split('|')[0]}} · {{when(Number(n.detail.split('|').at(-1)))}} → {{when(n.departure!)}}</small>
              <small v-else-if="n.kind==='CANCEL'">{{n.detail.split('|').slice(0,-1).join('|')}} · 예약 취소</small>
              <small v-else-if="n.detail">{{n.detail}}</small>
              <small v-if="n.trip?.departure">{{when(n.trip.departure)}} · {{span(n.trip)}} · {{n.trip.count}}/{{n.trip.capacity}}명</small>
              <small>{{ago(n.atMs,now)}}</small>
            </button>
            <div v-if="n.kind==='REQUEST'&&n.pending" class="hub-row">
              <button :disabled="busy" class="accent" @click="change({id:n.actor,requestId:n.target},'accept')">요청 수락</button>
              <button :disabled="busy" @click="change({id:n.actor,requestId:n.target},'decline')">요청 거절</button>
            </div>
            <small v-else-if="n.kind==='REQUEST'">처리된 요청</small>
            <div v-if="n.trip?.status==='OPEN'" class="hub-row">
              <button class="accent" :disabled="busy" @click="offer(n,true)">{{n.kind==='FLIGHT'?'초대 수락':'함께하기'}}</button>
              <button :disabled="busy" @click="offer(n,false)">거절</button>
            </div>
            <small v-else-if="n.offerState">{{statusText[n.trip?.status||n.offerState]}}</small>
          </div>
        </div>
        <button v-if="more" @click="sync(true)">이전 알림 보기</button>
      </template>
    </section>
    <Teleport :to="miniRoot">
    <section tabindex="-1" ref="mini" role="dialog" aria-label="여행자 프로필" class="travel-layer travel-mini" v-if="profile" :style="place" @keydown.stop>
      <header><strong>0km · TRAVELER</strong><button aria-label="닫기" @click="close"><X/></button></header>
      <template v-if="person">
        <div class="hub-line"><img :src="portrait(person.avatar)" alt=""/><div><h2>{{person.nickname}}</h2>
          <small>{{person.relation==='FRIEND'?'여행 친구':'여행자'}} {{person.activity}}</small></div></div>
        <p v-if="person.bio">{{person.bio}}</p>
        <div v-if="look.length" class="hub-look"><img v-for="url in look" :key="url" :src="url" alt="현재 착장"></div>
        <RouterLink v-if="person.relation==='SELF'" to="/avatar-studio" @click="close">내 아바타 관리</RouterLink>
        <button v-if="person.relation==='NONE'" class="accent" :disabled="busy" @click="change(person,'request')"><UserPlus/>친구 추가</button>
        <button v-if="person.relation==='SENT'" @click="change(person,'cancel')">요청 보냄 · 요청 취소</button>
        <button v-if="person.relation==='BLOCKED'" @click="change(person,'unblock')">차단 해제</button>
        <small v-if="person.relation==='UNAVAILABLE'">지금은 요청을 보낼 수 없어요.</small>
        <div v-if="person.relation==='RECEIVED'" class="hub-row"><button class="accent" @click="change(person,'accept')">요청 수락</button><button @click="change(person,'decline')">요청 거절</button></div>
        <template v-if="person.relation==='FRIEND'">
          <button class="accent" @click="fly(person.id)"><Plane/>함께 비행하기</button>
          <button v-if="store.membership" @click="invite('SPACE',store.membership.roomId,person.id)"><Coffee/>공간에 초대하기</button>
          <button v-for="r in bookings" :key="r.id" @click="invite('FLIGHT',r.id,person.id)">{{r.name}} · {{when(r.departure)}}</button>
        </template>
        <details v-if="!['SELF','BLOCKED'].includes(person.relation)"><summary><Ellipsis/> 더보기</summary>
          <button v-if="person.relation==='FRIEND'" @click="change(person,'remove')">친구 삭제</button>
          <button @click="change(person,'block')">사용자 차단</button>
        </details>
      </template>
      <p v-if="error" role="alert">{{error}}</p><p v-else-if="!person">불러오는 중…</p>
    </section>
    </Teleport>
    <dialog class="travel-layer hub-picker" ref="overlay" @cancel.prevent="close" @keydown.stop>
      <header><h2>함께 떠날 친구를 선택하세요</h2><button @click="close" aria-label="닫기"><X/></button></header>
      <p role="alert" v-if="error">{{error}}</p>
      <template v-if="trip?.status==='OPEN'">
        <h3>{{trip.origin?trip.origin+' → '+trip.airport+' · ':''}}{{trip.name}}</h3>
        <p>{{trip.departure?when(trip.departure)+' · '+span(trip)+' · ':''}}{{trip.count}}/{{trip.capacity}}명 · 남은 자리 {{trip.capacity-trip.count}}</p>
        <input v-model="search" type="search" placeholder="닉네임 검색"/>
        <p v-if="!friends.length">다른 여행자의 프로필에서 친구를 추가해 보세요.</p>
        <label class="hub-line" v-for="u in friends.filter(matches)" :key="u.id">
          <img :src="portrait(u.avatar)" alt=""><span>{{u.nickname}}<small>{{reason(u.id)||u.activity}}</small></span>
          <input type="checkbox" v-model="selected" :value="u.id" :disabled="!!reason(u.id)||(!selected.includes(u.id)&&selected.length>=trip.capacity-trip.count)"/>
        </label>
        <button class="accent" :disabled="busy||!selected.length" @click="send">{{busy?'초대 확인 중…':'선택한 친구에게 초대 보내기'}}</button>
      </template>
      <p v-else-if="trip">{{statusText[trip.status]}}</p>
    </dialog>
    <aside class="travel-layer hub-toast" role="status" v-if="message||toast">{{message}}
      <template v-if="toast"><img :src="portrait(toast.avatar)" alt=""/><span>{{toast.nickname}}{{label[toast.kind]}}<small v-if="toast.trip">{{toast.trip.name}} {{toast.trip.departure?' · '+span(toast.trip):''}}</small></span><button @click="panel='notices'">확인하기</button></template>
    </aside>
  </Teleport>
</template>
