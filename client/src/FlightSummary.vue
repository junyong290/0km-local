<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import {useRoute} from 'vue-router'
import {api,errorText} from './api'
import {useStudio} from './store'
import PassportNotice from './PassportNotice.vue'
import Descent from './Descent.vue'
import type {Outfit} from './wardrobe'
import {Plane,CheckCircle2} from 'lucide-vue-next'
const id=String(useRoute().params.id),store=useStudio()
const receipt=ref<{state:string;focusId:string;seatId:string;focusedMs:number;exitOutfit?:Outfit;routeSnapshot?:{origin:string;arrivalAirport:string}}>()
const play=ref(false),error=ref(''),loading=ref(false)
let timer=0,dead=false
const animate=history.state?.descent===id
if(animate)history.replaceState({...history.state,descent:null},'')
function finish(){clearTimeout(timer);play.value=false}
async function load(){
  if(loading.value)return
  loading.value=true;error.value=''
  try{
    const r=await api<NonNullable<typeof receipt.value>>('/journeys/'+encodeURIComponent(id))
    if(dead)return
    if(r.state!=='LEFT'){error.value=r.state==='ARRIVED'?'이미 정상 도착한 비행입니다.':'중도 종료가 확인되지 않았습니다. 비행 화면에서 상태를 확인해 주세요.';return}
    receipt.value=r
    if(animate && !matchMedia('(prefers-reduced-motion: reduce)').matches && localStorage.getItem('studio.skipDescent')!=='1'){
      play.value=true;timer=window.setTimeout(finish,8500)
    }
    void store.restore().catch(()=>{})
  }catch(e){error.value=errorText(e)}
  finally{loading.value=false}
}
onMounted(load)
onBeforeUnmount(()=>{dead=true;finish()})
</script>
<template>
  <Descent v-if="play && receipt" :outfit="receipt.exitOutfit" @done="finish"/>
  <section v-else class="summary wrap" aria-live="polite">
    <article class="surface">
      <small><Plane :size="16"/> 0km &nbsp; / &nbsp; FLIGHT JOURNAL</small>
      <template v-if="receipt">
        <h1>이번 비행의 집중 기록</h1>
        <p>{{receipt.routeSnapshot?.origin}} → {{receipt.routeSnapshot?.arrivalAirport}} · {{receipt.seatId}} · 중도 종료</p>
        <strong>{{Math.floor(receipt.focusedMs/60000)}}분 {{Math.floor(receipt.focusedMs/1000)%60}}초</strong>
        <p><CheckCircle2 :size="17"/> 비행 중 집중한 시간을 내 기록에 저장했어요.</p>
        <PassportNotice v-if="receipt.focusId" :id="receipt.focusId"/><br/>
      </template>
      <p v-else>{{error || '서버에서 기록을 확인하고 있어요.'}}</p>
      <button v-if="error" class="btn outline" @click="load">다시 확인</button>
      <RouterLink class="btn" to="/flight">비행 로비로</RouterLink>
      <RouterLink class="btn outline" to="/journal">내 기록</RouterLink>
      <RouterLink v-if="!store.me" class="btn outline" :to="'/auth?next=/flight-summary/'+id">로그인</RouterLink>
    </article>
  </section>
</template>
<style scoped>
.summary{max-width:670px;padding-block:clamp(40px,10vh,135px);text-align:center}
article{padding:clamp(25px,5vw,60px);background:var(--paper-glass);color:var(--ink)}
small{letter-spacing:.18em;color:var(--copper);font-weight:700}svg{vertical-align:middle}
h1{font-size:clamp(25px,3vw,38px);letter-spacing:-.05em}strong{display:block;margin:30px auto 15px;font-size:clamp(40px,6vw,62px);font-variant-numeric:tabular-nums}
.btn{margin:16px 4px 0}
</style>
