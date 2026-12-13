<script setup lang="ts">
import { computed } from 'vue'
import { Send, Plane, UsersRound, Orbit, BookOpen } from 'lucide-vue-next'
const props=defineProps<{view:'flight'|'salon'|'journal'|'collection'|'mate'}>()
const local=import.meta.env.DEV && ['localhost','127.0.0.1'].includes(location.hostname)
const art={
  flight:{src:local?'/media/departure.jpg':'/media/archipelago-75.webp',icon:Plane,label:'0km AIRWAYS',title:'다음 목적지',line:'얼마나 집중할지 정하면, 그 시간에 맞는 노선을 찾아드려요.'},
  salon:{src:'/art/atlas/salon.webp',icon:UsersRound,label:'COMMUNITY',title:'커뮤니티',line:'마음에 든 창가 자리나 오늘의 공부 이야기를 나눠 보세요.'},
  journal:{src:'/art/atlas/logbook.svg',icon:BookOpen,label:'STUDY JOURNAL',title:'내 기록',line:'오늘의 집중 시간부터 지난 여행까지, 나의 공부 일지.'},
  collection:{src:'/art/atlas/collection.webp',icon:Orbit,label:'AVATAR STUDIO',title:'아바타 스튜디오',line:'함께 떠날 캐릭터를 고르고 여행에 어울리는 옷을 입혀 보세요.'},
  mate:{src:'/mate/sky.webp',icon:Send,label:'0km MATE',title:'호두의 항공 우편',line:'PDF에 내 정보와 서명을 채우는 AI 문서 비서. 작성한 사본은 내 PC에 저장해요.'},
}
const current=computed(()=>art[props.view])
</script>
<template>
  <div :class="['edition','edition-'+view]">
    <picture>
      <source v-if="view==='salon'||view==='collection'" media="(max-width: 580px)" :srcset="current.src.replace('.webp','-sm.webp')"/>
      <img :src="current.src" class="edition-photo" alt="" fetchpriority="high" decoding="async"/>
    </picture>
    <template v-if="view==='mate'">
      <svg class="air-mail" viewBox="0 0 680 340" aria-hidden="true" fill="none">
        <path d="M5 310C70 190 244 255 186 196S105 279 262 182 440 35 544 85" stroke="#fff6e1" stroke-width="2" stroke-dasharray="6 8"/>
        <path d="M518 97L640 36 566 149 556 109Z" fill="#fff8e9"/>
        <path d="M556 109L640 36 566 149Z" fill="#d49970"/>
        <path d="M570 114L640 36 616 133Z" fill="#ffead1"/>
      </svg>
      <img class="postmaster" src="/mate/hodu-approved.webp" alt="기장 모자를 쓰고 우편 가방을 멘 호두"/>
    </template>
    <div class="edition-copy">
      <span class="route-mark"><component :is="current.icon" :size="16"/>{{ current.label }}</span>
      <h1 :id="view==='flight'?'departure-board':undefined">{{ current.title }}</h1>
      <p>{{ current.line }}</p>
      <div v-if="$slots.default" class="edition-actions"><slot /></div>
    </div>
  </div>
</template>
