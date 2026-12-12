<script setup lang="ts">
import ThemeSwitch from './ThemeSwitch.vue'
import { ref, watch } from 'vue';
import { SlidersHorizontal, X } from 'lucide-vue-next';
import { useStudio } from './store';
import { lookPreferences as settings, saveLookPreferences, selectLookOwner } from './look';
const expanded = ref(false),
  store = useStudio();
watch(() => store.me?.id, selectLookOwner, { immediate: true });
</script>
<template>
  <div class="look-settings" @keydown.esc.stop="expanded = false" @pointerdown.stop @click.stop>
    <button
      type="button"
      class="look-toggle"
      aria-label="시선 설정"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <SlidersHorizontal :size="16" />
    </button>
    <fieldset v-if="expanded">
      <legend>시선 설정</legend>
      <button
        class="look-close"
        type="button"
        aria-label="시선 설정 닫기"
        @click="expanded = false"
      >
        <X :size="16" />
      </button>
      <label
        ><input type="checkbox" v-model="settings.invertX" @change="saveLookPreferences" />좌우
        반전</label
      >
      <label
        ><input type="checkbox" v-model="settings.invertY" @change="saveLookPreferences" />상하
        반전</label
      >
      <label class="speed"
        >감도 <output>{{ settings.sensitivity.toFixed(1) }}×</output
        ><input
          type="range"
          min=".4"
          max="2"
          step=".1"
          v-model.number="settings.sensitivity"
          @input="saveLookPreferences"
      /></label>
      <div class="theme-option">화면 테마 <ThemeSwitch/></div>
    </fieldset>
  </div>
</template>
<style scoped>
.look-settings {
  position: relative;
  z-index: 5;
  color: var(--graphite);
}
.look-settings button {
  display: grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
  border-radius: 50%;
  border: 1px solid #ffffff55;
  cursor: pointer;
}
.look-toggle {
  color: #fff;
  background: #20332edc;
}
.look-settings fieldset {
  position: absolute;
  top: 50px;
  right: 0;
  margin: 0;
  min-width: 204px;
  padding: 22px 16px 14px;
  border: 1px solid #d1d3c5;
  border-radius: 16px;
  background: #fffaf1;
  box-shadow: 0 12px 30px #27353020;
}
.look-settings legend {
  float: left;
  font-weight: 700;
  margin-bottom: 12px;
}
.look-close {
  position: absolute;
  right: 2px;
  top: 0;
  background: transparent;
  color: inherit;
}
.look-settings label {
  clear: both;
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  font-size: 13px;
}
.look-settings input {
  accent-color: #41674e;
}
.look-settings .speed {
  display: grid;
  grid-template-columns: 1fr auto;
}
.speed input {
  grid-column: 1/-1;
  width: 100%;
}
</style>
