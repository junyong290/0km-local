<script setup lang="ts">
import { computed, watch, ref, shallowRef, useId, nextTick } from 'vue'
import {invite} from './social'
import {UsersRound} from 'lucide-vue-next'
import {guestRoom} from './guest'
import qrcode from 'qrcode-generator'
import { Link2, QrCode, MessageCircle, CalendarPlus, ChevronDown, LoaderCircle, Ticket, Info, X } from 'lucide-vue-next'
import { calendar, dateText, inviteUrl, type Party } from './studyFlights'
import { flightTime } from './components/destinations'
import { kakaoConfigured, loadKakao, type ShareSDK } from './studyKakao'

const props=defineProps<{room:Party}>()
const emit=defineEmits<{rotate:[]}>()
const copiedNumber=ref('')
const joinUrl=computed(()=>url.value && new URL(url.value).hostname.endsWith('.ts.net')?new URL('/join',url.value).href:'')
async function copyNumber(){
  try{await navigator.clipboard.writeText(props.room.joinCode!);copiedNumber.value='코드를 복사했어요.'}
  catch{copiedNumber.value='숫자를 길게 눌러 직접 복사해 주세요.'}
}
const hintId=useId(), qrId=useId()
const url=computed(()=>inviteUrl(props.room))
const qr=computed(()=>{
  if(!url.value)return ''
  const q=qrcode(0,'M');q.addData(url.value);q.make()
  return q.createDataURL(5,20)
})
const show=ref(false),loading=ref(false),failed=ref(false),opening=ref(false)
const feedback=ref<'picker'|'blocked'|'copied'|'manual'|''>('')
const kakao=ref<HTMLButtonElement>()
const busy=computed(()=>loading.value||opening.value)
const sdk=shallowRef<ShareSDK>()
const artwork=computed(()=>props.room.inviteImage+'?p='+props.room.count)
const card=computed(()=>!!props.room.inviteImage && /^\/api\/v1\/study-invites\/art\/[a-f0-9]{32}\.png$/.test(props.room.inviteImage))
const ready=computed(()=>!!url.value && card.value && !!sdk.value && !busy.value)
const reason=computed(()=>!props.room.inviteToken?'현재 유효한 초대가 없습니다. 참여 기한과 방 상태를 확인해 주세요.'
  :!url.value?'초대 카드는 준비됐어요. 친구 기기에서 열 수 있는 공개 주소를 연결해 주세요.'
  :!card.value?'카드 이미지가 준비되지 않았어요. 링크나 QR은 사용할 수 있습니다.'
  :!kakaoConfigured?'카카오 앱 설정이 필요해요. 링크 또는 QR로 초대할 수 있습니다.'
  :loading.value?'카카오 공유 도구를 연결하고 있어요.'
  :failed.value?'카카오톡에 연결하지 못했어요. 다시 연결하거나 링크 또는 QR을 이용하세요.'
  :'')

async function copy(){
  if(!url.value)return
  try {await navigator.clipboard.writeText(url.value);feedback.value='copied'}
  catch {feedback.value='manual';show.value=true}
}
async function prepare(){
  if(!url.value||!kakaoConfigured||loading.value)return
  loading.value=true;failed.value=false
  try {sdk.value=await loadKakao()}
  catch {failed.value=true}
  finally {loading.value=false}
}
watch(url,()=>{feedback.value='';show.value=false;void prepare()},{immediate:true})
async function share(){
  const r=props.room,link={webUrl:url.value,mobileWebUrl:url.value}
  if(!ready.value||!sdk.value||!r.inviteImage)return
  const restoreFocus=kakao.value===document.activeElement
  opening.value=true
  feedback.value=''
  const started=performance.now()
  try {
    // Keep the picker call in the click handler. Loading an SDK or uploading
    // an image here asynchronously would lose the browser's user gesture.
    await sdk.value.Share.sendDefault({objectType:'feed',content:{
      title:'0km · '+r.name,
      description:(r.route.originAirportInfo?.name||r.route.origin)+' → '+r.route.name+' · '+r.route.origin+' → '+r.route.arrivalAirport+'\n'+dateText(r.departure,r.zone)+' · '+flightTime(r.route.durationMinutes)+' · '+r.count+'/'+r.capacity+'명 (공유 시점)',
      imageUrl:new URL(artwork.value,url.value).href,imageWidth:1200,imageHeight:630,link
    },buttons:[{title:'비행방 보기',link}]})
    // The SDK only acknowledges a request to open the chooser, never delivery.
    if(!feedback.value)feedback.value='picker'
  } catch {feedback.value='blocked'}
  finally {
    // Some SDKs return synchronously. Ignore the second click in a double-click.
    const wait=650-(performance.now()-started)
    if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait))
    opening.value=false
    await nextTick()
    if(restoreFocus&&document.activeElement===document.body)kakao.value?.focus({preventScroll:true})
  }
}
</script>
<template>
  <section class="sf-share" aria-label="친구 초대">
    <h2>친구 초대</h2>
    <details class="sf-guide">
      <summary><Info aria-hidden="true"/>공유 안내<ChevronDown aria-hidden="true"/></summary>
      <div>
        카카오톡에서 대화방을 선택하거나 링크 또는 QR을 친구에게 건네세요.
        친구가 로그인해 참가하면 대기실에 표시돼요. 캘린더에는 출발 일정만 저장됩니다.
      </div>
    </details>
    <div class="flight-number" v-if="room.joinCode">
      <div>참여 코드 · {{room.count}}명 탑승 중 · {{room.capacity-room.count}}자리 남음
        <strong>{{room.joinCode.slice(0,3)}} {{room.joinCode.slice(3)}}</strong>
      </div>
      <button @click="copyNumber">코드 복사</button>
      <button v-if="room.host&&!guestRoom" @click="emit('rotate')">재발급</button>
      <small v-if="joinUrl">코드 입력 <a :href="joinUrl" target="_blank" rel="noopener">{{joinUrl}}</a></small>
      <small v-if="copiedNumber" role="status">{{copiedNumber}}</small>
    </div>
    <div class="sf-actions sf-share-buttons" :class="{'sf-offline':!url}">
      <button v-if="room.host&&!guestRoom&&room.phase==='SCHEDULED'" class="sf-primary" @click="invite('FLIGHT',room.id)"><UsersRound/>0km 친구 초대</button>
      <button ref="kakao" class="sf-kakao" data-brand="kakao" :disabled="!ready"
        :aria-busy="busy" :aria-describedby="reason?hintId:undefined" @click="share">
        <LoaderCircle v-if="busy" class="sf-spin" aria-hidden="true"/>
        <MessageCircle v-else aria-hidden="true" fill="currentColor"/>
        {{loading?'카카오톡 연결 중…':opening?'공유창 여는 중…':'카카오톡으로 초대'}}
      </button>
      <button v-if="url" @click="copy"><Link2 aria-hidden="true"/>초대 링크 복사</button>
      <button v-if="url" @click="show=!show" :aria-expanded="show" :aria-controls="qrId"><QrCode aria-hidden="true"/>QR</button>
      <button @click="calendar(room)"><CalendarPlus aria-hidden="true"/>캘린더 추가</button>
    </div>
    <div :id="hintId" class="sf-hint" aria-live="polite">
      <span v-if="reason">{{reason}}</span>
      <button v-if="failed && url" class="sf-text" @click="prepare">카카오톡 다시 연결</button>
    </div>
    <div class="sf-feedback" role="status" :class="{'sf-warning':feedback==='blocked'}">
      <template v-if="feedback==='picker'">
        <span>카카오톡 대화방에서 전송 여부를 확인하세요. 창이 열리지 않으면 링크를 복사해 주세요.</span>
        <button class="sf-text" aria-label="안내 닫기" @click="feedback='';kakao?.focus()"><X aria-hidden="true"/></button>
      </template>
      <span v-else-if="feedback==='blocked'">카카오 공유를 열지 못했어요. 팝업 허용과 앱 설정을 확인하거나 링크 또는 QR을 이용하세요.</span>
      <span v-else-if="feedback==='copied'">초대 주소를 복사했어요.</span>
      <span v-else-if="feedback==='manual'">아래 주소를 직접 복사해 주세요.</span>
    </div>
    <div v-if="url" :id="qrId" v-show="show" class="sf-qr">
      <img v-if="show" :src="qr" alt="초대 주소 QR 코드">
      <input readonly :value="url" aria-label="초대 주소" @focus="($event.target as HTMLInputElement).select()">
    </div>
    <details v-if="room.inviteImage" class="sf-tools sf-fold">
      <summary><Ticket aria-hidden="true"/>초대 탑승권 미리보기<ChevronDown aria-hidden="true"/></summary>
      <div>
        <img :src="artwork" loading="lazy" width="1200" height="630" alt="개인 좌석이 없는 공용 초대 탑승권">
        <strong>0km · {{room.name}}</strong>
        <small>{{room.route.origin}} → {{room.route.name}} {{room.route.arrivalAirport}} · {{flightTime(room.route.durationMinutes)}}<br>{{dateText(room.departure,room.zone)}}</small>
      </div>
    </details>
  </section>
</template>

<style scoped>
.flight-number{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:14px 16px;border-radius:16px;background:color-mix(in srgb,var(--action) 12%,transparent);font-size:.84rem}
.flight-number div{margin-right:auto}
.flight-number strong{display:block;letter-spacing:.12em;font-size:1.6rem;font-variant-numeric:tabular-nums;user-select:all}
.flight-number small{flex-basis:100%;overflow-wrap:anywhere}
.flight-number a{color:inherit;text-decoration:underline}
.sf-share .flight-number button{min-height:40px;padding:8px 13px;font-size:.85rem}
</style>
