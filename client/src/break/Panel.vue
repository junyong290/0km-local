<script setup lang="ts">
import { computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef } from 'vue'
import { X, ChevronLeft, Volume2, VolumeX, Gamepad2, Users, User, History as HistoryIcon, MoveRight, Shuffle, Trophy, Check } from 'lucide-vue-next'
import { api,ApiError } from '../api'
import { useStudio } from '../store'
import type { Focus } from '../types'
import { sharedAudioOutput } from '../soundMix'
import { catalog,games,portrait,format,teaser,type Reply,type Source,type Match,type Input } from './games'
import Cover from './Cover.vue'
import { chime } from './chime'
import Play from './Play.vue'
import './break.css'

const props=defineProps<{source:Source;volume:number;soloOnly:boolean;canResume:boolean;invited:boolean}>()
const emit=defineEmits<{close:[];playing:[boolean]}>()
const store=useStudio(), dialog=ref<HTMLDialogElement>(), play=ref<InstanceType<typeof Play>>()
const group=ref(props.invited),journal=ref(false),sound=ref(localStorage.getItem('0km:break:sound')!=='0')
const match=shallowRef<Match>(),info=shallowRef<Reply>({now:0}),loading=ref(true)
const me=computed(()=>match.value?.roster.find(p=>p.me))
const rank=computed(()=>[...match.value?.roster||[]].sort((a,b)=>b.points-a.points))
const ready=computed(()=>match.value?.roster.filter(p=>p.ready&&p.online).length||0)
const best=(k:string)=>info.value.best?.find(h=>h.game===k)?.points
const pending=ref(false),error=ref(''),paused=ref('')
let busy=false,disposed=false,retry=0,seq=0,delta=0,shortest=Infinity,needHistory=true,playing=false
let action:{op:string;args:object;close:boolean}|undefined
let queue:(Input&{at:number;n:number})[]=[]
const now=()=>performance.now()+delta
function toggle(){
  sound.value=!sound.value
  localStorage.setItem('0km:break:sound',sound.value?'1':'0')
  if(sound.value&&props.volume)void sharedAudioOutput().audio.resume()
}
function cue(m:Match,old?:Match){
  if(!sound.value||!props.volume||document.hidden)return
  const b=m.board,prev=old?.board
  if(m.phase==='done'&&old?.phase!=='done')chime(m.game,'finish',props.volume)
  else if(m.game==='draw'){
    if(m.correct>Number(old?.correct))chime('draw','hit',props.volume)
    else if(old&&m.ack>old.ack&&!m.roster.some(p=>p.me&&(p.solved||p.artist)))chime('draw','miss',props.volume)
  }else if(b&&prev){
    if(b.misses>prev.misses)chime(m.game,'miss',props.volume)
    else if(b.holds>prev.holds)chime(m.game,'hold',props.volume)
    else if(b.hits>prev.hits)chime(m.game,b.levelUp?'level':m.game==='blocks'?'clear':b.combo>1?'combo':'hit',props.volume)
  }
}
function send(input:Input){
  const m=match.value,at=Math.floor(now()-(m?.start||0))
  if(!m||m.phase!=='play'||at<0||(m.end&&at>=m.end-m.start)||queue.length>=40||pending.value)return
  queue.push({...input,at,n:++seq})
  void pump()
}
function command(op:string,args={},close=false){
  if(pending.value)return
  if(sound.value&&props.volume)void sharedAudioOutput().audio.resume().catch(()=>{})
  pending.value=true;action={op,args,close}
  void pump()
}
function exit(close:boolean){command('leave',{},close)}
async function refreshFocus(){
  const id=paused.value
  if(!id)return
  const f=await api<Focus>('/focus-sessions/'+id)
  if(!disposed&&store.focus?.id===id)store.setFocus(f.state==='ENDED'?null:f)
}
async function resume(){
  if(!paused.value||!props.canResume)return
  await refreshFocus()
  const f=store.focus
  if(f?.id===paused.value&&f.state==='PAUSED'){
    store.setFocus(await api<Focus>('/focus-sessions/'+f.id+'/resume','POST',{expectedVersion:f.version},crypto.randomUUID()))
  }
  paused.value=''
}
function receive(reply:Reply,before:number){
  const delay=performance.now()-before
  if(delay<=shortest+12){
    const estimate=reply.now-before-delay/2
    delta=shortest===Infinity?estimate:delta*.75+estimate*.25
    shortest=Math.min(shortest,delay)
  }
  const m=reply.match,old=match.value
  if(reply.best){info.value={...reply,match:undefined};needHistory=false}
  else if(reply.rooms)info.value={...info.value,rooms:reply.rooms}
  const changed=m?.id!==old?.id||m?.run!==old?.run||m?.round!==old?.round
  if(changed){queue=[];seq=m?.ack||0}
  if(m){
    if(m.offset&&old?.ink)m.ink=old.ink.concat(m.ink)
    queue=queue.filter(e=>e.n>m.ack)
    seq=Math.max(seq,m.ack)
    if(m.phase==='done'&&old?.phase!=='done')needHistory=true
    if(!changed)cue(m,old)
    if(m.paused&&m.paused!==paused.value){
      paused.value=m.paused
      void refreshFocus().catch(()=>{})
    }
    group.value=m.group
  }else if(old?.phase==='lobby'&&!pending.value)error.value='준비한 인원으로 시작했어요. 다음 판에 참여하세요.'
  const active=!!m&&(m.phase==='play'||m.phase==='between')
  if(active!==playing){playing=active;emit('playing',active)}
  match.value=m
  if(changed||m?.phase!==old?.phase)void nextTick(()=>{dialog.value?.focus({preventScroll:true});dialog.value?.scrollTo(0,0)})
}
// One request at a time. Retries carry the same input numbers, never a client score.
async function pump(){
  if(disposed||busy)return
  clearTimeout(retry)
  busy=true
  const job=action;action=undefined
  const m=match.value,events=queue.slice(0,20)
  const op=job?.op||(events.length?'input':'sync')
  let failed=false
  try{
    const before=performance.now()
    const data=await api<Reply>('/break','POST',{...props.source,match:m?.id,run:m?.run,round:m?.round,
      inkVersion:m?.inkVersion,offset:m?.ink?.length,op,events:op==='input'?events:undefined,history:needHistory||op==='leave',...job?.args},undefined,3000)
    if(disposed)return
    if(job||error.value.startsWith('연결')||data.match)error.value=''
    receive(data,before)
    if(job?.close&&!data.match){await resume();emit('close');return}
  }catch(e){
    failed=true
    error.value=e instanceof ApiError&&e.status>=400&&e.status<500?
      '참여 상태가 바뀌었어요. 방과 준비 상태를 확인하세요.':'연결 확인 중… 자동으로 다시 시도합니다.'
    if(job?.close){
      if(paused.value)try{await resume()}catch{ /* The normal focus control remains accessible. */ }
      emit('close');return
    }
  }finally{
    loading.value=false;busy=false
    if(job)pending.value=false
    const next=match.value
    if(!disposed)retry=window.setTimeout(pump,action?0:failed?800:queue.length||needHistory?0:
      next?.phase==='play'?(['blocks','draw'].includes(next.game)?125:330):
      next?.phase==='between'?175:next?850:group.value?1600:6000)
  }
}
function key(e:KeyboardEvent){
  if(!dialog.value?.open||e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return
  if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select,[role=textbox]')))return
  if(['KeyW','KeyA','KeyS','KeyD','KeyE'].includes(e.code)){e.stopPropagation();return}
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();exit(true);return}
  if(match.value?.phase==='play'&&(play.value?.key(e)||e.key.startsWith('Arrow'))){e.preventDefault();e.stopPropagation()}
}
function signal(){if(group.value||match.value)void pump()}
onMounted(()=>{
  dialog.value?.showModal()
  document.documentElement.classList.add('break-open')
  window.addEventListener('0km-break',signal)
  window.addEventListener('keydown',key,true)
  void pump()
})
onBeforeUnmount(()=>{
  disposed=true;clearTimeout(retry)
  window.removeEventListener('0km-break',signal)
  window.removeEventListener('keydown',key,true)
  document.documentElement.classList.remove('break-open')
  dialog.value?.close()
  if(playing)emit('playing',false)
})
function duration(k:string){
  if(k==='draw')return group.value?'1인당 50초':'연습 45초'
  return !group.value&&['tower','blocks'].includes(k)?'무제한':'20초'
}
</script>
<template>
<dialog ref="dialog" class="br" aria-label="0km 미니게임" @cancel.prevent="exit(true)" @keydown.stop @keyup.stop @pointerdown.stop @wheel.stop>
  <div class="br-top">
    <button v-if="match||journal" aria-label="게임 목록" @click="journal?journal=false:exit(false)"><ChevronLeft/></button>
    <span v-else class="br-mark"><Gamepad2/></span>
    <strong class="br-title">{{journal?'게임 기록':match?.phase==='play'?(match.mode==='trio'?'랜덤 3종 챌린지':match.group?'함께 하기':'혼자 하기'):match?catalog[match.mode].name:'미니게임'}}</strong>
    <small v-if="paused">집중 일시정지</small>
    <span class="br-spacer"/>
    <button v-if="!match&&!journal" aria-label="게임 기록" @click="journal=true"><HistoryIcon/><span>기록</span></button>
    <button :aria-label="sound?'게임 소리 끄기':'게임 소리 켜기'" :aria-pressed="sound" @click="toggle"><Volume2 v-if="volume&&sound"/><VolumeX v-else/></button>
    <button aria-label="공부로 돌아가기" @click="exit(true)"><X/></button>
  </div>
  <aside v-if="error" role="alert">{{error}}</aside>
  <div v-if="loading" class="br-center">게임을 준비하고 있어요…</div>
  <section v-else-if="journal" class="br-report">
    <h2>혼자 하기 최고 기록</h2>
    <div v-for="r in info.best" :key="r.game" class="br-row"><b>{{catalog[r.game].name}}</b><strong>{{r.game==='draw'?'연습 완료':format(r.game,r.points)}}</strong></div>
    <p v-if="!info.best?.length">혼자 한 판을 마치면 기록이 남아요.</p>
    <h2>최근 플레이</h2>
    <div v-for="r in info.recent" :key="r.finished" class="br-row">
      <small>{{new Date(r.finished).toLocaleDateString('ko-KR')}} {{r.legacy?'· 이전 규칙 ':''}} · {{r.shared?'함께':'혼자'}}</small>
      <b>{{catalog[r.game].name}}</b><strong>{{r.game==='draw'?(r.shared?(r.points<=2?r.points+'문제':format('draw',r.points)):'연습 완료'):format(r.game,r.points)}}</strong>
    </div>
  </section>
  <template v-else-if="!match">
    <div class="br-modes">
      <button :aria-pressed="!group" @click="group=false"><User/>혼자 하기</button>
      <button :aria-pressed="group" @click="group=true;pump()"><Users/>함께 하기 {{info.rooms?.length||''}}</button>
      <small>{{paused?'휴식 중':group?'같은 공간이나 비행에서 2~8명':'게임을 시작하면 집중 시간이 잠시 멈춰요.'}}</small>
    </div>
    <div v-if="group&&soloOnly" class="br-center"><Users/><h2>친구와 같은 비행에 탑승해 주세요.</h2><button class="br-go" @click="group=false">혼자 하기</button></div>
    <template v-else>
      <div v-if="group">
        <div v-for="r in info.rooms" :key="r.id" class="br-row">
          <b>{{catalog[r.game].name}}</b><span>{{r.host}} · {{r.count}}/8</span>
          <button :disabled="pending||r.running||r.count>=8" @click="command('join',{match:r.id})">{{r.running?'진행 중 · 다음 판 참여':r.count>=8?'가득 참':'참여하기'}}</button>
        </div>
      </div>
      <button class="br-trio" :key="String(group)" :disabled="pending" data-game="trio" @click="command('create',{game:'trio',group})">
        <span><small><Shuffle/> CHALLENGE &nbsp; / &nbsp; {{group?'2–8명':'1명'}}</small>
          <strong>랜덤 3종 챌린지</strong><span>서로 다른 세 게임 · 각 20초</span>
          <b>{{group?'방 만들기':'챌린지 시작'}} <MoveRight/></b></span>
        <span class="br-stack"><img v-for="k in ['giraffe','croc','leopard']" :key="k" :src="portrait(k)" alt=""/></span>
      </button>
      <div class="br-cards">
        <button v-for="k in games" :key="k" :data-game="k" :disabled="pending" @click="command('create',{game:k,group})">
          <span class="br-art"><Cover :game="k"/></span>
          <strong>{{catalog[k].name}}</strong>
          <small>{{k==='draw'&&!group?'제시어를 보고 그림 연습':teaser[k]}}</small>
          <span>{{group?'2–8명':'1명'}} · {{duration(k)}}<b>{{group?'방 만들기':'시작'}} →</b></span>
        </button>
      </div>
    </template>
  </template>
  <section v-else-if="match.phase==='lobby'" class="br-report">
    <small>LOBBY &nbsp; / &nbsp; {{match.roster.length}}명 참여 · 8명까지</small>
    <h2>같이 한 판 할까요?</h2>
    <p>같은 공간의 친구가 미니게임에서 참여할 수 있어요. 준비한 사람만 출발합니다.</p>
    <div class="br-row br-seat" :class="{ready:p.ready&&p.online}" v-for="p in match.roster" :key="p.id">
      <img :src="portrait(p.avatar)" alt=""/><b>{{p.name}} {{p.me?'· 나':''}}</b><strong><Check v-if="p.ready&&p.online" :size="15"/>{{!p.online?'연결 대기':p.host?'방장 · 준비 완료':p.ready?'준비 완료':'대기'}}</strong>
    </div>
    <button v-if="me?.host" class="br-go" :disabled="pending||ready<2" @click="command('start')">{{ready}}명으로 시작</button>
    <button v-else class="br-go" :disabled="pending" @click="command('ready',{ready:!me?.ready})">{{me?.ready?'준비 취소':'준비하기'}}</button>
  </section>
  <section v-else-if="match.phase==='done'&&me" class="br-report br-done">
    <small class="br-finish"><Trophy :size="18"/> FINISH &nbsp; / &nbsp; {{catalog[match.mode].name}}</small>
    <h2 v-if="match.mode==='draw'">{{!match.group?'연습 완료':match.order.length===2?'함께 맞힌 문제 '+match.correct+'개':'그림 릴레이 완료'}} · {{(match.played/1000).toFixed(1)}}초</h2>
    <h2 v-else>{{format(match.mode,me.points)}} <small v-if="match.mode==='trio'">/ 3,000점</small></h2>
    <p v-if="!group&&match.mode!=='draw'">개인 최고 {{format(match.mode,Math.max(best(match.mode)??me.points,me.points))}} <b v-if="me.record" class="br-record">신기록</b></p>
    <div v-for="p in rank" :key="p.id" class="br-row br-rank" :class="{mine:p.me}">
      <span v-if="group&&!(match.mode==='draw'&&match.order.length===2)">{{rank.filter(q=>q.points===p.points).length>1?'공동 ':''}}{{rank.findIndex(q=>q.points===p.points)+1}}위</span>
      <img :src="portrait(p.avatar)" alt=""/><b>{{p.name}} {{p.me?'· 나':''}}</b>
      <small v-if="match.mode==='trio'">{{p.results.map(r=>r.points).join(' + ')}}</small>
      <strong v-if="match.mode!=='draw'||group">{{format(match.mode,p.points)}}</strong>
    </div>
    <div v-for="(r,i) in me.results" :key="i" class="br-row br-detail">
      <span class="br-art" :data-game="r.game"><Cover :game="r.game"/></span>
      <b>{{r.word||catalog[r.game].name}}</b>
      <span v-if="r.game==='draw'">{{r.seconds}}초</span>
      <span v-else>{{r.hits}}{{catalog[r.game].unit}}
        <template v-if="r.game==='mole'"> · 정확도 {{Math.round(r.hits*100/Math.max(1,r.hits+r.misses))}}% · 가방 {{r.traps}}회</template>
        <template v-if="r.game==='blocks'"> · 보관/교환 {{r.holds}}회</template>
        <template v-if="r.game==='tower'"> · PERFECT {{r.perfect}}회</template>
        <template v-if="['gate','shop'].includes(r.game)"> · 오답 {{r.misses}}회</template>
        <template v-if="match.mode==='trio'"> · 원점수 {{format(r.game,r.raw)}}</template>
      </span>
      <strong v-if="match.mode==='trio'">→ {{r.points}}점</strong>
      <small v-if="r.combo||r.game==='tower'">최대 {{r.combo}}연속</small>
    </div>
    <p v-if="match.mode==='tower'">레벨 {{match.board.level}} · MISS {{match.board.misses}}회</p>
    <p v-if="match.mode==='signal'">{{match.board.attempts.map(ms=>ms<0?'부정 출발':ms?ms+' ms':'시간 초과').join('　/　')}}</p>
    <div class="br-actions">
    <button v-if="me.host" class="br-go" :disabled="pending" @click="command('again')">다시 하기</button>
    <small v-else>방장이 다시 하기를 누르면 대기실로 이동해요.</small>
    <button @click="exit(false)">다른 게임</button>
    <button @click="exit(true)">공부로 돌아가기</button>
    </div>
  </section>
  <Play v-else-if="me" ref="play" :key="match.run+match.round" :match="match" :me="me" :now="now" :best="best(match.game)" @send="send"/>
</dialog>
</template>
