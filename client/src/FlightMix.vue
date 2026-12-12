<script setup lang="ts">
import ThemeSwitch from './ThemeSwitch.vue'
import { sound, blockedSound, soundNote, toggleSound, preset } from './flightSound'
import { tracks, emptyMix } from './soundMix'
function recommend() {
  const mix = emptyMix()
  mix.master = sound.mix.master
  mix.tracks.engine = { on: true, volume: 0.82 }
  sound.mix = mix
}
</script>
<template>
  <section class="sound-mix" aria-label="개인 환경음 믹서">
    <div>
      <b>비행 사운드</b
      ><button :aria-pressed="sound.enabled && !blockedSound" @click="toggleSound">
        {{ sound.enabled && !blockedSound ? '전체 음소거' : '소리 켜기' }}
      </button>
    </div>
    <label
      >전체 음량 {{ Math.round(sound.mix.master * 100) }}%<input
        aria-label="전체 음량"
        type="range"
        min="0"
        max="1"
        step=".01"
        v-model.number="sound.mix.master"
    /></label>
    <label>기내 차임 {{ Math.round(sound.chime * 100) }}%<input aria-label="기내 차임" type="range" min="0" max="1" step=".01" v-model.number="sound.chime" /></label>
    <label>절취음<input type="range" min="0" max="1" step=".01" v-model.number="sound.fx" /></label>
    <div v-for="[id, label] in tracks" :key="id">
      <label><input type="checkbox" v-model="sound.mix.tracks[id].on" />{{ label }}</label>
      <input
        type="range"
        :aria-label="label + ' 음량'"
        min="0"
        max="1"
        step=".01"
        v-model.number="sound.mix.tracks[id].volume"
      />
    </div>
    <div>
      <button @click="recommend">공간 추천</button><button @click="preset(true)">프리셋 저장</button
      ><button @click="preset(false)">불러오기</button>
    </div>
    <small role="status">{{ soundNote }}</small>
    <div class="theme-option">화면 테마 <ThemeSwitch/></div>
  </section>
</template>
<style scoped>
.sound-mix {
  display: grid;
  gap: 0.55rem;
  min-width: min(262px, 70vw);
  padding: 0.65rem;
  color: #f3f0ea;
}
.sound-mix > div,
.sound-mix > label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
input {
  accent-color: #ffb08a;
  max-width: 42vw;
}
button {
  color: inherit;
  padding: 0.45rem;
  background: #ffffff15;
  border: 1px solid #ffffff30;
  border-radius: 14px;
}
</style>
