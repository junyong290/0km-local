<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { concepts } from './catalog'
import { flightImage } from './coverImages'
import type { Page } from './passport'

const props = defineProps<{page: Page}>()
const emit = defineEmits<{ready:[photo: string, portrait: string]}>()
const Avatar = defineAsyncComponent({
  loader: () => import('./AvatarPreview.vue'),
  onError(_: Error, _retry, fail) { finish(''); fail() },
})
const cities: Record<string, string> = {
  GMP:'hangang-sunset', PUS:'gwangalli-ocean', CDG:'eiffel-atelier', ORY:'eiffel-atelier'
}
const slug = props.page.airport ? cities[props.page.airport] : props.page.slug
const background = ref(slug && concepts.some(s=>s.slug===slug)
  ? '/models/' + slug + '.jpg' : props.page.airport ? flightImage : '/media/archipelago-75.webp')
const outfit = computed(()=>props.page.outfit && {kind:'boy', ...props.page.outfit})
const loaded = ref(false), render = ref(false), portrait = ref(''), settled = ref(!outfit.value)
const start = window.setTimeout(()=>{render.value=true}, 180)
const timeout = window.setTimeout(()=>{
  if(!loaded.value) background.value=''
  finish('')
}, 14000)
function finish(url:string) {
  if(settled.value)return
  portrait.value=url
  settled.value=true
}
watch([loaded, settled, background],()=>{
  if((loaded.value || !background.value) && settled.value){
    clearTimeout(timeout)
    emit('ready',background.value,portrait.value)
  }
})
onBeforeUnmount(()=>{clearTimeout(start);clearTimeout(timeout)})
</script>
<template>
  <div class="keepsake" :aria-busy="(!loaded && !!background) || !settled">
    <img v-if="background" class="scenery" :src="background" @load="loaded=true" @error="background=''" alt=""/>
    <Avatar v-if="render && !settled && outfit" :outfit="outfit" motion="Idle" still-image @portrait="finish"/>
    <img v-if="portrait" class="traveller" :src="portrait" alt="공부할 때의 아바타"/>
    <span v-else-if="settled" class="watermark">0km</span>
  </div>
</template>
<style scoped>
.keepsake{position:relative;isolation:isolate;overflow:hidden;aspect-ratio:2/1;background:linear-gradient(155deg,#758497,#f2b896 66%,#674641);border-radius:5px}
.scenery{width:100%;height:100%;object-fit:cover}
.keepsake::after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,#22131f40,transparent 52%);box-shadow:inset 0 0 0 1px #30251930}
.traveller{position:absolute;z-index:1;height:115%;width:auto;max-width:none;left:44%;transform:translateX(-50%);bottom:-6%;filter:drop-shadow(1px 4px 4px #281b204d)}
.watermark{position:absolute;z-index:1;inset:0;display:grid;place-items:center;color:#fffaf4;font:italic bold 42px Georgia,serif;text-shadow:0 3px 14px #30212c}
</style>
