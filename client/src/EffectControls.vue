<script setup lang="ts">
import { ref } from 'vue'
import { useInteractionAudio } from './interactionAudio'
const { prefs, enable, volume, play } = useInteractionAudio()
const message = ref(''), busy = ref(false)
async function toggle() {
  if (busy.value) return
  busy.value = true
  const on = !prefs.value.enabled
  const ok = await enable(on)
  message.value = ok ? '' : '효과음을 켤 수 없습니다. 다시 눌러주세요.'
  if (ok && on) void play('ui')
  busy.value = false
}
</script>
<template>
  <div class="effect-controls" aria-label="개인 조작 효과음">
    <button type="button" :disabled="busy" :aria-pressed="prefs.enabled" @click="toggle">
      {{ prefs.enabled ? '효과음 끄기' : '효과음 켜기' }}
    </button>
    <label>효과음 음량<input aria-label="효과음 음량" type="range" min="0" max="1" step=".01"
      :value="prefs.volume" @input="volume(Number(($event.target as HTMLInputElement).value))" /></label>
    <slot />
    <small v-if="message" role="status">{{ message }}</small>
  </div>
</template>
<style scoped>
.effect-controls { display: flex; flex-wrap: wrap; gap: .35rem .6rem; align-items: center; }
.effect-controls button { font: inherit; color: inherit; background: transparent; border: 1px solid #8b999677; border-radius: 7px; padding: .35rem .5rem; }
.effect-controls label { display: flex; align-items: center; gap: .35rem; font-size: .8rem; }
.effect-controls input[type=range] { width: 4.5rem; accent-color: #bc824c; }
.effect-controls small { flex-basis: 100%; }
</style>
