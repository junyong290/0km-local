<script setup lang="ts">
import { BookOpen } from 'lucide-vue-next'
defineProps<{id:string}>()
</script>
<template>
  <RouterLink class="passport-notice" :to="{path:'/journal',query:{passport:id}}">
    <BookOpen :size="15" aria-hidden="true"/> 여권에 기록했어요 · 보기
  </RouterLink>
</template>
<style scoped>
a.passport-notice {
  display:inline-flex; align-items:center; gap:7px; min-height:36px; padding-inline:12px;
  border-radius:18px; font-size:13px; font-weight:650; white-space:nowrap;
  color:var(--graphite); background:var(--apricot); text-decoration:none;
}
a.passport-notice:hover {text-decoration:underline}
</style>
