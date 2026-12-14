<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ code: string }>()
defineEmits<{ done: [] }>()
const message = ref('')

async function copy() {
  try {
    await navigator.clipboard.writeText(props.code)
    message.value = '복구 코드를 복사했습니다.'
  } catch {
    message.value = '코드를 길게 누르거나 선택해서 복사해 주세요.'
  }
}
</script>

<template>
  <h1>복구 코드를 보관하세요</h1>
  <p>아이디를 찾거나 비밀번호를 바꿀 때 필요합니다. 다른 사람이 볼 수 없는 곳에 저장하세요.</p>
  <output class="recovery-code">{{ code }}</output>
  <p>이 화면을 닫으면 다시 볼 수 없습니다. 새 코드를 발급하면 이전 코드는 만료됩니다.</p>
  <button type="button" class="btn outline" @click="copy">코드 복사</button>
  <p v-if="message" role="status">{{ message }}</p>
  <button type="button" class="btn dark" @click="$emit('done')">저장했어요</button>
</template>

<style scoped>
.recovery-code {
  display: block;
  padding: 18px;
  border: 1px solid var(--field-line);
  border-radius: 10px;
  background: var(--field);
  color: var(--field-ink);
  font: 600 18px/1.8 monospace;
  overflow-wrap: anywhere;
  user-select: all;
}
</style>
