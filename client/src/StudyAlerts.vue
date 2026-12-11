<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useStudio } from './store'
import { api } from './api'
import { path, dateText } from './studyFlights'
type Alarm={id:string;name:string;zone:string;departure:number;revision:number}
const store=useStudio(),items=ref<Alarm[]>([])
let timer=0,epoch=0
watch(()=>store.me?.id,uid=>{
  const token=++epoch
  clearTimeout(timer);items.value=[]
  if(!uid)return
  async function refresh(){
    try{const r=await api<{alarms:Alarm[]}>('/study-alarms');if(token===epoch)items.value=r.alarms}
    catch{/* A missed reminder must not interrupt the current view. */}
    finally{
      if(token===epoch){
        // Ask the server again at departure so a stale reminder does not
        // cover the companions panel for the next polling interval.
        const now=Date.now()
        const upcoming=items.value.map(a=>a.departure-now).filter(ms=>ms>0)
        timer=window.setTimeout(refresh,Math.min(15000,...upcoming.map(ms=>ms+100)))
      }
    }
  }
  void refresh()
},{immediate:true})
onBeforeUnmount(()=>{epoch++;clearTimeout(timer)})
async function read(a:Alarm){
  await api('/study-alarms/read','POST',{id:a.id,revision:a.revision})
  items.value=items.value.filter(x=>x!==a)
}
</script>
<template>
  <aside v-if="items.length" class="study-alerts" aria-live="polite">
    <div v-for="a in items" :key="a.id+a.revision"><RouterLink :to="path(a.id)">곧 출발해요 · {{a.name}}<br><small>{{dateText(a.departure,a.zone)}}</small></RouterLink><button aria-label="알림 읽음" @click="read(a)">×</button></div>
  </aside>
</template>
<style scoped>
.study-alerts{position:fixed;z-index:90;right:1rem;top:5rem;max-width:min(90vw,23rem);max-height:40vh;overflow:auto}
.study-alerts div{display:flex;align-items:center;gap:1rem;padding:1rem;margin:.35rem;background:#153936f5;color:white;border-radius:1rem;box-shadow:0 3px 18px #0003}
.study-alerts a{color:inherit}.study-alerts button{font-size:1.3rem;background:none;border:none;color:white;cursor:pointer}
</style>
