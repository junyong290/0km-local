<script setup lang="ts">
import {ref} from 'vue'
import {api,errorText} from './api'
const props=defineProps<{id:string}>()
const emit=defineEmits<{confirmed:[id:string];saving:[value:boolean]}>()
const dialog=ref<HTMLDialogElement>(),busy=ref(false),issue=ref(''),skip=ref(localStorage.getItem('studio.skipDescent')==='1')
function open(){
  if(dialog.value?.open)return
  issue.value=''
  dialog.value?.showModal()
}
function close(){if(!busy.value)dialog.value?.close()}
async function leave(){
  if(busy.value)return
  const id=props.id,url='/journeys/'+encodeURIComponent(id)
  busy.value=true;issue.value='';emit('saving',true)
  localStorage.setItem('studio.skipDescent',skip.value?'1':'0')
  try{
    let result:{state:string}
    try{result=await api(url+'/exit','POST',{})}
    catch(e){
      result=await api(url)
      if(result.state==='ACTIVE')throw e
    }
    if(result.state==='LEFT'){dialog.value?.close();emit('confirmed',id)}
    else if(result.state==='ARRIVED'){dialog.value?.close();emit('saving',false)}
    else issue.value='비행 상태가 바뀌었습니다. 내 기록에서 확인해 주세요.'
  }catch(e){
    issue.value='종료를 확인하지 못했어요. '+errorText(e)+' 다시 시도해도 기록이 중복되지 않습니다.'
  }finally{busy.value=false;if(issue.value)emit('saving',false)}
}
defineExpose({open})
</script>
<template>
  <dialog ref="dialog" aria-labelledby="leave-title" @cancel.prevent="close" @keydown.stop @click.stop @pointerdown.stop>
    <small>0km &nbsp; / &nbsp; FLIGHT JOURNAL</small>
    <h2 id="leave-title">비행에서 나가기</h2>
    <p>지금까지의 집중 기록을 저장하고 이번 비행에서 나갈까요?<br>함께 탄 친구들의 비행은 계속됩니다.</p>
    <label><input v-model="skip" type="checkbox" :disabled="busy"> 낙하산 연출 끄기</label>
    <p v-if="issue" role="alert">{{issue}}</p>
    <footer><button autofocus :disabled="busy" @click="close">계속 비행하기</button>
    <button :disabled="busy" @click="leave">{{busy?'기록 확인 중…':issue?'저장 다시 시도':'기록 저장하고 나가기'}}</button></footer>
  </dialog>
</template>
<style scoped>
dialog{width:min(460px,92vw);padding:clamp(22px,4vw,36px);border:1px solid #fff9;border-radius:26px;background:#fffdf7;color:var(--graphite);text-align:left;box-shadow:0 24px 100px #23232944;pointer-events:auto}
dialog::backdrop{background:#23232955;backdrop-filter:blur(6px)}
small{color:#985323;font-size:11px;letter-spacing:.16em;font-weight:bold}h2{margin:12px 0;font-size:26px}p{line-height:1.7;font-size:15px;white-space:normal}
dialog label{display:flex;align-items:center;gap:8px;font-size:14px}dialog label input[type=checkbox]{margin:0;width:17px;height:17px;vertical-align:middle;accent-color:var(--graphite);width:auto}
footer{display:flex;flex-wrap:wrap;gap:10px;margin-top:25px}
dialog button{font:inherit;font-size:14px;padding:13px 16px;border-radius:24px;background:#fff;color:var(--graphite);border:1px solid var(--border)}
dialog button:last-child{background:var(--graphite);color:white;border-color:var(--graphite)}button:disabled{opacity:.6}
</style>
