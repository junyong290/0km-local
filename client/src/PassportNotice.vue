<script setup lang="ts">
import { Camera, BookOpen } from 'lucide-vue-next'
defineProps<{id:string}>()
</script>
<template>
  <span class="shot-notice">
  <RouterLink class="passport-notice" :to="{path:'/journal',query:{passport:id}}">
    <BookOpen :size="15" aria-hidden="true"/> 여권에 기록했어요 · 보기
  </RouterLink>
  <RouterLink class="shot-link" :to="{path:'/journal',query:{passport:id,shot:'1'}}">
    <Camera :size="15" aria-hidden="true"/> 오늘의 한 컷 남기기
  </RouterLink>
  </span>
</template>
<style scoped>
.shot-notice {display:inline-flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px;min-width:0}
a.passport-notice,a.shot-link {
  display:inline-flex; align-items:center; gap:7px; min-height:36px; padding-inline:12px;
  border-radius:18px; font-size:13px; font-weight:650; white-space:nowrap;
  color:var(--graphite); background:var(--apricot); text-decoration:none;
}
a.shot-link {background:#27262c;color:#fff6ec;border:1px solid #ffb08a88}
a.shot-link:hover,a.passport-notice:hover {text-decoration:underline}
</style>
