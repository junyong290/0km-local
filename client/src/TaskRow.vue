<script setup lang="ts">
import { ref } from 'vue'
import { Check, Pencil, X, Trash2, Link2, Circle, CircleCheck } from 'lucide-vue-next'
import { api } from './api'
import { today, type Task, type Tasks } from './diary'

const props=defineProps<{item:Task; tasks:Tasks; selected?:boolean; here?:boolean; linked?:boolean}>()
const emit=defineEmits<{select:[]}>()
const editing=ref(false), title=ref(''), date=ref('')
function edit(){
  title.value=props.item.title
  date.value=props.item.scheduled || today()
  editing.value=true
}
async function save(){
  if(title.value.trim() && date.value && await props.tasks.edit(props.item,{title:title.value.trim(),scheduled:date.value}))
    editing.value=false
}
async function remove(){
  if(window.confirm('할 일을 삭제하면 연결된 기록에서도 이 항목이 사라집니다. 삭제할까요?'))
    await props.tasks.change(()=>api('/me/plan-items/'+props.item.id,'DELETE'))
}
</script>
<template>
  <form v-if="editing" class="dy-edit" @submit.prevent="save">
    <input v-model="title" required maxlength="160" aria-label="할 일 제목"/>
    <input v-model="date" type="date" required min="1000-01-01" max="9999-12-31" aria-label="예정 날짜"/>
    <button type="button" aria-label="할 일 삭제" :disabled="tasks.busy" @click="remove"><Trash2 :size="16"/></button>
    <button type="button" aria-label="수정 취소" @click="editing=false"><X :size="17"/></button>
    <button :disabled="tasks.busy" class="dy-tint"><Check :size="15"/>저장</button>
  </form>
  <div v-else class="dy-row" :class="{'is-done':item.done,'is-selected':selected||linked}">
    <button class="dy-check" type="button" role="checkbox" :aria-checked="!!item.done"
      :aria-label="item.title" :disabled="tasks.busy" @click="tasks.check(item,here)">
      <CircleCheck v-if="item.done" :size="21"/><Circle v-else :size="21"/>
    </button>
    <button v-if="!item.done && !linked" type="button" class="dy-title" :aria-pressed="selected"
      :disabled="tasks.busy" @click="emit('select')">{{item.title}}
      <small v-if="item.planTitle!=='나의 할 일'">{{item.planTitle}}</small>
    </button>
    <span v-else class="dy-title">{{item.title}}
      <small v-if="item.done && item.completedOn">{{item.completedOn.replaceAll('-','.')}} 완료<template v-if="item.scheduled && item.scheduled!==item.completedOn"> · {{item.scheduled.replaceAll('-','.')}} 예정</template></small>
      <small v-else-if="linked">{{item.pending?'시작 예정':'공부 중'}}</small>
    </span>
    <button v-if="!here" type="button" class="dy-pen" :aria-label="item.title+' 수정'" @click="edit"><Pencil :size="15"/></button>
    <button v-else-if="!linked && !item.done" type="button" class="dy-pen" :disabled="tasks.busy"
      :aria-label="item.title+' 연결'" @click="emit('select')"><Link2 :size="15"/> 연결</button>
  </div>
</template>
