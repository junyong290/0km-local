<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Users } from 'lucide-vue-next'
import { api } from './api'
import { useStudio } from './store'
import { change, explain, path, type Party } from './studyFlights'
import PassportNotice from './PassportNotice.vue'
import StudyPeople from './StudyPeople.vue'
const props=defineProps<{id:string}>(),store=useStudio()
const room=ref<Party>(),error=ref(''),confirm=ref(false),busy=ref(false)
const finished=ref('')
let timer=0,disposed=false
async function sync(){
  try{
    room.value=room.value?await change(room.value,'presence'):await api<Party>(path(props.id))
    error.value=''
  }catch(e){error.value=explain(e)}
  finally{if(!disposed)timer=window.setTimeout(sync,5500)}
}
onMounted(sync)
onBeforeUnmount(()=>{disposed=true;clearTimeout(timer)})
async function end(){
  const f=store.focus
  if(!f||busy.value)return
  busy.value=true
  try{
    await api('/focus-sessions/'+f.id+'/end','POST',{expectedVersion:f.version},crypto.randomUUID())
    finished.value=f.id
    await store.restore();confirm.value=false
  }catch(e){error.value=explain(e)}
  finally{busy.value=false}
}
</script>
<template>
  <details class="sf-companions" @pointerdown.stop @click.stop>
    <summary><Users :size="15"/> 함께 탑승 {{room?.people?.filter(p=>p.journeyState==='ACTIVE').length??'…'}}명</summary>
    <div>
      <strong>{{room?.name}}</strong>
      <StudyPeople v-if="room" :room="room"/>
      <p v-if="error" role="alert">{{error}}</p>
      <p>내 영상이나 집중을 멈춰도 함께 탄 비행은 계속됩니다.</p>
      <button v-if="store.focus" :disabled="busy" @click="confirm?end():confirm=true">{{confirm?'집중 종료 확정':'내 집중 종료'}}</button>
      <PassportNotice v-if="finished" :id="finished"/>
      <button v-if="confirm" @click="confirm=false">돌아가기</button>
    </div>
  </details>
</template>
<style scoped>
.sf-companions{grid-column:1/-1;position:relative;pointer-events:auto;color:white;font-size:.85rem}
.sf-companions summary{display:flex;gap:.4rem;align-items:center;justify-content:flex-end;cursor:pointer;min-height:2rem}
.sf-companions>div{position:absolute;top:100%;right:0;z-index:5;width:min(20rem,80vw);max-height:56vh;overflow:auto;text-align:left;padding:1rem;color:white;border:1px solid #ffffff50;border-radius:1rem;background:#14252cee;box-shadow:0 12px 40px #0004}
.sf-companions p{font-size:.84rem;line-height:1.5}
.sf-companions button{color:inherit;background:#ffffff18;border:1px solid #ffffff50;padding:.55rem;border-radius:.7rem;cursor:pointer}
</style>
