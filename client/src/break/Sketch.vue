<script setup lang="ts">
import { ref,watch,onMounted,onBeforeUnmount } from 'vue'
import { Eraser,Undo2,Trash2 } from 'lucide-vue-next'
import type { Match,Player,Input,Ink } from './games'
const props=defineProps<{match:Match;me:Player}>()
const emit=defineEmits<{send:[Input]}>()
const circle=props.match.game==='circle',canvas=ref<HTMLCanvasElement>()
const pens=['#232329','#d45536','#1465d0','#00856b','#8d42bd','#e99f0b','#fffaf2']
const color=ref(0),size=ref(13),guess=ref(''),sent=ref(-1)
let pointer=-1,stroke=Date.now(),path:number[]=[],timer=0,composition=false,compositionEnd=-Infinity
let count=0,version=-1
function paint(p:number[],k:number,width:number){
  const ctx=canvas.value?.getContext('2d')
  if(!ctx||!p.length)return
  ctx.strokeStyle=pens[k];ctx.lineWidth=width;ctx.lineCap=ctx.lineJoin='round'
  const sx=circle?1:1.25
  ctx.beginPath();ctx.moveTo(p[0]*sx,p[1]);ctx.lineTo(p[0]*sx,p[1])
  for(let j=2;j<p.length;j+=2){
    if(circle&&j+2<p.length)ctx.quadraticCurveTo(p[j],p[j+1],(p[j]+p[j+2])/2,(p[j+1]+p[j+3])/2)
    else ctx.lineTo(p[j]*sx,p[j+1])
  }
  ctx.stroke()
}
function sync(){
  const ctx=canvas.value?.getContext('2d'),m=props.match
  if(!ctx)return
  if(circle){
    if(pointer>=0)return
    const b=m.board
    if(!b.guide)return
    ctx.clearRect(0,0,1000,1000)
    const [x,y,r]=b.guide
    ctx.beginPath();ctx.setLineDash([14,12]);ctx.lineWidth=6;ctx.strokeStyle='#c35a27'
    ctx.arc(x,y,r,0,2*Math.PI);ctx.stroke();ctx.setLineDash([])
    paint(b.trace,2,10)
  }else{
    if(m.inkVersion!==version){
      ctx.clearRect(0,0,1250,1000);count=0;version=m.inkVersion
    }
    m.ink.slice(count).forEach((i:Ink)=>paint(i.points,i.color,i.size))
    count=m.ink.length
  }
}
watch(()=>[props.match.ink?.length,props.match.inkVersion,props.match.board?.flash,props.match.chosen],sync,{flush:'post'})
onMounted(sync)
function flush(final=false){
  clearTimeout(timer);timer=0
  if(path.length>=2){
    emit('send',{points:path,key:circle?0:color.value,size:size.value,stroke})
    path=final?[]:path.slice(-2)
  }
}
function move(e:PointerEvent){
  if(pointer!==e.pointerId||!canvas.value)return
  const rect=canvas.value.getBoundingClientRect()
  const pos=(x:number)=>Math.round(Math.max(0,Math.min(1000,x*1000)))
  const x=pos((e.clientX-rect.left)/rect.width),y=pos((e.clientY-rect.top)/rect.height)
  if(path.length&&path.at(-2)===x&&path.at(-1)===y)return
  paint([...path.slice(-2),x,y],circle?2:color.value,circle?10:size.value)
  if(circle&&path.length>=1280)path=path.filter((_,i)=>i%4<2)
  path.push(x,y)
  if(!circle){
    if(path.length>=128)flush()
    else if(!timer)timer=window.setTimeout(flush,72)
  }
}
function start(e:PointerEvent){
  if(!e.isPrimary||e.button!==0||(!circle&&!props.me.artist)||!canvas.value)return
  canvas.value.setPointerCapture(e.pointerId)
  if(circle)canvas.value.getContext('2d')?.clearRect(0,0,1000,1000)
  pointer=e.pointerId;stroke++;path=[];move(e)
}
function end(e:PointerEvent){
  if(e.pointerId!==pointer)return
  if(e.type==='pointerup'){move(e);flush(true)}
  pointer=-1;clearTimeout(timer);timer=0
}
function submit(){
  if(!composition&&guess.value.trim()&&performance.now()-compositionEnd>45){
    sent.value=props.match.ack
    emit('send',{key:0,guess:guess.value.trim()});guess.value=''
  }
}
function startIME(){composition=true}
function finishIME(){composition=false;compositionEnd=performance.now()}
onBeforeUnmount(()=>clearTimeout(timer))
</script>
<template>
  <template v-if="!circle&&!match.chosen">
    <div class="br-center"><h2>{{me.artist?'무엇을 그릴까요?':'친구가 고르고 있어요'}}</h2>
      <div><button v-for="(w,k) in match.choices" class="br-go" :key="w" @click="emit('send',{key:k})">{{w}}</button></div>
      <small>{{match.group?'정답 100점 + 남은 초 올림 · 그린 사람은 정답자마다 60점':'혼자 그림 연습 · 정답 채점 없음'}}</small>
    </div>
  </template>
  <div v-else class="br-sketch" :class="{circle}">
    <strong v-if="circle">{{match.board.label||'여기에서 시작하세요'}}</strong>
    <strong v-else>{{me.artist?'제시어 · '+match.word:me.solved?'정답! '+match.word:'무엇을 그렸을까요?'}}</strong>
    <canvas ref="canvas" :width="circle?1000:1250" height="1000" :aria-label="circle?'원 그리기':'그림판'"
      @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end"/>
    <small v-if="circle">{{match.board.metrics?'점선은 기준 원 · 반지름 오차 '+match.board.metrics[0]+'% · 끝 간격 '+match.board.metrics[1]+'% · 회전 '+match.board.metrics[2]+'%':'가운데에서 넉넉하게 한 바퀴'}}</small>
    <div v-else-if="me.artist" class="br-tools">
      <button v-for="(pen,i) in pens.slice(0,6)" :key="pen" :aria-label="['검정','주황','파랑','초록','보라','노랑'][i]+' 펜'" :aria-pressed="color===i" @click="color=i"><i :style="{background:pen}"/></button>
      <label>굵기 {{size}} <input type="range" aria-label="펜 굵기" min="3" max="48" v-model.number="size"/></label>
      <button title="지우개" aria-label="지우개" :aria-pressed="color===6" @click="color=6"><Eraser/></button>
      <button title="실행 취소" aria-label="실행 취소" @click="emit('send',{key:7})"><Undo2/></button>
      <button title="전체 지우기" aria-label="전체 지우기" @click="emit('send',{key:8})"><Trash2/></button>
      <button v-if="!match.group" @click="emit('send',{key:9})">연습 완료</button>
    </div>
    <div v-else-if="!me.solved" class="br-tools">
      <input type="text" v-model="guess" maxlength="36" aria-label="그림 정답" :placeholder="sent>=0&&match.ack>sent?'다시 도전해 보세요':'정답 입력'"
        @compositionstart="startIME" @compositionend="finishIME" @keydown.enter.prevent="!$event.isComposing&&$event.keyCode!==229&&submit()"/>
      <button class="br-go" @click="submit">제출</button>
    </div>
  </div>
</template>
