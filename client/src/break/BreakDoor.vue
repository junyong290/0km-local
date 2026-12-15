<script setup lang="ts">
import { defineAsyncComponent,onMounted,onBeforeUnmount,ref,shallowRef,watch } from 'vue'
import { Gamepad2 } from 'lucide-vue-next'
import { api } from '../api'
import type { Reply,Source } from './games'
const Panel=defineAsyncComponent(()=>import('./Panel.vue'))
const props=defineProps<{source:Source;volume:number;party?:string;canResume?:boolean}>()
const emit=defineEmits<{open:[];close:[];playing:[boolean]}>()
const open=ref(false),invited=ref(false),returning=ref(false)
let socket:WebSocket|undefined,retry=0,refresh=0,disposed=false,checking=false,recheck=false
const target=shallowRef<Element>(document.body)
function enter(){
  if(open.value)return
  // Put the dialog in the active fullscreen subtree before mounting. Keeping
  // that target until close avoids detaching an open native modal on Escape.
  target.value=document.fullscreenElement||document.body
  emit('open');open.value=true
}
function close(){
  if(!open.value)return
  open.value=false
  emit('close')
  sessionStorage.removeItem('0km:break:active')
  invited.value=returning.value=false
  void notice()
}
// Never join from an invalidation. On reload only a previously opened, server-confirmed
// seat in this exact place may restore the dialog, including a game in progress.
async function notice(){
  if(disposed||open.value||document.hidden)return
  if(checking){recheck=true;return}
  const source=props.source
  const last=sessionStorage.getItem('0km:break:active')
  const quiet=localStorage.getItem('0km:chat:quiet')==='1'
  if(quiet&&!last){invited.value=false;return}
  checking=true
  try{
    const data=await api<Reply>('/break','POST',{...source,op:'list'},undefined,3000)
    if(disposed||open.value||source.key!==props.source.key)return
    returning.value=!!data.resumeId
    invited.value=!quiet&&!!data.rooms?.some(room=>!room.running&&room.count<room.capacity)
    if(last&&data.resumeId===last)enter()
  }catch{invited.value=returning.value=false}
  finally{checking=false;if(recheck){recheck=false;void notice()}}
}
function connect(){
  if(!props.party||disposed)return
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/study/'+props.party)
  socket=ws
  ws.onmessage=e=>{
    if(ws===socket&&(e.data==='break'||e.data==='joined'))window.dispatchEvent(new Event('0km-break'))
  }
  ws.onclose=()=>{if(!disposed&&ws===socket)retry=window.setTimeout(connect,6000)}
}
function reset(){
  clearTimeout(retry);clearInterval(refresh)
  socket?.close();socket=undefined
  invited.value=returning.value=false
  void notice()
  if(props.party)connect()
  // The initial snapshot and a quiet recovery poll cover missed events and
  // installations where a reverse proxy cannot upgrade WebSocket connections.
  if(props.source.tab||props.party)refresh=window.setInterval(notice,6000)
}
watch([()=>props.party,()=>props.source.key],reset)
onMounted(()=>{
  window.addEventListener('0km-break',notice)
  document.addEventListener('visibilitychange',notice)
  reset()
})
onBeforeUnmount(()=>{
  disposed=true
  if(open.value)emit('close')
  window.removeEventListener('0km-break',notice)
  document.removeEventListener('visibilitychange',notice)
  clearTimeout(retry);clearInterval(refresh);socket?.close()
})
</script>
<template>
  <button class="break-trigger" aria-haspopup="dialog" @click.stop="enter">
    <Gamepad2 :size="17"/>미니게임<em v-if="returning||invited" role="status">{{returning?'이어서 하기':'참여 가능'}}</em>
  </button>
  <Teleport :to="target">
    <Panel v-if="open" :source="source" :volume="volume" :solo-only="!source.tab&&!party"
      :can-resume="!!source.tab || !!canResume" :invited="invited" @playing="emit('playing',$event)"
      @close="close"/>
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
