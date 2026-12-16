<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {useRouter,onBeforeRouteLeave} from 'vue-router'
import {BookOpen, Check, ChevronLeft, ChevronRight, CircleCheck, Clock3, MapPin, PenLine, Plane, Plus, Timer} from 'lucide-vue-next'
import {api,errorText} from './api'
import {weekday,shiftDay,isoDay,shortDate} from './departure'
import {journalDraft,today,timeLabel,type Plan,type Tasks,type Task,type DayData} from './diary'
import {useStudio} from './store'
import TaskRow from './TaskRow.vue'
import PlanShelf from './PlanShelf.vue'

const props=defineProps<{tasks:Tasks; visible:boolean; busy:boolean; finished:string}>()
const emit=defineEmits<{start:[plan?:Plan];passport:[id:string]}>()
const store=useStudio(), router=useRouter()
const current=ref(today()),day=ref(current.value),month=computed(()=>day.value.slice(0,7))
const data=shallowRef<DayData>(),issue=ref(''),loading=ref(false)
const draft=shallowRef<ReturnType<typeof journalDraft>>()
const drafts=new Map<string,ReturnType<typeof journalDraft>>()
const plans=ref<Plan[]>([]), planId=ref(''), newTitle=ref(''), newKey=ref(crypto.randomUUID())
const picked=ref(''), options=ref(false), preview=ref(false), adding=ref<HTMLInputElement>()
const monthGrid=computed(()=>{
  const first=month.value+'-01', lead=weekday(first)
  const days=new Date(Date.UTC(+first.slice(0,4),+first.slice(5,7),0)).getUTCDate()
  return Array.from({length:Math.ceil((lead+days)/7)*7},(_,i)=>shiftDay(first,i-lead))
})
const tasksForDay=computed(()=>props.tasks.rows.filter(t=>t.scheduled===day.value))
const todo=computed(()=>tasksForDay.value.filter(t=>!t.done))
const done=computed(()=>props.tasks.rows.filter(t=>t.done && (t.scheduled===day.value || t.completedOn===day.value)))
const unscheduled=computed(()=>props.tasks.rows.filter(t=>!t.scheduled && !done.value.includes(t)))
const chosen=computed(()=>props.tasks.rows.find(t=>!t.done && t.id===picked.value && (!t.scheduled || t.scheduled===day.value)))
const plan=computed(()=>plans.value.find(p=>p.id===(chosen.value?.planId || props.tasks.pending?.planId || planId.value)))
const perDay=computed(()=>{
  const days=new Map<string,{count:number;done:number;seconds:number}>()
  function item(d:string){
    if(!days.has(d))days.set(d,{count:0,done:0,seconds:0})
    return days.get(d)!
  }
  for(const t of props.tasks.rows)if(t.scheduled){
    const row=item(t.scheduled)
    row.count++
    if(t.done)row.done++
  }
  for(const row of data.value?.days??[])item(row.date).seconds=row.focusedSeconds
  return days
})
const visitSeconds=computed(()=>data.value?.visits.reduce((n,row)=>n+row.focusedSeconds,0)??0)
const seconds=computed(()=>perDay.value.get(day.value)?.seconds || 0)
function brief(n:number){
  if(n<60)return n+'초'
  if(n<3600)return Math.floor(n/60)+'분'
  return Math.floor(n/3600)+'h '+Math.floor(n%3600/60)+'m'
}
function move(n:number){
  const first=new Date(month.value+'-01T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth()+n)
  day.value=isoDay(first.getTime())
}
function pick(t:Task){
  picked.value=picked.value===t.id?'':t.id
  options.value=false
}
let request=0, planRequest=0
async function loadPlans(){
  const n=++planRequest
  try{
    const rows=await api<Plan[]>('/me/plans')
    if(n===planRequest){
      plans.value=rows
      if(!rows.some(p=>p.id===planId.value))planId.value=''
    }
  }catch(e){issue.value=errorText(e)}
}
async function load(reset=false){
  const selected=day.value,n=++request
  if(reset){
    void draft.value?.flush()
    data.value=undefined
    draft.value=undefined
    preview.value=options.value=false
    picked.value=''
    for(const [id,d] of drafts)if(!d.dirty())drafts.delete(id)
  }
  loading.value=true
  issue.value=''
  try{
    const page=await api<DayData>('/me/diary?day='+selected)
    if(n!==request)return
    data.value=page
    const previous=drafts.get(selected)
    if(!previous || (!previous.dirty() && (previous!==draft.value || (page.entry?.revision??0)>previous.revision()))){
      drafts.set(selected,journalDraft(selected,page.entry))
    }
    draft.value=drafts.get(selected)
  }catch(e){if(n===request)issue.value=errorText(e)}
  finally{if(n===request)loading.value=false}
}
watch(day,()=>{void load(true)},{immediate:true,flush:'sync'})
watch([()=>props.tasks.changed,()=>props.finished,()=>store.focus?.state,()=>props.visible],()=>{
  if(!props.visible){void draft.value?.flush();return}
  void load()
  void loadPlans()
})
void loadPlans()
const timer=window.setInterval(()=>{
  const was=current.value
  current.value=today()
  if(was!==current.value && day.value===was)day.value=current.value
  if(props.visible && store.focus?.state==='FOCUS' && !document.hidden && !loading.value)void load()
},30000)
function warn(e:BeforeUnloadEvent){
  if([...drafts.values()].some(d=>d.dirty()))e.preventDefault()
}
window.addEventListener('beforeunload',warn)
onBeforeRouteLeave(async()=>{
  for(const [key,d] of drafts){
    if(!d.dirty())continue
    await d.flush()
    if(d.dirty() && !window.confirm(key+' 일기가 아직 저장되지 않았어요. 저장하지 않고 이동할까요?'))return false
  }
})
onBeforeUnmount(()=>{
  window.removeEventListener('beforeunload',warn)
  clearInterval(timer)
  request++
  void draft.value?.flush()
})
watch([newTitle,planId,day],()=>{newKey.value=crypto.randomUUID()})
async function add(){
  const title=newTitle.value.trim()
  if(!title)return
  const key=newKey.value
  const ok=await props.tasks.change(()=>api('/me/diary/tasks','POST',{
    title,scheduled:day.value,planId:planId.value || undefined
  },key))
  if(ok && key===newKey.value){
    newTitle.value=''
    await nextTick()
    adding.value?.focus()
  }
}
async function prepare(destination:string){
  const item=chosen.value
  if(item && !await props.tasks.choose(item))return
  options.value=false
  if(store.focus)return
  if(destination)await router.push(destination)
  else emit('start',plan.value)
}
function titles(ids:string[]){
  return ids.map(id=>props.tasks.rows.find(t=>t.id===id)).filter((t):t is Task=>!!t)
}
</script>
<template>
  <div class="dy dy-grid">
    <div class="dy-stack">
      <section class="dy-card dy-calendar" aria-label="월간 캘린더">
        <div class="dy-head">
          <h2>{{month.slice(0,4)}}년 {{Number(month.slice(5))}}월</h2>
          <div class="dy-tools">
            <button aria-label="이전 달" @click="move(-1)"><ChevronLeft :size="18"/></button>
            <button class="dy-today" @click="day=current=today()">오늘</button>
            <button aria-label="다음 달" @click="move(1)"><ChevronRight :size="18"/></button>
          </div>
        </div>
        <div class="dy-week"><span v-for="s in '일월화수목금토'" :key="s">{{s}}</span></div>
        <div class="dy-dates">
          <button v-for="d in monthGrid" :key="d" :data-day="d" :aria-pressed="d===day"
            :class="{'is-out':!d.startsWith(month),'is-now':d===current}"
            :aria-current="d===current?'date':undefined" @click="day=d">
            <strong>{{Number(d.slice(-2))}}</strong>
            <template v-if="d.startsWith(month)">
              <span v-if="perDay.get(d)?.count" class="dy-count">{{perDay.get(d)?.done}}/{{perDay.get(d)?.count}}</span>
              <small v-if="perDay.get(d)?.seconds">{{brief(perDay.get(d)!.seconds)}}</small>
              <i v-if="d===day && draft ? (draft.text.title||draft.text.body) : data?.written.includes(d)" aria-label="일기 있음"/>
            </template>
          </button>
        </div>
        <div class="dy-key"><span><CircleCheck :size="14"/>완료 / 예정</span><span><Clock3 :size="14"/>집중 시간</span><span><i/>일기</span></div>
      </section>
      <section class="dy-card dy-visits">
        <div class="dy-head"><h3>공부 기록</h3><strong>{{timeLabel(seconds)}}</strong></div>
        <small v-if="seconds!==visitSeconds">하루 합계에는 각 기록의 1초 미만 시간도 더해요.</small>
        <p v-if="!loading && !data?.visits.length">이날 기록된 공부가 없어요.</p>
        <article v-for="v in data?.visits" :key="v.id">
          <div class="dy-head">
            <strong><Plane v-if="v.airport" :size="16"/><MapPin v-else :size="16"/>
              {{v.destination||v.airport||v.spaceName||'나의 공부 공간'}}</strong>
            <span>{{timeLabel(v.focusedSeconds)}}</span>
          </div>
          <div class="dy-route">
            <small v-if="v.airport">{{v.origin}} → {{v.airport}}</small>
            <button v-if="v.state==='ENDED'" class="dy-link" @click="emit('passport',v.id)">
              <BookOpen :size="15"/> 여권 보기 <ChevronRight :size="14"/>
            </button>
            <small v-else>{{v.state==='PAUSED'?'일시정지':'공부 중'}}</small>
          </div>
          <p v-for="t in titles(v.itemIds)" :key="t.id"><Check v-if="t.done" :size="14"/>{{t.title}}</p>
        </article>
      </section>
      <PlanShelf :plans="plans" :tasks="tasks" @choose="id=>{planId=id;adding?.focus()}"/>
    </div>
    <div class="dy-stack">
      <section class="dy-card dy-list">
        <div class="dy-head">
          <div><span class="dy-kicker">{{shortDate(day)}}</span><h2>{{day===current?'오늘의 할 일':'할 일'}}</h2></div>
          <span class="dy-total">{{perDay.get(day)?.done||0}} / {{tasksForDay.length}} 완료</span>
        </div>
        <div class="dy-meter"><i :style="{width:((perDay.get(day)?.done||0)/Math.max(1,tasksForDay.length)*100)+'%'}"/></div>
        <form class="dy-add" @submit.prevent="add">
          <input ref="adding" v-model="newTitle" aria-label="새 할 일" maxlength="160" placeholder="할 일을 입력하세요" required/>
          <button aria-label="할 일 추가" class="dy-accent" :disabled="!newTitle.trim()||tasks.busy"><Plus :size="18"/>추가</button>
        </form>
        <select v-if="plans.some(p=>p.title!=='나의 할 일')" v-model="planId" aria-label="공부 계획">
          <option value="">나의 할 일</option>
          <option v-for="p in plans.filter(x=>x.title!=='나의 할 일')" :key="p.id" :value="p.id">{{p.title}} · {{p.goalMinutes}}분</option>
        </select>
        <p v-if="!todo.length && !loading">{{tasksForDay.length?'예정한 일을 모두 마쳤어요.':'할 일을 추가하거나 바로 공부를 시작하세요.'}}</p>
        <small v-if="todo.length && !chosen" class="dy-instruction">할 일 이름을 누르면 공부할 항목을 선택할 수 있어요.</small>
        <TaskRow v-for="t in todo" :item="t" :key="t.id" :tasks="tasks" :selected="chosen?.id===t.id" @select="pick(t)"/>
        <details v-if="unscheduled.length">
          <summary>날짜 미정 · {{unscheduled.length}}</summary>
          <TaskRow v-for="t in unscheduled" :item="t" :key="t.id" :tasks="tasks" :selected="chosen?.id===t.id" @select="pick(t)"/>
        </details>
        <div v-if="done.length" class="dy-done">
          <h4>완료한 일 · {{done.length}}</h4>
          <TaskRow v-for="t in done" :item="t" :key="t.id" :tasks="tasks"/>
        </div>
        <div v-if="tasks.pending && !store.focus" class="dy-head dy-pending">
          <small>다음 공부 · {{tasks.pending.title}}</small><button @click="tasks.clear(tasks.pending)">선택 해제</button>
        </div>
        <button v-if="!store.focus" class="dy-start dy-accent" :disabled="busy||tasks.busy" :aria-expanded="options" @click="options=!options">
          <Timer :size="17"/>{{chosen?'이 할 일로 공부 시작':'공부 시작'}}
        </button>
        <button v-else-if="chosen" class="dy-start dy-accent" :disabled="tasks.busy || !!chosen.linked" @click="prepare('')">
          {{chosen.linked?'이번 공부에 연결됨':'이번 공부에 연결'}}
        </button>
        <div v-if="options && !store.focus" class="dy-where">
          <button :disabled="tasks.busy" @click="prepare('/explore')"><MapPin :size="16"/>공간 탐색</button>
          <button :disabled="tasks.busy" @click="prepare('/flight')"><Plane :size="16"/>비행</button>
          <button :disabled="tasks.busy" @click="prepare('')">여기서 시작</button>
        </div>
      </section>
      <p v-if="issue" role="alert">{{issue}} <button @click="load()">다시 시도</button></p>
      <section v-if="draft" :key="day" class="dy-card dy-entry">
        <div class="dy-head">
          <h3><PenLine :size="17"/> 일기</h3>
          <span role="status">{{draft.status.value}}</span>
          <button v-if="draft.status.value==='저장 실패'" @click="draft.retry">재시도</button>
          <button :aria-pressed="preview" @click="preview=!preview">{{preview?'편집':'미리보기'}}</button>
        </div>
        <template v-if="!preview">
          <input v-model="draft.text.title" aria-label="일기 제목" placeholder="제목" @blur="draft.flush"
            @compositionstart="draft.composition(true)" @compositionend="draft.composition(false)"/>
          <textarea v-model="draft.text.body" rows="6" aria-label="일기 본문" placeholder="오늘의 이야기를 적어 보세요."
            @blur="draft.flush" @compositionstart="draft.composition(true)" @compositionend="draft.composition(false)"/>
          <small># 제목 &nbsp; · &nbsp; - 목록</small>
        </template>
        <div v-else class="dy-prose">
          <h3>{{draft.text.title}}</h3>
          <template v-for="(line,i) in draft.text.body.split('\n')" :key="i">
            <h4 v-if="line.startsWith('# ')">{{line.slice(2)}}</h4>
            <div v-else-if="line.startsWith('- ')">• {{line.slice(2)}}</div>
            <div v-else>{{line || ' '}}</div>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
