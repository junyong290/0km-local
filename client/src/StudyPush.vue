<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from './api'
const key=ref(''),sub=ref<PushSubscription|null>(null),busy=ref(false),note=ref('')
const supported=window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
onMounted(async()=>{
  if(!supported)return
  try{
    key.value=(await api<{pushKey:string}>('/study-alarms')).pushKey
    const reg=await navigator.serviceWorker.getRegistration('/')
    sub.value=await reg?.pushManager.getSubscription()||null
  }catch{note.value='푸시 설정을 확인하지 못했어요.'}
})
async function enable(){
  busy.value=true
  try{
    if(await Notification.requestPermission()!=='granted'){note.value='이 브라우저의 알림 권한이 필요합니다.';return}
    await navigator.serviceWorker.register('/study-notices.js')
    const reg=await navigator.serviceWorker.ready
    const bytes=Uint8Array.from(atob(key.value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
    sub.value=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})
    await api('/study-alarms/push','POST',{endpoint:sub.value.endpoint,enabled:true})
    note.value='이 계정의 푸시 요청을 등록했어요. 브라우저에서 로그인을 유지해 주세요.'
  }catch{note.value='푸시 등록을 마치지 못했어요. 사이트 알림과 캘린더를 이용해 주세요.'}
  finally{busy.value=false}
}
async function disable(){
  if(!sub.value)return
  busy.value=true
  try{
    await api('/study-alarms/push','POST',{endpoint:sub.value.endpoint,enabled:false})
    await sub.value.unsubscribe();sub.value=null;note.value='이 브라우저의 푸시를 해제했어요.'
  }catch{note.value='해제를 확인하지 못했어요.'}
  finally{busy.value=false}
}
</script>
<template>
  <small>출발 10분 전부터 사이트에 알림이 표시됩니다. 늦게 참여하거나 연결이 끊기면 늦게 표시될 수 있어요.</small>
  <small>카카오톡 자동 알림은 연결되지 않았어요. 초대장을 보내도 출발 알림이 자동 발송되지는 않습니다.</small>
  <div v-if="key" class="sf-actions"><button :disabled="busy" @click="enable">이 계정에 브라우저 알림 등록</button><button v-if="sub" :disabled="busy" @click="disable">이 기기 알림 해제</button></div>
  <small v-else>현재 브라우저 또는 서버에서 푸시를 사용할 수 없습니다.</small>
  <small role="status">{{note}}</small>
</template>
