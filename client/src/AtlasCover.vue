<script setup lang="ts">
import HeroBanner from './HeroBanner.vue'
import { computed } from 'vue'
import { Send, Plane, UsersRound, Orbit, BookOpen } from 'lucide-vue-next'
import { flightImage, mailImage, mailSet, mailSizes } from './coverImages'
const props=defineProps<{view:'flight'|'salon'|'journal'|'collection'|'mate'}>()

const art={
  flight:{src:flightImage,icon:Plane,label:'0km AIRWAYS',title:'다음 목적지',line:'얼마나 집중할지 정하면, 그 시간에 맞는 노선을 찾아드려요.'},
  salon:{src:'/art/atlas/salon.webp',icon:UsersRound,label:'COMMUNITY',title:'커뮤니티',line:'마음에 든 창가 자리나 오늘의 공부 이야기를 나눠 보세요.'},
  journal:{src:'/art/atlas/logbook.svg',icon:BookOpen,label:'STUDY JOURNAL',title:'내 기록',line:'오늘의 집중 시간부터 지난 여행까지, 나의 공부 일지.'},
  collection:{src:'/art/atlas/collection.webp',icon:Orbit,label:'AVATAR STUDIO',title:'아바타 스튜디오',line:'함께 떠날 캐릭터를 고르고 여행에 어울리는 옷을 입혀 보세요.'},
  mate:{src:mailImage,icon:Send,label:'0km MATE',title:'호두의 항공 우편',line:'신청서 작성부터 파일 발송까지, 바탕화면 위 작은 우체국에서 호두가 도와드려요.'},
}
const current=computed(()=>art[props.view])
const responsive = computed(() => {
  if (props.view === 'mate') return { srcset: mailSet, sizes: mailSizes }
  if (props.view === 'salon' || props.view === 'collection') {
    const src = current.value.src
    return {
      srcset: `${src.replace('.webp', '-sm.webp')} 880w, ${src} 2400w`,
      sizes: '(max-width: 660px) max(540px, 100vw), (max-width: 1500px) 90vw, 1400px',
    }
  }
  return {}
})
</script>

<template>
  <HeroBanner :class="['edition','edition-'+view]" :src="current.src" v-bind="responsive"
    :title="current.title" :description="current.line" :heading-id="view==='flight'?'departure-board':undefined">
    <template #label><component :is="current.icon" :size="14"/>{{ current.label }}</template>
    <slot />
  </HeroBanner>
</template>
