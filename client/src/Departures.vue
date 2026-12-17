<script setup lang="ts">
import {ref,watch,onBeforeUnmount,computed} from 'vue'
import {useRouter} from 'vue-router'
import {Plus,Plane,UsersRound,ArrowUpRight,X} from 'lucide-vue-next'
import Traveler from './Traveler.vue'
import {type Trip,statusText,when,span} from './social'
import {portrait} from './break/games'
import {useStudio} from './store'
import {api,errorText} from './api'
import {thumbnail} from './catalog'
import {flightImage} from './coverImages'
type Listing={id:string;owner:string;nickname:string;avatar:string;title:string;intro:string;mode:Trip['mode'];target:string;trip:Trip;crew?:{mine:boolean;host:boolean;avatar:string;id?:string;nickname?:string}[]}
const store=useStudio(),router=useRouter(),rows=ref<Listing[]>([]),choices=ref<{id:string;name:string;mode:string}[]>([])
const dialog=ref<HTMLDialogElement>(),view=ref(''),selected=ref(''),title=ref(''),intro=ref(''),error=ref(''),busy=ref(false),active=ref(false)
const current=computed(()=>rows.value.find(r=>r.id===view.value))
const skies=[flightImage,'/media/apron-1248.webp','/media/daylight-cruise.jpg']
const mine=(row:Listing)=>row.crew?.some(p=>p.mine)
const info=(r:Listing)=>r.trip.departure?when(r.trip.departure)+' · '+span(r.trip):'지금 함께 공부 중'
let tick=0,seq=0
async function reload(){
  const id=++seq
  if(!store.me){rows.value=[];return}
  try{const result=await api<Listing[]>('/community/listings')
    if(id===seq){rows.value=result;error.value=''}
  }catch(e){if(id===seq)error.value=errorText(e)}
}
watch(()=>store.me?.id,()=>{clearInterval(tick);void reload()
  if(store.me)tick=window.setInterval(()=>{if(!document.hidden&&!busy.value&&!dialog.value?.open)void reload()},12000)
},{immediate:true})
onBeforeUnmount(()=>{seq++;clearInterval(tick)})
async function start(){
  if(!store.me){await router.push('/auth?next=/community');return}
  error.value='';view.value='';choices.value=[];selected.value='';title.value=intro.value='';active.value=false
  dialog.value?.showModal();busy.value=true
  try{
    const rooms=await api<(Trip&{host:boolean;phase:string})[]>('/study-flights')
    choices.value=rooms.filter(r=>r.host&&r.phase==='SCHEDULED'&&r.count<r.capacity&&r.departure>Date.now())
      .map(r=>({id:r.id,name:r.name+' · '+when(r.departure),mode:'FLIGHT'}))
    const m=store.membership
    if(m)choices.value.unshift({id:m.roomId,name:store.spaces.find(r=>r.roomId===m.roomId)?.name||'현재 공간',mode:'SPACE'})
    choices.value=choices.value.filter(c=>!rows.value.some(r=>r.target===c.id&&r.owner===store.me?.id))
    selected.value=choices.value[0]?.id||''
  }catch(e){error.value=errorText(e)}finally{busy.value=false}
}
async function save(remove?:Listing){
  if(busy.value)return
  busy.value=true
  try{
    if(remove)await api('/community/listings/'+remove.id,'DELETE')
    else await api('/community/listings','POST',{id:selected.value,mode:choices.value.find(x=>x.id===selected.value)?.mode,title:title.value,intro:intro.value,publish:active.value})
    dialog.value?.close();await reload()
  }catch(e){error.value=errorText(e)}finally{busy.value=false}
}
function join(row:Listing){
  const token='listing-'+row.id,air=row.mode==='FLIGHT'
  dialog.value?.close()
  if(mine(row))return router.push(air?'/study-flights/'+row.target+'?action=join':'/rooms/'+row.trip.slug)
  return router.push(air?{path:'/study-flights/'+row.target,query:{invite:token,action:'accept'}}:
    {path:'/spaces/'+row.trip.slug,query:{offer:token,action:'accept'}})
}
</script>
<template>
<header><h2>같이 떠나요</h2><button v-if="rows.length" @click="start"><Plus/>모집하기</button></header>
<p v-if="error&&!dialog?.open" role="alert">{{error}}</p>
<div class="departures" v-if="rows.length">
  <article v-for="(r,i) in rows" :key="r.id" class="journey-card">
    <button class="trip-image" @click="view=r.id;dialog?.showModal();reload()">
      <img :src="r.trip.slug?thumbnail(r.trip.slug):skies[i%skies.length]" alt="" loading="lazy">
      <small>{{statusText[r.trip.status]}}</small><strong>{{r.trip.destination||r.trip.name||r.title}}</strong>
    </button>
    <div><h3>{{r.title}}</h3><small>{{r.trip.name?info(r):'모집 종료'}}</small>
      <footer>
        <Traveler :avatar="r.avatar" :id="r.owner" :name="r.nickname"><i/></Traveler>
        <template v-if="r.crew"><Traveler v-for="(u,i) in r.crew.filter(x=>!x.host).slice(0,2)" :avatar="u.avatar" :id="u.id" :name="u.nickname" :key="i"><i/></Traveler><small>{{r.trip.count}} / {{r.trip.capacity}}명</small></template>
        <button @click="view=r.id;dialog?.showModal();reload()">자세히<ArrowUpRight/></button>
      </footer>
    </div>
  </article>
</div>
<div v-else class="salon-empty travel-start">
  <img :src="portrait('giraffe')" alt=""><p>지금 함께 떠날 여행자를 기다리고 있어요.</p>
  <button class="accent" @click="start"><Plus/>같이 떠날 사람 모집하기</button>
</div>
<Teleport to="body"><dialog class="travel-layer story-editor" ref="dialog">
  <header><h2>{{view?'여행 안내':'같이 떠나요'}}</h2><button @click="dialog?.close()" aria-label="닫기"><X/></button></header>
  <p v-if="error" role="alert">{{error}}</p>
  <template v-if="current">
    <h3>{{current.title}}</h3>
    <p><Traveler :id="current.owner" :name="current.nickname"/> · {{current.intro}}</p>
    <div v-if="mine(current)" class="hub-row" style="flex-wrap:wrap"><Traveler v-for="u in current.crew" :key="u.id" :avatar="u.avatar" :id="u.id" :name="u.nickname"><i/></Traveler></div>
    <p v-if="current.trip.name">{{current.trip.name}} · {{info(current)}} · {{current.trip.count}}/{{current.trip.capacity}}명</p>
    <button class="accent" :disabled="!mine(current)&&current.trip.status!=='OPEN'" @click="join(current)">
      <Plane v-if="current.mode==='FLIGHT'"/><UsersRound v-else/>
      {{mine(current)?'돌아가기':current.trip.status!=='OPEN'?statusText[current.trip.status]:current.mode==='FLIGHT'?'함께 비행하기':'함께하기'}}
    </button>
    <template v-if="current.owner===store.me?.id"><button :disabled="busy" @click="save(current)">모집글만 삭제</button><p>기존 예약과 참여자에게는 영향이 없어요.</p></template>
  </template>
  <p v-else-if="view">모집이 종료됐어요.</p>
  <template v-else>
    <form v-if="choices.length" class="travel-form" @submit.prevent="save()">
      <select v-model="selected" aria-label="모집할 여행"><option v-for="c in choices" :key="c.id" :value="c.id">{{c.name}}</option></select>
      <input v-model="title" placeholder="모집 제목" maxlength="80" required>
      <textarea v-model="intro" rows="3" placeholder="짧은 소개와 #공부태그" maxlength="300" required/>
      <label><input type="checkbox" required v-model="active"> 로그인한 여행자에게 공개하고 참여를 허용합니다.</label>
      <button class="accent" :disabled="busy||!active">공개 모집 시작</button>
    </form>
    <p v-else>{{busy?'여행을 확인하고 있어요.':'비행방을 만들거나 공간에 들어간 뒤 모집할 수 있어요.'}}</p>
    <button @click="router.push('/study-flights')">새 비행방 만들기</button>
    <button @click="router.push('/explore')">공간 탐색</button>
  </template>
</dialog></Teleport>
</template>
