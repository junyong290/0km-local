<script setup lang="ts">
import {ref,computed,onMounted} from 'vue'
import {useRouter} from 'vue-router'
import {X,ArrowRight,Clock3} from 'lucide-vue-next'
import {dateText,type PriorStudy,type Party} from './studyFlights'
import {portrait} from './break/games'
import {guestRoom} from './guest'
const props=defineProps<{previous:PriorStudy;room:Party;busy:boolean;note:string}>()
const emit=defineEmits<{cancel:[],confirm:[close:boolean]}>()
const router=useRouter(),sheet=ref<HTMLDialogElement>(),agree=ref(false),hint=ref('')
const host=computed(()=>props.room.crew?.[0]||props.room.people?.find(p=>p.host))
const avatar=computed(()=>{const p=host.value;return p&&('kind' in p?p.kind:p.outfit?.kind||p.avatar)})
const status={FOCUS:'집중 중',PAUSED:'일시정지',WAITING:'탑승 대기',PRESENT:'이용 중'}
// A new login can take over the same waiting seat without ending a session.
const resume=computed(()=>{
  const p=props.previous
  return !!props.room.mine && p.otherDevice && p.state==='PRESENT' && !p.previous && !p.slug && !p.flying
})
function back(){
  const p=props.previous
  if(guestRoom){
    if(p.previous){
      const form=document.createElement('form')
      form.method='post';form.action='/join'
      const input=document.createElement('input')
      input.name='previous';input.value=p.previous
      form.append(input);document.body.append(form);form.submit();form.remove()
    }else hint.value='기존 공간은 그대로 유지돼요. 공부를 시작한 기기에서 이어가세요.'
    return
  }
  emit('cancel')
  void router.replace(p.slug?'/rooms/'+encodeURIComponent(p.slug):p.flying?'/flight':p.previous?{path:'/flight',query:{party:p.previous,lounge:'1'}}:'/journal')
}
onMounted(()=>sheet.value?.showModal())
</script>
<template>
 <Teleport to="body">
  <dialog ref="sheet" class="study-transfer" aria-labelledby="transfer-title" @cancel.prevent="!busy&&emit('cancel')">
    <div class="cap">0km &nbsp; / &nbsp; TRANSFER <button aria-label="닫기" :disabled="busy" @click="emit('cancel')"><X :size="18"/></button></div>
    <h2 id="transfer-title">{{resume?'이 기기에서 비행을 이어갈까요?':'다른 여행을 진행하고 있어요'}}</h2>
    <p v-if="resume">이전에 참여한 비행이에요. 이어가면 이 기기에서만 조작할 수 있어요.</p>
    <p v-else>{{previous.otherDevice?'다른 기기에서 이용 중이에요. 이동하면 이 기기에서만 조작할 수 있어요.':'지금까지의 기록을 저장하고 새 비행에 합류할까요?'}}</p>
    <section v-if="!resume">
      <strong><Clock3 :size="17"/> {{previous.name}}</strong>
      <span>{{status[previous.state]}} · {{Math.floor(previous.seconds/60)}}분 {{previous.seconds%60}}초 · {{previous.count}}명 {{previous.seat?'· '+previous.seat:''}}</span>
    </section>
    <section class="target">
      <img v-if="avatar" :src="portrait(avatar)" alt="">
      <div><small>{{host?.nickname}} {{host?.nickname?'· ':''}}{{room.route.origin}} → {{room.route.arrivalAirport}} · {{room.count}} / {{room.capacity}}명</small>
        <strong>{{room.name}}{{resume && room.mine?.seat?' · 내 좌석 '+room.mine.seat:''}}</strong><span>{{room.phase==='FLYING'?'비행 중':dateText(room.departure,room.zone)}}</span>
      </div>
    </section>
    <p v-if="previous.flying">기존 비행은 중도 종료로 기록돼요.</p>
    <label v-if="previous.close"><input type="checkbox" v-model="agree"> 마지막 참여자예요. 기존 방을 닫는 데 동의해요.</label>
    <p v-else-if="previous.host">남은 동행에게 방장을 넘겨요.</p>
    <p v-if="note||hint" role="status">{{note||hint}}</p>
    <button class="go" :disabled="busy||previous.close&&!agree" @click="emit('confirm',agree)">{{busy?'확인 중…':resume?'이 기기에서 이어하기':'기록 저장하고 합류하기'}} <ArrowRight :size="17"/></button>
    <div class="choices"><button v-if="!resume" :disabled="busy" @click="back">기존 공간으로 돌아가기</button><button :disabled="busy" @click="emit('cancel')">취소</button></div>
  </dialog>
 </Teleport>
</template>
<style scoped>
.study-transfer{box-sizing:border-box;width:min(460px,94vw);max-height:92dvh;padding:clamp(18px,4vw,28px);border:1px solid var(--border);border-radius:26px;background:color-mix(in srgb,var(--paper) 94%,transparent);color:var(--ink);backdrop-filter:blur(26px);box-shadow:0 25px 84px #12111840;overflow-wrap:anywhere;line-height:1.5}
dialog::backdrop{background:#17151d80;backdrop-filter:blur(5px)}
.cap,.choices,button,strong,.target,label{display:flex;align-items:center;gap:8px}
.cap{justify-content:space-between;font-weight:810;font-size:.72rem;letter-spacing:.13em;color:var(--copper)}
.study-transfer button{justify-content:center;font:inherit;font-weight:710;min-height:44px;border-radius:30px;border:1px solid var(--border);background:var(--paper-glass);color:var(--ink);cursor:pointer}
.cap button{width:40px;min-height:40px}
.study-transfer button.go{width:100%;margin:18px 0 10px;background:var(--action);color:var(--graphite);height:48px}
.study-transfer button:disabled{opacity:.52;cursor:default}
.choices{font-size:.9rem}.choices button:first-child{flex:2.5}.choices button:last-child{flex:1}
h2{font-size:clamp(1.22rem,5vw,1.53rem);margin:12px 0 6px;letter-spacing:-.04em}
p,span,small,label{color:var(--muted);font-size:.88rem}p{margin:6px 0 16px}
section{border-radius:17px;padding:15px;border:1px solid var(--border);margin-bottom:10px}
.target{background:color-mix(in srgb,var(--action) 14%,transparent);gap:13px;border-color:var(--action)}
.target img{width:60px;height:60px;border-radius:50%;background:#ffe3cb;object-fit:cover}
strong{margin:2px 0;font-size:1.04rem}
label{cursor:pointer;color:var(--ink)}input{width:20px;height:20px;flex-shrink:0}
</style>
