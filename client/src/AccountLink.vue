<script setup lang="ts">
import {ref,onMounted} from 'vue'
import {api,errorText} from './api'
const status=ref<{enabled:boolean,linked:boolean,local:boolean}>(),password=ref(''),error=ref(''),busy=ref(false)
onMounted(async()=>{try{status.value=await api('/auth/kakao/status')}catch(e){error.value=errorText(e)}})
async function link(){
 if(busy.value)return
 busy.value=true;error.value=''
 try{const r=await api<{url:string}>('/auth/kakao/start','POST',{link:true,password:password.value});location.assign(r.url)}
 catch(e){error.value=errorText(e);busy.value=false}
 finally{password.value=''}
}
</script>
<template>
<section class="surface account-connections">
 <span class="eyebrow">SIGN IN</span><h2>계정 연결</h2>
 <template v-if="status">
  <p>이메일 로그인 · {{status.local?'사용 중':'미연결'}}</p>
  <p>카카오 계정 · {{status.linked?'연결됨':'미연결'}}</p>
  <form v-if="status.local&&!status.linked&&status.enabled" @submit.prevent="link">
   <p>기존 공부 기록과 아바타를 그대로 사용합니다. 비밀번호 확인 후 본인의 카카오 계정을 선택하세요.</p>
   <label>현재 비밀번호<input v-model="password" type="password" autocomplete="current-password" required maxlength="128"></label>
   <button class="btn dark" :disabled="busy">{{busy?'연결 중…':'카카오 계정 연결'}}</button>
  </form>
  <small v-else-if="!status.enabled">서버에서 카카오 로그인을 준비하고 있습니다.</small>
 </template>
 <p v-else-if="!error" role="status">연결 상태 확인 중…</p>
 <p v-if="error" role="alert">{{error}}</p>
</section>
</template>
<style scoped>
.account-connections{display:block;min-width:0;white-space:normal;overflow-wrap:anywhere;padding:24px;margin:0;line-height:1.6}
.account-connections p{margin:8px 0}
form,label{display:grid;gap:10px}p{font-size:14px}input{min-width:0;width:100%}
</style>
