<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RotateCcw, Footprints, Armchair, MessageCircle } from 'lucide-vue-next';
import type { WalkState, Neighbour, BodyPose } from './cabinWalk';
import { makeBoardingScene, type BoardingView, type TearLine } from './boardingScene';
import type { PassDetails } from './boardingTicket';
import { defaults, parked, type Controls, type Instruments } from './cabinWorld';
import { describeSeat, premiumAsset } from './cabinLayout';
import { useStudio } from './store';
import { api, ApiError } from './api';
import type { Wardrobe } from './wardrobe';
import {useSpatialChat,type Activity,type Line,type Speaker} from './spatialChat'
import type { Chat } from './types'
import SpaceChat from './SpaceChat.vue'
import SpeechLayer from './SpeechLayer.vue'
import LookSettings from './LookSettings.vue';
const props = defineProps<{
  asset: string;
  stage?: BoardingView;
  zone?:string;
  overview?:boolean;
  take?:number;
  accent?:string;
  reserved?:string[];
  seatLabel?:(seat:string)=>string;
  seat?: string;
  progress?: number;
  pass?: PassDetails;
  flightPhase?: string;
  instruments?: Instruments;
  quiet?: boolean;
  resting?: boolean;
  preferences?: Controls;
  partyId?:string;
  canWalk?:boolean;
  pauseForWalk?:()=>Promise<boolean>;
  focusing?:boolean;
  allowExit?:boolean;
  suspended?:boolean;
  menuOpen?:boolean;
}>();
const emit = defineEmits<{
  exit: [];
  pick: [seat: string];
  hover:[seat:string];
  preferences: [controls: Controls];
  tearPath: [line: TearLine | undefined];
  viewMode: [mode: BoardingView | 'transition'];
  walk:[state:WalkState];
  availability:[state:'loading'|'ready'|'failed'];
}>();
const host = ref<HTMLElement>(),
  status = ref('기체를 준비하고 있습니다…'),
  mode = ref<BoardingView | 'transition'>('exterior');
const view = computed<BoardingView>(
  () =>
    props.stage ??
    (props.seat ? 'seated' : props.asset === 'aircraft-exterior' ? 'exterior' : 'cutaway'),
);
const hover = ref({ seat: '', x: 0, y: 0 });
let scene: ReturnType<typeof makeBoardingScene> | undefined;
const studio = useStudio();
const walking=ref<WalkState>('seated'),rig=ref(false),starting=ref(false),walkError=ref('');
const friends=ref<string[]>([]),syncIssue=ref(false);
const allowed=computed(()=>props.canWalk!==false && props.asset===premiumAsset && view.value==='seated');
const requested=ref(false);
watch(()=>props.suspended, value=>{
  scene?.suspend(!!value)
  if(value)chatOpen.value=false
})
watch(()=>props.menuOpen, value=>{if(value)scene?.stopKeys()})
watch(allowed,v=>{if(!v)requested.value=false;if(!v&&walking.value!=='seated')scene?.returnHome();});
function askToWalk(){
  if(!props.partyId){void stand();return;}
  requested.value=!requested.value;
  walkError.value='';
}
async function stand(){
  if(starting.value||!rig.value||!allowed.value)return;
  walkError.value='';starting.value=true;
  try{
    if(props.pauseForWalk && !await props.pauseForWalk())return;
    if(allowed.value && (!props.partyId||requested.value) && !scene?.stand())walkError.value='통로를 준비하지 못했습니다. 좌석 화면을 다시 열어 주세요.';
  }catch{walkError.value="이동 준비를 마치지 못했어요. 다시 시도해 주세요.";}finally{starting.value=false;requested.value=false;}
}
const chat=useSpatialChat()
const chatOpen=ref(false), mySpeaker=ref(''), speechLayer=ref<InstanceType<typeof SpeechLayer>>()
const riders=ref<Speaker[]>([])
const chatVisible=computed(()=>!!props.partyId && !!props.seat && mode.value==='seated' && !props.quiet && !status.value)
const speakers=computed(()=>[...riders.value, {
  id:mySpeaker.value, anchor:'self', nickname:studio.me?.nickname || '나',
  studyState:props.focusing?'FOCUS':studio.focus?.state,
}])
watch(chatVisible,v=>{if(!v)chatOpen.value=false})
watch(chatOpen,()=>scene?.stopKeys(),{flush:'sync'})
function sendLine(line:Line){
  if(!mySpeaker.value||chat.pending||syncIssue.value)return false
  chat.pending=line
  return true
}
interface Exchange {
  people:(Neighbour & {speaker:string;studyState?:string;activity:Activity})[]
  aislePlace?:number
  reset?:boolean
  resume?:BodyPose
  speaker:string
  messages:Chat[]
  chatResult?:string
}
function steer(event:PointerEvent,code:string){
  if(chatOpen.value)return
  const down=event.type==='pointerdown';
  if(down)(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  scene?.walkKey(code,down);
}
// A single outstanding exchange per view. Never send a preview seat as a
// reservation. The server owns identity, wardrobe, eligibility and seat.
watch(()=>[props.partyId,props.seat,rig.value] as const,([id,seat,ready],_,cleanup)=>{
  let stopped=false,timer=0,after=-1,resume=true
  chatOpen.value=false;chat.reset(true);mySpeaker.value='';riders.value=[]
  requested.value=false;friends.value=[];syncIssue.value=false;scene?.neighbours([]);
  cleanup(()=>{stopped=true;clearTimeout(timer);});
  if(!id||!seat||!ready)return;
  async function exchange(){
    let delay=95;
    try{
      const current=scene?.position()
      if(!current || mode.value!=='seated')return;
      const pose={...current}
      if(props.suspended || document.hidden)delete pose.jump
      const frame=host.value?.parentElement
      if(frame)Object.assign(frame.dataset,{motion:pose.motion,x:pose.x.toFixed(3),z:pose.z.toFixed(3),jump:String(pose.jump??-1)})
      const claim=requested.value
      const line=chat.pending
      const result=await api<Exchange>('/study-flights/'+encodeURIComponent(id!)+'/cabin','POST',{
        ...pose,sampleMs:Math.round(performance.now()),resume,requestAisle:claim,chatAfter:after,activity:chat.activity,
        ...(line?{chatText:line.text,clientMessageId:line.clientMessageId}:{}),
      })
      if(stopped)return
      if(result.speaker){
        mySpeaker.value=result.speaker
        const roster=result.people.map(p=>({id:p.speaker,anchor:p.seat,nickname:p.nickname,studyState:p.studyState}))
        if(JSON.stringify(roster)!==JSON.stringify(riders.value)){
          for(const old of riders.value)if(!roster.some(r=>r.id===old.id))chat.forget(old.id)
          riders.value=roster
        }
        for(const p of result.people)chat.activityFrom(p.speaker,p.activity)
        if(line && result.chatResult){
          if(result.chatResult!=='OK'){
            if(!chat.draft)chat.draft=line.text
            chat.error='잠시 후 다시 보내 주세요.'
          }
          chat.pending=undefined
        }
        if(after<0)chat.history(result.messages)
        else for(const row of result.messages)chat.add(row,true,result.speaker,chatOpen.value)
        after=Math.max(after,0,...result.messages.map(row=>Number(row.id)))
      }
      if(resume && result.resume && allowed.value && !claim && walking.value==='seated'){
        if(!scene?.resume(result.resume))return
      }
      resume=false
      if(claim && requested.value && allowed.value){
        if(result.aislePlace===1)await stand()
        else {requested.value=false;walkError.value='순항 중에만 이동할 수 있어요.'}
      }else if(result.reset || (pose.motion!=='seated' && result.aislePlace!==1)){
        scene?.restoreSeat()
        walkError.value='내 좌석으로 돌아왔어요. 다시 둘러볼 수 있어요.'
      }
      scene?.neighbours(result.people);
      friends.value=result.people.map(p=>p.nickname+' · '+p.seat);
      syncIssue.value=false;
      if(document.hidden || props.suspended)delay=900;
      else if(!chatOpen.value && pose.motion==='seated'&&result.people.every(p=>p.motion==='seated'))delay=380;
    }catch(error){
      if(stopped)return;
      if (import.meta.env.DEV && !syncIssue.value) {
        console.warn('Cabin sync', error instanceof ApiError ? error.code : error instanceof Error ? error.name : 'unknown')
      }
      chat.reset();after=-1
      syncIssue.value=true;delay=1700;
    }finally{if(!stopped)timer=window.setTimeout(exchange,delay);}
  }
  void exchange();
},{immediate:true});
watch(() => studio.me?.id, () => scene?.clearPassenger(), { flush: 'sync' });
const zoomed = ref(false);
const sideView = ref(false);
watch(view, (v) => {
  if (v === 'exterior') zoomed.value = false;
  else sideView.value = false;
});
const controls = ref(props.preferences ? { ...props.preferences } : defaults());
watch(controls, (v) => emit('preferences', { ...v }), { deep: true });
const labels: Record<Exclude<keyof Controls, 'sky'>, string> = {
  tray: '테이블 펼치기',
  shade: '가리개 내리기',
  lamp: '독서등',
  display: '개인 화면',
};
const info = computed(() => describeSeat(hover.value.seat, props.asset === premiumAsset));
function configure() {
  scene?.configure({ ...controls.value }, props.instruments ?? parked);
}
watch([controls, () => props.instruments], configure, { deep: true });
function sync(animate = true) {
  if (props.resting) {
    sideView.value = false;
    zoomed.value = false;
    scene?.restPreview();
    return;
  }
  scene?.chooseView({ view: view.value, seat: props.seat || '',zone:props.zone }, animate);
  void scene?.setTicket(view.value === 'ticket' ? props.pass : undefined);
}
const failed=ref(false);
function report(message:string,error=false){
  status.value=message;
  failed.value=error;
  emit('availability',error?'failed':message?'loading':'ready');
}
function retry(){
  scene?.dispose();
  scene=undefined;
  mountScene();
}
function mountScene(){
  if (!host.value) return;
  report('기체를 준비하고 있습니다…');
  emit('tearPath',undefined);
  try {
    scene = makeBoardingScene(host.value, {
      project:(camera,find,blocked)=>speechLayer.value?.paint(camera,find,blocked),
      chatting:()=>chatOpen.value || !!props.menuOpen,
      walk:(s)=>{walking.value=s;emit('walk',s);},
      rig:(ok)=>{rig.value=ok;},
      localOutfit: () => studio.me
        ? api<Wardrobe>('/me/wardrobe').then((wardrobe) => wardrobe.outfit)
        : undefined,
      status: (message,error)=>{report(message,error);if(!message&&!error)scene?.reserved(props.reserved??[])},
      mode: (m) => {
        mode.value = m;
        emit('viewMode', m);
      },
      pick: (s) => emit('pick', s),
      hover: (seat, x, y) => {
        emit('hover',seat)
        hover.value = { seat, x, y };
      },
      tear: (line) => emit('tearPath', line),
    });
    if(props.suspended)scene.suspend(true)
    mode.value = view.value;
    sync(false);
    void scene.setAsset(props.asset);
    scene.setProgress(props.progress??0);
    scene.setPhase(props.flightPhase || '');
    configure();
  } catch {
    report('3D 장면을 열 수 없습니다. 좌석 목록과 탑승권 절취 버튼을 사용할 수 있습니다.',true);
  }
}
const near=ref(false)
let proximity=0,lookSeq=0
watch(walking,state=>{
  clearInterval(proximity);near.value=false
  if(state==='aisle' && props.allowExit)proximity=window.setInterval(()=>{near.value=!!scene?.nearExit()},90)
})
function exitKey(e:KeyboardEvent){
  if(props.suspended || props.menuOpen || props.quiet || status.value || mode.value!=='seated' ||
    e.repeat || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
    host.value?.closest('[inert]') || document.documentElement.classList.contains('break-open') ||
    document.querySelector('dialog[open]') ||
    (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true]')))return
  if(e.code==='Escape' && chatOpen.value){e.preventDefault();chatOpen.value=false;return}
  if(chatOpen.value)return
  if(e.code==='Enter' && chatVisible.value && !(e.target instanceof HTMLElement && e.target.matches('button:focus-visible'))){
    e.preventDefault();chatOpen.value=true;return
  }
  if(e.code!=='KeyE')return
  if(near.value && props.allowExit && scene?.nearExit()){e.preventDefault();emit('exit')}
  else if(walking.value==='aisle'){e.preventDefault();scene?.returnHome()}
  else if(walking.value==='seated' && allowed.value && !starting.value && rig.value){e.preventDefault();askToWalk()}
}
async function redress(e:Event){
  if(e instanceof StorageEvent && e.key!=='studio.outfit')return
  const seq=++lookSeq
  try{const w=await api<Wardrobe>('/me/wardrobe');if(seq===lookSeq)scene?.changing(w.outfit)}catch{walkError.value='저장한 옷을 다시 불러오지 못했어요.'}
}
onMounted(()=>{
  mountScene()
  window.addEventListener('keydown',exitKey)
  window.addEventListener('studio.outfit',redress)
  window.addEventListener('storage',redress)
})
watch(
  () => props.asset,
  (asset) => {
    void scene?.setAsset(asset);
  },
);
watch(
  () => [view.value, props.seat, props.pass, props.resting,props.zone,props.take] as const,
  () => sync(),
);
watch(
  () => props.progress,
  (p) => scene?.setProgress(p ?? 0),
);
watch(
  () => props.flightPhase,
  (p) => scene?.setPhase(p ?? ''),
);
onBeforeUnmount(() => {
  clearInterval(proximity)
  window.removeEventListener('keydown',exitKey)
  window.removeEventListener('studio.outfit',redress)
  window.removeEventListener('storage',redress)
  scene?.dispose();
  scene = undefined;
});
watch(()=>props.reserved,ids=>scene?.reserved(ids??[]))
watch(()=>props.accent,v=>scene?.accent(v||''))
defineExpose({
  setPlaying:(value:boolean)=>chat.setPlaying(value),
  tearTo: (p:number)=>scene?.setProgress(p),
  interrupt:()=>scene?.interrupt(),
  returnHome:()=>scene?.returnHome(),
  focusSeat: (id: string) => scene?.focusSeat(id),
  resetLook: () => scene?.resetLook(),
});
</script>
<template>
  <div
    class="model-frame boarding-viewport"
    :data-model="asset"
    :data-camera-mode="mode"
    :data-view="view"
    :data-walk="walking"
    :data-companions="friends.length"
  >
    <div class="boarding-canvas" ref="host"></div>
    <template v-if="chatVisible">
      <SpeechLayer :flight="partyId" v-if="mySpeaker && !syncIssue" ref="speechLayer" :walking="walking" :chat="chat" :self="mySpeaker" :people="speakers"/>
      <button v-show="!chatOpen" class="cabin-chat-toggle" aria-label="채팅" type="button"
        @pointerdown.stop @click.stop="chatOpen=true"><MessageCircle :size="17"/> 채팅
        <i v-if="chat.unread && !chat.quiet" class="chat-indicator"/>
      </button>
      <SpaceChat :flight="partyId" :open="chatOpen" :online="!!mySpeaker && !syncIssue" :chat="chat" :self="mySpeaker"
        :send="sendLine" @close="chatOpen=false"/>
    </template>
    <button
      v-if="mode === 'exterior' && !status && asset === premiumAsset && !quiet"
      class="cabin-zoom"
      :aria-pressed="sideView"
      @click="sideView = !sideView; scene?.inspectWindows(sideView)"
    >
      {{ sideView ? '기본 각도' : '창문 배열 보기' }}
    </button>
    <button
      type="button"
      v-if="mode === 'cutaway' && !status && !zone"
      class="cabin-zoom"
      :aria-pressed="zoomed"
      @click="
        zoomed = !zoomed;
        scene?.zoom(zoomed);
      "
    >
      {{ zoomed ? '전체 기체 보기' : '좌석 확대' }}
    </button>
    <div v-if="mode === 'seated' && !status && !quiet && walking==='seated'" class="seat-look-tools">
      <button v-if="allowed" class="front-view walk-start" :disabled="!rig||starting" @click.stop="askToWalk">
        <Footprints :size="15"/>{{starting?'준비 중…':requested?'대기 취소':focusing?'휴식하며 둘러보기':'기내 둘러보기'}}
      </button>
      <button type="button" class="front-view" @click.stop="scene?.resetLook()">
        <RotateCcw :size="14" />시선 정면으로
      </button>
      <LookSettings />
      <details class="personal">
        <summary>내 좌석</summary>
        <div>
          <label class="sky-choice">객실 빛
            <select v-model="controls.sky" aria-label="객실 빛">
              <option value="day">낮</option><option value="sunset">노을</option><option value="night">밤</option>
            </select>
          </label>
          <button @click.stop="scene?.face(true)">창밖 보기</button
          ><button @click.stop="scene?.face(false)">책상 보기</button
          ><button
            v-for="(label, k) in labels"
            :key="k"
            :aria-pressed="controls[k]"
            @click.stop="controls[k] = !controls[k]"
          >
            {{ label }} <span>{{ controls[k] ? '켜짐' : '꺼짐' }}</span>
          </button>
        </div>
      </details>
    </div>
    <button v-if="near && allowExit" class="exit-hint" @pointerdown.stop @click.stop="scene?.nearExit() && emit('exit')">비행에서 나가기 · E</button>
    <aside v-if="walking!=='seated' && !quiet" class="walk-pad" @pointerdown.stop @click.stop>
      <button class="front-view" :disabled="walking==='returning'" @click="scene?.returnHome()">
        <Armchair :size="16"/>{{walking==='returning'?'좌석으로 돌아가는 중…':'내 좌석으로'}} · {{seat}}
      </button>
      <small v-if="walking==='leaving'">통로로 이동하고 있어요</small>
      <small v-else-if="walking==='aisle'">W·S 이동 · A·D 회전 · Shift 달리기 · Space 점프</small>
      <div v-if="walking==='aisle'" class="walk-arrows">
        <button v-for="(label,code) in {ArrowLeft:'왼쪽 회전',ArrowUp:'앞으로',ArrowDown:'뒤로',ArrowRight:'오른쪽 회전',ShiftLeft:'달리기',Space:'점프'}" :key="code"
          :aria-label="label" @pointerdown.prevent="steer($event,code)" @lostpointercapture="steer($event,code)"
          @contextmenu.prevent>{{({ArrowLeft:'↶',ArrowUp:'↑',ArrowDown:'↓',ArrowRight:'↷',ShiftLeft:'달리기',Space:'점프'})[code]}}</button>
      </div>
      <small v-if="friends.length" :title="friends.join(', ')">함께 탑승 · {{friends.join(', ')}}</small>
    </aside>
    <small v-if="requested && !starting && !syncIssue" class="walk-error" role="status">통로를 확인하고 있어요.</small>
    <small v-if="syncIssue || walkError || (allowed && !rig && !status)" class="walk-error" role="status">
      {{walkError || (syncIssue?'동행 위치를 다시 연결하고 있어요.':'캐릭터를 불러오지 못했습니다. 좌석 화면을 다시 열어 주세요.')}}
    </small>
    <div
      v-if="!overview && hover.seat && view === 'cutaway'"
      class="seat-pin"
      :style="{
        left: 'clamp(104px,' + hover.x + 'px,calc(100% - 104px))',
        top: 'max(200px,' + hover.y + 'px)',
      }"
    >
      <b>{{ hover.seat }} · {{ info.name }}</b
      ><span>{{ info.position }} · {{ info.detail }}</span
      ><small>{{seatLabel?seatLabel(hover.seat):reserved?.includes(hover.seat)?'동행 예약 완료 · 선택 불가':seat===hover.seat?'선택한 좌석':'선택 가능 · 좌석에서 보기'}}</small>
    </div>
    <small v-if="status" class="boarding-status" role="status"
      >{{ status }} <button v-if="failed" @click="retry">다시 시도</button></small
    >
  </div>
</template>
<style scoped>
.boarding-viewport .seat-pin{pointer-events:none;background:rgba(35,35,41,.82);border:1px solid #ffffff4d;color:#f3f0ea;box-shadow:0 8px 25px #18182333,inset 0 1px #ffffff24;backdrop-filter:blur(15px) saturate(130%);border-radius:16px;padding:13px 17px}
.boarding-viewport .seat-pin small{color:#ffb08a}

.boarding-viewport {
  position: relative;
  overflow: hidden;
  background: #e8decf;
}
.boarding-canvas {
  position: absolute;
  inset: 0;
}
.boarding-canvas :deep(canvas) {
  display: block;
  touch-action: none;
  width: 100%;
  height: 100%;
}
.boarding-viewport[data-camera-mode='seated'] canvas {
  cursor: grab;
}
.boarding-viewport[data-camera-mode='cutaway'] canvas {
  cursor: crosshair;
}
.seat-look-tools {
  position: absolute;
  right: 18px;
  top: 72px;
  display: flex;
  align-items: center;
  gap: 6px;
  z-index: 4;
}
.front-view {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #fff;
  background: #232329d9;
  border: 1px solid #fff5;
  border-radius: 24px;
  padding: 0 12px;
  font: inherit;
  font-size: 12px;
}
.seat-look-tools{max-width:calc(100% - 32px);flex-wrap:wrap;justify-content:flex-end}
.air-player .boarding-viewport .seat-look-tools{top:134px}
.exit-hint{position:absolute;z-index:6;left:50%;top:34%;transform:translateX(-50%);padding:14px 21px;color:white;background:#232329ed;border:1px solid #fff9;border-radius:28px;backdrop-filter:blur(14px);pointer-events:auto;white-space:nowrap}
/* Keep the exit action clear of approaching passengers and their names. */
@media(min-width:700px){.air-player .exit-hint{top:72px;padding:10px 16px;min-height:44px;font-size:13px}}
.walk-start,.walk-pad .front-view{background:#232329ef;border-color:#fffffa66}
.walk-pad,.walk-error{position:absolute;right:18px;top:78px;z-index:4;display:grid;justify-items:end;gap:6px;color:white;max-width:calc(100% - 36px)}
.air-player .walk-pad{top:132px}
.walk-pad small,.walk-error{font:500 12px/1.45 var(--body-font,system-ui);background:#232329db;border-radius:10px;padding:6px 10px;max-width:min(245px,90vw);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.boarding-viewport .walk-pad small{position:static;inset:auto;transform:none;pointer-events:none;color:#fff;margin:0}
.boarding-viewport .walk-error{left:auto;bottom:auto;transform:none;pointer-events:none}
.walk-error{top:188px;white-space:normal}
.walk-arrows{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.walk-arrows button:nth-last-child(-n+2){font-size:12px}
.walk-arrows button{display:grid;place-items:center;color:#fff;border:1px solid #fff6;background:#232329da;width:44px;height:44px;border-radius:14px;font-size:20px;touch-action:none;user-select:none}
.walk-arrows button:active{background:var(--apricot);color:var(--graphite)}
.walk-pad small{white-space:normal;line-height:1.5;text-align:right}
@media (hover:hover) and (pointer:fine){.walk-arrows{display:none}}
@media(max-width:650px){.seat-look-tools{right:10px;gap:4px}.front-view{padding:0 9px}.walk-pad{right:10px}}
.boarding-status {
  position: absolute;
  top: 50%;
  inset-inline: 18%;
  margin: auto;
  padding: 12px 16px;
  max-width: 350px;
  text-align: center;
  background: var(--popup-surface);
  color: var(--popup-ink);
  border: 1px solid #fff8;
  border-radius: 14px;
}
.boarding-status button {
  display: block;
  margin: 8px auto 0;
  padding: 6px 12px;
}
.seat-pin {
  position: absolute;
  transform: translate(-50%, -125%);
  pointer-events: none;
  color: #fff;
  background: #432d17e8;
  border: 1px solid #ffc77b;
  border-radius: 7px;
  padding: 4px 9px;
  font: 600 12px system-ui;
}
</style>
