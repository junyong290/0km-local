<script setup lang="ts">
import {ref} from 'vue'
import { Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { api } from './api'
import type { Plan, Tasks } from './diary'
const props=defineProps<{plans:Plan[];tasks:Tasks}>()
defineEmits<{choose:[id:string]}>()
const title=ref(''),goal=ref(25),editing=ref('')
function edit(p?:Plan){
  editing.value=p?.id||''
  title.value=p?.title||''
  goal.value=p?.goalMinutes||25
}
async function save(){
  if(!title.value.trim())return
  const id=editing.value
  if(await props.tasks.change(()=>api('/me/plans'+(id?'/'+id:''),id?'PATCH':'POST',{
    title:title.value.trim(),goalMinutes:goal.value
  })))edit()
}
async function remove(p:Plan){
  if(window.confirm('계획과 그 안의 할 일을 모두 삭제할까요? 공부 기록과 일기는 유지됩니다.')){
    if(await props.tasks.change(()=>api('/me/plans/'+p.id,'DELETE')))edit()
  }
}
</script>
<template>
  <details class="dy-card dy-plans">
    <summary>공부 계획 관리</summary>
    <div v-for="p in plans" :key="p.id" class="dy-head">
      <button @click="$emit('choose',p.id)">{{p.title}} · {{p.goalMinutes}}분
        <small>집중 {{Math.floor(p.focusedSeconds/60)}}분</small>
      </button>
      <button :aria-label="p.title+' 계획 수정'" @click="edit(p)"><Pencil :size="15"/></button>
      <button :aria-label="p.title+' 계획 삭제'" @click="remove(p)"><Trash2 :size="15"/></button>
    </div>
    <form class="dy-edit" @submit.prevent="save">
      <input v-model="title" required maxlength="160" placeholder="새 계획 이름" aria-label="계획 이름"/>
      <label>목표(분) <input v-model.number="goal" aria-label="목표(분)" required type="number" min="1" max="1440"/></label>
      <button v-if="editing" type="button" @click="edit()">취소</button>
      <button class="dy-accent" :disabled="tasks.busy"><Plus v-if="!editing" :size="15"/>{{editing?'저장':'계획 추가'}}</button>
    </form>
  </details>
</template>
