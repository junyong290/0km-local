<script setup lang="ts">
import {ref,onMounted} from 'vue'
import {useRouter} from 'vue-router'
import {Ticket,ArrowRight} from 'lucide-vue-next'
import {api} from './api'
import {useStudio} from './store'
import {path,explain} from './studyFlights'
const store=useStudio(),router=useRouter()
const code=ref(''),busy=ref(false),message=ref('')
const key='0km.flight.pending-code'
function input(e:Event){
  const field=e.target as HTMLInputElement
  code.value=field.value=field.value.replace(/\s/g,'').replace(/^(\d{3})(\d+)$/,'$1 $2')
  message.value=''
}
async function submit(){
  if(busy.value)return
  if(!/^\d{3} ?\d{3}$/.test(code.value)){message.value='참여 코드 숫자 6자리를 입력하세요.';return}
  if(!store.me){
    sessionStorage.setItem(key,Date.now()+':'+code.value)
    await router.push({path:'/auth',query:{next:'/study-flights?code=resume'}})
    return
  }
  busy.value=true
  try{
    const hit=await api<{id:string}>('/study-codes/resolve','POST',{code:code.value})
    await router.push({path:path(hit.id),query:{action:'join'}})
  }catch(e){message.value=explain(e)}
  finally{busy.value=false}
}
onMounted(()=>{
  if(router.currentRoute.value.query.code!=='resume'||!store.me)return
  const [at,value]=sessionStorage.getItem(key)?.split(':')||[]
  sessionStorage.removeItem(key)
  if(value&&Date.now()-Number(at)<600000){code.value=value;void submit()}
})
</script>
<template>
 <form class="code-entry" @submit.prevent="submit">
   <label for="party-number"><Ticket :size="20"/>참여 코드로 입장</label>
   <div>
     <input id="party-number" :value="code" inputmode="numeric" autocomplete="off" placeholder="000 000" maxlength="9" @input="input"/>
     <button class="btn" :disabled="busy">{{busy?'확인 중…':'초대장 확인'}} <ArrowRight :size="16"/></button>
   </div>
   <small role="alert" v-if="message">{{message}}</small>
 </form>
</template>
<style scoped>
.code-entry{margin:-10px 0 26px;padding:12px clamp(14px,2vw,26px);display:flex;align-items:center;flex-wrap:wrap;gap:10px;border:var(--paper-edge);border-radius:20px;background:var(--paper-glass);color:var(--ink)}
label,div,button{display:flex;align-items:center;gap:9px}
label{font-weight:730;margin-right:auto}
div{flex-wrap:wrap}
.code-entry input{width:10rem;flex:1;min-width:8rem;text-align:center;letter-spacing:.15em;color:var(--ink);background:var(--paper);font-size:17px;font-weight:720;border:1px solid var(--border);height:44px;border-radius:13px}
.code-entry button.btn{height:44px;background:var(--action);color:var(--graphite);font-weight:720}
small{flex-basis:100%;color:var(--ink)}
@media(max-width:540px){div{width:100%}}
</style>
