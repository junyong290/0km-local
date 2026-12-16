<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {api,tabId} from './api'
import {useStudio} from './store'
import {guestRoom,guestPath} from './guest'
const emit=defineEmits<{block:[value:boolean]}>()
const route=useRoute(),router=useRouter(),store=useStudio()
const busy=ref(false),moved=ref(false),problem=ref(''),generation=ref<number>()
let disposed=false,interval=0
const changed=ref(false)
type Control={active:boolean;generation?:number;moved?:boolean;gate?:string}
async function check(take=false){
  if(busy.value||disposed)return
  busy.value=true
  try{
    const result=await api<Control>('/me/study-control','POST',{tabId,take,generation:generation.value,background:document.hidden},undefined,8000)
    if(disposed)return
    const generationChanged=generation.value!=null&&generation.value!==result.generation
    generation.value=result.generation
    const study=route.path.startsWith('/rooms/')||route.path==='/flight'
    const stale=generationChanged&&study&&!result.moved&&result.gate&&(
      route.path.startsWith('/rooms/')||!!route.query.party&&route.query.party!==result.gate||
      !route.query.party&&store.journey&&store.journey.partyId!==result.gate)
    if(stale&&!take){
      changed.value=true;moved.value=true;emit('block',true)
      return
    }
    if(result.moved&&study){
      moved.value=true;emit('block',true)
      if(take)problem.value='다른 기기에서 상태가 바뀌었어요. 다시 확인해 주세요.'
      return
    }
    if(changed.value&&!take&&study)return
    if(moved.value&&study&&!result.moved){
      await store.restore()
      const slug=store.membership?.slug
      if(guestRoom&&result.gate!==guestRoom)await router.replace(guestPath)
      else if(store.journey)await router.replace('/flight')
      else if(result.gate)await router.replace({path:'/flight',query:{party:result.gate,lounge:'1'}})
      else if(slug)await router.replace('/rooms/'+encodeURIComponent(slug))
      else if(!guestRoom)await router.replace('/journal')
    }
    problem.value=''
    changed.value=false;moved.value=false;emit('block',false)
  }catch{if(moved.value)problem.value='연결을 확인하고 다시 시도해 주세요.'}
  finally{busy.value=false}
}
function refresh(){void check()}
watch(()=>route.fullPath,()=>{if(!route.path.startsWith('/rooms/')&&route.path!=='/flight'){changed.value=false;moved.value=false;emit('block',false)}refresh()})
onMounted(()=>{
  refresh();interval=window.setInterval(refresh,20000)
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('study-controller',refresh)
  window.addEventListener('online',refresh)
})
onBeforeUnmount(()=>{
  disposed=true;clearInterval(interval);emit('block',false)
  document.removeEventListener('visibilitychange',refresh)
  window.removeEventListener('study-controller',refresh)
  window.removeEventListener('online',refresh)
})
</script>
<template>
 <section v-if="moved" class="owner-card" role="status">
   <h2>{{changed?'이용 중인 방이 바뀌었어요':'다른 기기에서 연결했어요'}}</h2>
   <p v-if="!changed">기록이 겹치지 않도록 이 화면의 조작을 멈췄어요. 이 기기에서 이어가면 이전 기기의 조작이 중지돼요.</p>
   <p v-if="problem">{{problem}}</p>
   <button class="btn" :disabled="busy" @click="check(true)">이 기기에서 이어서 공부하기</button>
   <RouterLink :to="guestRoom?guestPath:'/study-flights'">초대장 확인</RouterLink>
 </section>
</template>
<style scoped>
.owner-card{max-width:460px;margin:12vh auto;padding:30px;background:var(--paper-glass);border:var(--paper-edge);color:var(--ink);border-radius:24px;line-height:1.6}
a{display:block;margin-top:16px;text-decoration:underline}
</style>
