<script setup lang="ts">
import { computed, watch, ref, shallowRef } from 'vue'
import qrcode from 'qrcode-generator'
import { Link2, QrCode, MessageCircle, CalendarPlus } from 'lucide-vue-next'
import { calendar, dateText, inviteUrl, type Party } from './studyFlights'
import { flightTime } from './components/destinations'
import { kakaoConfigured, loadKakao, type ShareSDK } from './studyKakao'

const props=defineProps<{room:Party}>()
const url=computed(()=>inviteUrl(props.room))
const qr=computed(()=>{
  if(!url.value)return ''
  const q=qrcode(0,'M');q.addData(url.value);q.make()
  return q.createDataURL(5,20)
})
const show=ref(false),message=ref(''),loading=ref(false),failed=ref(false),requested=ref(false)
const sdk=shallowRef<ShareSDK>()
const artwork=computed(()=>props.room.inviteImage+'?p='+props.room.count)
const card=computed(()=>!!props.room.inviteImage && /^\/api\/v1\/study-invites\/art\/[a-f0-9]{32}\.png$/.test(props.room.inviteImage))
const ready=computed(()=>!!url.value && card.value && !!sdk.value && !loading.value)
const reason=computed(()=>!props.room.inviteToken?'현재 유효한 초대가 없습니다. 참여 기한과 방 상태를 확인해 주세요.'
  :!url.value?'초대 카드는 준비됐어요. 친구 기기에서 열 수 있는 공개 주소를 연결해 주세요.'
  :!card.value?'카드 이미지가 준비되지 않았어요. 링크나 QR은 사용할 수 있습니다.'
  :!kakaoConfigured?'카카오 앱 설정이 필요해요. 링크 또는 QR로 초대할 수 있습니다.'
  :loading.value?'카카오 공유 도구를 연결하고 있어요.'
  :failed.value?'카카오 연결을 다시 시도하거나 링크 또는 QR을 사용하세요.'
  :'친구가 로그인하고 참가를 수락하면 동행 목록에 표시됩니다.')

async function copy(){
  if(!url.value)return
  try {await navigator.clipboard.writeText(url.value);message.value='초대 주소를 복사했어요.'}
  catch {message.value='아래 주소를 직접 복사해 주세요.';show.value=true}
}
async function prepare(){
  if(!url.value||!kakaoConfigured||loading.value)return
  loading.value=true;failed.value=false;message.value=''
  try {sdk.value=await loadKakao()}
  catch {failed.value=true;message.value='카카오 공유 도구를 불러오지 못했어요. 다시 시도하거나 링크와 QR을 이용해 주세요.'}
  finally {loading.value=false}
}
watch(url,()=>{message.value='';requested.value=show.value=false;void prepare()},{immediate:true})
async function share(){
  const r=props.room,link={webUrl:url.value,mobileWebUrl:url.value}
  if(!ready.value||!sdk.value||!r.inviteImage)return
  requested.value=false
  try {
    // Keep the picker call in the click handler. Loading an SDK or uploading
    // an image here asynchronously would lose the browser's user gesture.
    await sdk.value.Share.sendDefault({objectType:'feed',content:{
      title:'0km · '+r.name,
      description:(r.route.originAirportInfo?.name||r.route.origin)+' → '+r.route.name+' · '+r.route.origin+' → '+r.route.arrivalAirport+'\n'+dateText(r.departure,r.zone)+' · '+flightTime(r.route.durationMinutes)+' · '+r.count+'/'+r.capacity+'명 (공유 시점)',
      imageUrl:new URL(artwork.value,url.value).href,imageWidth:1200,imageHeight:630,link
    },buttons:[{title:'비행방 보기',link}]})
    requested.value=true
    message.value='카카오톡에서 친구 또는 대화방을 선택해 주세요. 전송 여부는 대화방에서 확인할 수 있어요. 취소했거나 창이 열리지 않으면 다시 시도하거나 링크를 이용하세요.'
  } catch {message.value='카카오 공유를 열지 못했어요. 팝업 허용과 앱 설정을 확인하거나 링크와 QR을 이용해 주세요.'}
}
</script>
<template>
  <section class="sf-share">
    <h2>친구 초대</h2>
    <div class="sf-actions">
      <button class="sf-kakao" :disabled="!ready" @click="share">
        <MessageCircle :size="18" fill="currentColor"/>{{loading?'카카오톡 연결 중…':'카카오톡으로 초대'}}
      </button>
      <button v-if="failed" @click="prepare">카카오톡 다시 연결</button>
      <button v-if="url" @click="copy"><Link2 :size="16"/>초대 링크 복사</button>
      <button v-if="url" @click="show=!show" :aria-expanded="show"><QrCode :size="16"/>QR</button>
      <button @click="calendar(room)"><CalendarPlus :size="16"/>캘린더 추가</button>
    </div>
    <small aria-live="polite">{{reason}}</small>
    <small v-if="message" role="status">{{message}}</small>
    <button v-if="requested" @click="requested=false;message='참가 여부는 동행 목록에서 확인하세요.'">안내 닫기</button>
    <div v-if="show && url" class="sf-qr">
      <img :src="qr" alt="초대 주소 QR 코드">
      <input readonly :value="url" aria-label="초대 주소" @focus="($event.target as HTMLInputElement).select()">
    </div>
    <details v-if="room.inviteImage" class="sf-tools">
      <summary>초대 탑승권 미리보기</summary>
      <img :src="artwork" loading="lazy" width="1200" height="630" alt="개인 좌석이 없는 공용 초대 탑승권">
      <strong>0km · {{room.name}}</strong>
      <small>{{room.route.origin}} → {{room.route.name}} {{room.route.arrivalAirport}} · {{flightTime(room.route.durationMinutes)}}<br>{{dateText(room.departure,room.zone)}}</small>
    </details>
  </section>
</template>
<style scoped>
.sf-kakao:disabled{opacity:.55;cursor:default}
</style>
