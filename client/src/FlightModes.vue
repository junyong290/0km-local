<script setup lang="ts">
import StudyCode from './StudyCode.vue'
import {nextTick} from 'vue'
import {useRouter} from 'vue-router'
import {ArrowRight, Check, UserRound, UsersRound} from 'lucide-vue-next'
import AtlasCover from './AtlasCover.vue'
import './flight-modes.css'

const props=defineProps<{together?:boolean}>()
const router=useRouter()
const options=[
  {en:'SOLO FLIGHT',name:'혼자 비행',icon:UserRound,description:'나만의 좌석에서 원하는 시간만큼 집중하세요.',detail:'목적지 선택 · 자유로운 출발 · 나만의 공부 시간'},
  {en:'TOGETHER FLIGHT',name:'친구와 비행',icon:UsersRound,description:'같은 비행기에 탑승해 친구들과 함께 집중하세요.',detail:'출발 예약 · 탑승권 보내기 · 카카오톡 초대'}
]
async function choose(shared:boolean){
  if(shared!==!!props.together)await router.push(shared?'/study-flights':'/flight')
  await nextTick()
  requestAnimationFrame(()=>{
    const row=document.getElementById('flight-modes')
    row?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    row?.scrollIntoView({block:'start',behavior:document.documentElement.hasAttribute('data-still')||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  })
}
</script>
<template>
 <AtlasCover view="flight">
   <button class="btn solo-action" @click="choose(false)"><UserRound :size="16"/>혼자 비행하기</button>
   <button class="btn pair-action" @click="choose(true)"><UsersRound :size="17"/>친구와 비행하기</button>
 </AtlasCover>
 <div id="flight-modes" role="group" aria-label="비행 방식">
   <button v-for="(o,i) in options" :key="o.en" :aria-pressed="!!together===!!i" @click="choose(!!i)">
     <span class="fm-icon"><component :is="o.icon" :size="21"/></span>
     <span class="fm-copy"><small>{{o.en}}</small><strong>{{o.name}}</strong>
       <span>{{o.description}}</span><span class="fm-detail">{{o.detail}}</span>
     </span>
     <span class="fm-direction"><Check v-if="!!together===!!i" :size="16"/><ArrowRight v-else :size="16"/></span>
   </button>
 </div>
 <StudyCode/>
</template>
