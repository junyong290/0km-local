<script setup lang="ts">
import { defineAsyncComponent,onMounted,onBeforeUnmount,ref } from 'vue'
import { Gamepad2 } from 'lucide-vue-next'
import { api } from '../api'
import type { Reply,Source } from './games'
const Panel=defineAsyncComponent(()=>import('./Panel.vue'))
const props=defineProps<{source:Source;volume:number;party?:string;canResume?:boolean}>()
const emit=defineEmits<{open:[];playing:[boolean]}>()
const open=ref(false),invited=ref(false)
let socket:WebSocket|undefined, retry=0, disposed=false
async function notice(){
  if(open.value||localStorage.getItem('0km:chat:quiet')==='1')return
  try{
    const data=await api<Reply>('/break','POST',{...props.source,op:'list'})
    invited.value=!!data.rooms?.some(room=>!room.running&&room.count<8)
  }catch{invited.value=false}
}
function connect(){
  if(!props.party||disposed)return
  socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+props.party)
  socket.onmessage=e=>{if(e.data==='break'||e.data==='joined')void notice()}
  socket.onclose=()=>{if(!disposed)retry=window.setTimeout(connect,6000)}
}
onMounted(()=>{
  window.addEventListener('0km-break',notice)
  if(props.party)connect()
})
onBeforeUnmount(()=>{
  disposed=true
  window.removeEventListener('0km-break',notice)
  clearTimeout(retry);socket?.close()
})
</script>
<template>
  <button class="break-trigger" aria-haspopup="dialog" @click.stop="emit('open');open=true">
    <Gamepad2 :size="17"/>미니게임<em v-if="invited" role="status">참여 가능</em>
  </button>
  <Teleport to="body">
    <Panel v-if="open" :source="source" :volume="volume" :solo-only="!source.tab&&!party"
      :can-resume="!!source.tab || !!canResume" :invited="invited" @playing="emit('playing',$event)"
      @close="open=false;invited=false"/>
  </Teleport>
</template>
<style>
.hud.hud-bl button.break-trigger,.air-player .air-data button.break-trigger {
 display:inline-flex;align-items:center;gap:5px;position:relative;white-space:nowrap;flex-shrink:0;
 padding:7px 10px;border-radius:18px;background:#ffb08a;color:#232329;font-weight:750;font-size:13px;pointer-events:auto
}
.break-trigger em{position:absolute;bottom:100%;right:0;background:#232329;color:#ffcfac;padding:4px 9px;border-radius:10px;font-size:11px;font-style:normal}
@media(max-width:800px){
 .hud.hud-bl button.break-trigger,.air-player .air-data button.break-trigger{position:absolute;bottom:calc(100% + 6px);left:0;min-height:36px}
 .hud.hud-bl button.break-trigger{left:110px}
}
</style>
