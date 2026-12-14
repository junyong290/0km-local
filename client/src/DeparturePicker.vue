<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref} from 'vue'
import {CalendarDays, ChevronLeft, ChevronRight, Clock3, X} from 'lucide-vue-next'
import {daySlots, instant, nextSlot, pad, shiftDay, shortDate, slotIndex, wall, weekday} from './departure'

const props=defineProps<{now:number; horizon:number; zone:string; local:string}>()
const emit=defineEmits<{pick:[local:string]}>()
const popup=ref<HTMLDialogElement>()
const closing=ref(false), chosen=ref(''), index=ref(0)
const today=computed(()=>wall(props.now,props.zone).slice(0,10))
const last=computed(()=>wall(props.now+props.horizon,props.zone).slice(0,10))
const selected=computed(()=>instant(props.local,props.zone))
const allowed=(time:number)=>time>props.now&&time<=props.now+props.horizon
const valid=computed(()=>allowed(selected.value))
const shortcuts=[5,10,30,60]
const minuteBoundary=computed(()=>Math.ceil(props.now/60000)*60000)
const quick=computed(()=>shortcuts.map(m=>nextSlot(minuteBoundary.value,props.zone,m)))
const month=computed(()=>chosen.value.slice(0,7))
const first=computed(()=>month.value+'-01')
const days=computed(()=>{
  if(!chosen.value)return []
  const lead=weekday(first.value)
  return Array.from({length:42},(_,i)=>shiftDay(first.value,i-lead)).filter((d,i)=>i<35||shiftDay(first.value,35-lead).startsWith(month.value))
})
const slots=computed(()=>chosen.value?daySlots(chosen.value,props.zone):[])
const hour=computed(()=>Math.floor(index.value/12))
const minute=computed(()=>index.value%12*5)
const draft=computed(()=>chosen.value+'T'+pad(hour.value)+':'+pad(minute.value))
const canApply=computed(()=>allowed(slots.value[index.value]))
const allowedHours=computed(()=>Array.from({length:24},(_,h)=>slots.value.slice(h*12,h*12+12).some(allowed)))
function choose(d:string,desired=index.value){
  chosen.value=d
  index.value=allowed(slots.value[desired])?desired:slots.value.findIndex(allowed)
  if(index.value<0)index.value=0
}
function chooseHour(h:number){
  const desired=h*12+index.value%12
  index.value=allowed(slots.value[desired])?desired:slots.value.findIndex((t,i)=>Math.floor(i/12)===h&&allowed(t))
}
async function open(){
  const start=valid.value?props.local:nextSlot(props.now,props.zone)
  choose(start.slice(0,10),slotIndex(start))
  await nextTick()
  popup.value?.showModal()
  focusDay()
}
function focusDay(){
  nextTick(()=>popup.value?.querySelector<HTMLButtonElement>('.dt-days [aria-pressed=true]')?.focus({preventScroll:true}))
}
function moveMonth(n:number){
  const d=new Date(first.value)
  d.setUTCMonth(d.getUTCMonth()+n)
  const target=d.toISOString().slice(0,10)
  choose(target<today.value?today.value:target)
}
function keyDay(e:KeyboardEvent){
  const moves:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday(chosen.value),End:6-weekday(chosen.value)}
  if(!(e.key in moves))return
  e.preventDefault()
  const day=shiftDay(chosen.value,moves[e.key])
  if(day>=today.value&&day<=last.value&&daySlots(day,props.zone).some(allowed)){choose(day);focusDay()}
}
function keyTime(e:KeyboardEvent){
  const moves:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-6,ArrowDown:6}
  if(!(e.key in moves))return
  e.preventDefault()
  const list=Array.from((e.currentTarget as HTMLElement).querySelectorAll('button'))
  for(let i=list.indexOf(e.target as HTMLButtonElement)+moves[e.key];list[i];i+=moves[e.key]){
    if(!list[i].disabled){list[i].click();list[i].focus();break}
  }
}
let timeout=0
function close(apply=false){
  if(closing.value)return
  if(apply&&canApply.value)emit('pick',draft.value)
  closing.value=true
  timeout=window.setTimeout(()=>{popup.value?.close();closing.value=false},matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.hasAttribute('data-still')?0:150)
}
onBeforeUnmount(()=>clearTimeout(timeout))
</script>
<template>
 <div class="depart" v-if="local">
  <button type="button" class="dt-current" aria-haspopup="dialog" @click="open">
    <CalendarDays :size="19"/><span>{{shortDate(local.slice(0,10))}}</span>
    <strong>{{local.slice(11)}}</strong><ChevronRight :size="17"/>
  </button>
  <div class="dt-fast" role="group" aria-label="빠른 출발 시간">
    <button type="button" v-for="(m,i) in shortcuts" :key="m" :aria-pressed="local===quick[i]" @click="emit('pick',quick[i])">
      {{m===60?'1시간':m+'분'}} 후<span>{{quick[i].slice(0,10)!==today?'내일 ':''}}{{quick[i].slice(11)}}</span>
    </button>
    <button type="button" aria-haspopup="dialog" @click="open">직접 선택</button>
  </div>
  <small v-if="!valid" role="alert">예약 가능한 5분 단위의 미래 시각을 다시 선택해 주세요.</small>
  <Teleport to="body">
   <dialog ref="popup" class="dt-panel" :class="{closing}" aria-labelledby="departure-title" @cancel.prevent="close()" @click.self="close()">
    <div class="dt-body">
      <header><h2 id="departure-title">출발 일시 선택</h2><button type="button" aria-label="닫기" @click="close()"><X :size="19"/></button></header>
      <div class="dt-columns" v-if="chosen">
        <section>
          <div class="dt-month">
            <button type="button" :disabled="month<=today.slice(0,7)" aria-label="이전 달" @click="moveMonth(-1)"><ChevronLeft :size="18"/></button>
            <strong aria-live="polite">{{month.slice(0,4)}}년 {{Number(month.slice(5))}}월</strong>
            <button type="button" :disabled="month>=last.slice(0,7)" aria-label="다음 달" @click="moveMonth(1)"><ChevronRight :size="18"/></button>
          </div>
          <div class="dt-days" role="group" aria-label="출발 날짜" @keydown="keyDay">
            <span v-for="w in '일월화수목금토'" :key="w">{{w}}</span>
            <button v-for="d in days" type="button" :key="d" :aria-label="d" :aria-current="d===today?'date':undefined"
              :aria-pressed="d===chosen" :tabindex="d===chosen?0:-1" :class="{outside:!d.startsWith(month)}"
              :disabled="d<today||d>last||((d===today||d===last)&&!daySlots(d,zone).some(allowed))" @click="choose(d)">{{Number(d.slice(8))}}</button>
          </div>
        </section>
        <section class="dt-time">
          <h3><Clock3 :size="16"/> 시 <span>24시간제</span></h3>
          <div class="dt-grid" role="group" aria-label="시" @keydown="keyTime">
            <button type="button" v-for="(_,h) in 24" :key="h" :disabled="!allowedHours[h]" :aria-pressed="h===hour"
              :tabindex="h===hour||(!allowedHours[hour]&&h===allowedHours.indexOf(true))?0:-1" @click="chooseHour(h)">{{pad(h)}}</button>
          </div>
          <h3>분 <span>5분 단위</span></h3>
          <div class="dt-grid" role="group" aria-label="분" @keydown="keyTime">
            <button type="button" v-for="(_,i) in 12" :key="i" :disabled="!allowed(slots[hour*12+i])" :aria-pressed="i*5===minute"
              :tabindex="i*5===minute||(!canApply&&i===slots.slice(hour*12,hour*12+12).findIndex(allowed))?0:-1" @click="index=hour*12+i">{{pad(i*5)}}</button>
          </div>
        </section>
      </div>
      <footer><div aria-live="polite"><strong v-if="chosen">{{shortDate(chosen)}} · {{draft.slice(11)}}</strong><span>{{zone}}</span></div>
        <button type="button" class="dt-apply" :disabled="!canApply" @click="close(true)">선택 완료</button>
      </footer>
    </div>
   </dialog>
  </Teleport>
 </div>
</template>
