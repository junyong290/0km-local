<script setup lang="ts">
import { computed,ref,watch,onBeforeUnmount } from 'vue'
import { ListChecks, X } from 'lucide-vue-next'
import { today,useTasks,invalidate } from './diary'
import { useStudio } from './store'
import TaskRow from './TaskRow.vue'
import './diary.css'
const emit=defineEmits<{open:[]}>()
const store=useStudio(), tasks=useTasks(), panel=ref<HTMLDialogElement>(), day=ref(today())
// Other open journals should refresh on arrival/exit too, even without a task edit.
watch(()=>store.focus?.state,invalidate)
if(store.focus)invalidate()
onBeforeUnmount(invalidate)
const linked=computed(()=>store.focus ? tasks.active : tasks.pending?[tasks.pending]:[])
const remaining=computed(()=>tasks.rows.filter(t=>!t.done && !t.linked && !t.pending))
const others=computed(()=>remaining.value.filter(t=>t.scheduled!==day.value))
const list=computed(()=>remaining.value.filter(t=>t.scheduled===day.value || (t.scheduled!==day.value && more.value)))
const more=ref(false)
function open(){
  emit('open')
  day.value=today()
  more.value=false
  void tasks.refresh()
  panel.value?.showModal()
}
</script>
<template>
  <button type="button" class="dy-trigger" aria-label="이번 공부의 할 일" aria-haspopup="dialog" @click.stop="open">
    <ListChecks :size="17"/><span>할 일</span><b v-if="linked.length">{{linked.length}}</b>
  </button>
  <dialog ref="panel" class="dy dy-dialog" aria-label="이번 공부의 할 일" @pointerdown.stop @click.stop @keydown.stop @keyup.stop>
    <div class="dy-head">
      <h3>이번 공부의 할 일</h3>
      <button aria-label="할 일 닫기" @click="panel?.close()"><X :size="18"/></button>
    </div>
    <p v-if="tasks.issue" role="alert">{{tasks.issue}} <button @click="tasks.refresh">다시 시도</button></p>
    <p v-if="!store.focus">선택한 일은 집중을 시작하면 연결돼요.</p>
    <p v-else-if="!linked.length">아래에서 이번에 공부할 일을 선택하세요.</p>
    <TaskRow v-for="t in linked" :key="t.id" :item="t" :tasks="tasks" here linked/>
    <button v-if="!store.focus && tasks.pending" @click="tasks.clear(tasks.pending)">선택 해제</button>
    <h4>오늘의 할 일</h4>
    <p v-if="!list.length">더 연결할 오늘의 할 일이 없어요.</p>
    <TaskRow v-for="t in list" :key="t.id" :item="t" :tasks="tasks" here @select="tasks.choose(t)"/>
    <button v-if="others.length" :aria-expanded="more" @click="more=!more">{{more?'오늘만 보기':'다른 날의 할 일 보기'}}</button>
    <details v-if="tasks.rows.some(t=>t.done && !t.linked && (t.scheduled===day || t.completedOn===day))">
      <summary>완료한 일</summary>
      <template v-for="t in tasks.rows" :key="t.id">
        <TaskRow v-if="t.done && !t.linked && (t.scheduled===day || t.completedOn===day)" :item="t" :tasks="tasks" here/>
      </template>
    </details>
  </dialog>
</template>
