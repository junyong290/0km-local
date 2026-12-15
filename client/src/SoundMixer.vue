<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useStudio } from './store'
import EffectControls from './EffectControls.vue'
import {
  tracks,
  cleanMix,
  emptyMix,
  acquireAudio,
  unlockAudio,
  applyMix,
  releaseAudio,
  audioState,
  soundIntention,
  type Track,
} from './soundMix'
const props = defineProps<{ scene: string }>(),
  store = useStudio()
const key = () => '0km:sound:5.2:' + (store.me?.id || 'guest')
function read(suffix: string) {
  try {
    return JSON.parse(localStorage.getItem(key() + suffix) || 'null')
  } catch {
    return null
  }
}
function persist(suffix: string, data: unknown) {
  try {
    localStorage.setItem(key() + suffix, JSON.stringify(data))
    return true
  } catch {
    message.value = '이 기기에서 설정을 저장할 수 없습니다.'
    return false
  }
}
const mix = ref(cleanMix(read(':mix'))),
  enabled = ref(false),
  message = ref(''),
  preset = ref(!!read(':preset'))
let owner = 0,
  tick = 0,
  serial = 0
async function sync() {
  const seq = ++serial
  try {
    await applyMix(owner, mix.value, enabled.value)
  } catch {
    if (seq === serial) {
      enabled.value = false
      soundIntention.delete(key())
      void applyMix(owner, mix.value, false)
      message.value = '소리를 불러오지 못했습니다. 다시 켜주세요.'
    }
  }
}
watch(
  mix,
  () => {
    persist(':mix', mix.value)
    void sync()
  },
  { deep: true },
)
watch(
  () => store.me?.id,
  () => {
    enabled.value = false
    mix.value = cleanMix(read(':mix'))
    preset.value = !!read(':preset')
    void sync()
  },
)
async function toggle() {
  message.value = ''
  if (enabled.value) {
    enabled.value = false
    soundIntention.delete(key())
    await sync()
    return
  }
  try {
    if (!(await unlockAudio(owner))) throw Error()
    enabled.value = true
    soundIntention.add(key())
    await sync()
  } catch {
    enabled.value = false
    message.value = '재생을 시작할 수 없습니다. 소리 켜기를 다시 눌러주세요.'
  }
}
function recommend() {
  const byScene: Record<string, Track[]> = {
    flight: ['engine'],
    'hangang-sunset': ['water', 'wind'],
    'gwangalli-ocean': ['waves'],
    'eiffel-atelier': ['rain'],
    'louvre-secret-study': ['white'],
  }
  const m = emptyMix()
  m.master = mix.value.master
  for (const id of byScene[props.scene] || ['wind']) m.tracks[id].on = true
  mix.value = m
}
function savePreset() {
  if (persist(':preset', mix.value)) {
    preset.value = true
    message.value = '내 프리셋을 저장했습니다.'
  }
}
function restore() {
  const p = read(':preset')
  if (p) {
    mix.value = cleanMix(p)
    message.value = '내 프리셋을 적용했습니다.'
  }
}
onMounted(() => {
  owner = acquireAudio()
  if (soundIntention.has(key())) {
    const identity = key(),
      activeOwner = owner
    void unlockAudio(activeOwner)
      .then(async (running) => {
        if (running && key() === identity && soundIntention.has(identity)) {
          enabled.value = true
          await sync()
        }
      })
      .catch(() => {
        message.value = '환경음을 재개하려면 소리 켜기를 눌러주세요.'
      })
  }
  tick = window.setInterval(() => {
    if (enabled.value && audioState() !== 'running') {
      enabled.value = false
      message.value = '재생이 중단되었습니다. 소리 켜기로 재개하세요.'
      void sync()
    }
  }, 700)
})
onBeforeUnmount(() => {
  serial++
  clearInterval(tick)
  releaseAudio(owner)
})
defineExpose({enabled,mix})
</script>
<template>
  <div class="sound-mix" aria-label="개인 환경음 믹서">
    <div class="mix-head">
      <b>내 환경음</b
      ><button :aria-pressed="enabled" @click="toggle">
        {{ enabled ? '전체 음소거' : '소리 켜기' }}
      </button>
    </div>
    <label class="mix-master"
      >전체 음량<input
        aria-label="전체 음량"
        type="range"
        min="0"
        max="1"
        step=".01"
        v-model.number="mix.master"
    /></label>
    <div v-for="[id, label] in tracks" :key="id" class="mix-track">
      <label><input type="checkbox" v-model="mix.tracks[id].on" />{{ label }}</label>
      <input
        type="range"
        :aria-label="label + ' 음량'"
        min="0"
        max="1"
        step=".01"
        v-model.number="mix.tracks[id].volume"
      />
    </div>
    <div class="mix-foot">
      <button @click="recommend">공간 추천</button><button @click="savePreset">프리셋 저장</button
      ><button @click="restore" :disabled="!preset">불러오기</button>
    </div>
    <EffectControls />
    <small role="status">{{
      message ||
      (enabled
        ? mix.master === 0
          ? '전체 음량 0%'
          : tracks.some(([id]) => mix.tracks[id].on && mix.tracks[id].volume > 0)
            ? '환경음 켜짐'
            : '들을 트랙을 선택하세요'
        : '환경음 꺼짐')
    }}</small>
  </div>
</template>
<style scoped>
.sound-mix {
  width: min(280px, 100%);
  display: grid;
  gap: 5px;
  font-size: 13px;
  color: inherit;
  font-weight: 450;
  text-shadow: none;
}
.mix-head,
.mix-master,
.mix-track,
.mix-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mix-head b {
  font-size: 18px;
}
.sound-mix input[type='range'] {
  width: 49%;
  padding: 0;
  accent-color: #c98c55;
}
.sound-mix input[type='checkbox'] {
  width: 15px;
  height: 15px;
  accent-color: #bc824c;
}
.sound-mix label {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}
.sound-mix button {
  font: inherit;
  color: inherit;
  border: 1px solid #8b999677;
  border-radius: 7px;
  background: transparent;
  min-height: 32px;
  padding: 4px 8px;
  cursor: pointer;
}
.sound-mix small {
  font-size: 11px;
  opacity: 0.8;
}
.mix-master {
  padding-bottom: 5px;
  border-bottom: 1px solid #8b999655;
}
.mix-foot {
  margin-top: 4px;
}
.mix-track {
  min-height: 23px;
}
</style>
