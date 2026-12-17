<script setup lang="ts">
import { computed, nextTick, ref, watch, onBeforeUnmount } from 'vue'
import { BellOff, Bell, Send, X, ArrowDown } from 'lucide-vue-next'
import Traveler from './Traveler.vue'
import type { Conversation, Line } from './spatialChat'
const props = defineProps<{
  flight?:string; chat: Conversation; open: boolean; online: boolean; self: string
  send: (line: Line) => boolean
}>()
const emit = defineEmits<{close:[]}>()
const log=ref<HTMLElement>(), field=ref<HTMLTextAreaElement>()
const composing=ref(false), cooldown=ref(false), pinned=ref(true), missed=ref(0)
let timer=0, ended=0
const ready=computed(()=>props.online && !cooldown.value && !composing.value &&
  !props.chat.pending && !props.chat.failed && !!props.chat.draft.trim() && props.chat.draft.length<=500)
function bottom(){
  const el=log.value
  if(el)el.scrollTop=el.scrollHeight
  missed.value=0
  pinned.value=true
}
function scroll(){
  const el=log.value!
  pinned.value=el.scrollHeight-el.scrollTop-el.clientHeight<28
  if(pinned.value)missed.value=0
}
function resize(){
  const el=field.value
  if(el){el.style.height='auto';el.style.height=Math.min(110,el.scrollHeight)+'px'}
}
function edit(e:Event){
  const value=(e.target as HTMLTextAreaElement).value
  props.chat.draft=value
  props.chat.input(!!value.trim())
  props.chat.error=''
  resize()
  if(pinned.value)bottom()
}
function submit(){
  if(!ready.value)return
  if(!props.send({text:props.chat.draft.trim(),clientMessageId:crypto.randomUUID()}))return
  props.chat.draft=''
  props.chat.error=''
  props.chat.input(false)
  cooldown.value=true
  timer=window.setTimeout(()=>cooldown.value=false,700)
  nextTick(()=>{resize();bottom();field.value?.focus({preventScroll:true})})
}
function keydown(e:KeyboardEvent){
  if(e.isComposing || e.keyCode===229)return
  if(composing.value){
    if(e.key==='Enter')e.preventDefault()
    return
  }
  if(e.key==='Escape'){e.preventDefault();emit('close')}
  if(e.key!=='Enter'||e.shiftKey)return
  e.preventDefault()
  // Some IMEs send compositionend immediately before the committing Enter.
  if(!e.repeat && performance.now()-ended>45)submit()
}
function finish(){composing.value=false;ended=performance.now()}
watch(()=>props.open, async open=>{
  if(!open){composing.value=false;props.chat.input(false);return}
  props.chat.unread=0
  await nextTick()
  resize();bottom()
  if(matchMedia('(pointer:fine)').matches)field.value?.focus({preventScroll:true})
},{immediate:true})
watch(()=>props.chat.messages.at(-1),async m=>{
  if(!props.open||!m)return
  if(pinned.value||m.userId===props.self){await nextTick();bottom()}
  else missed.value++
})
onBeforeUnmount(()=>{clearTimeout(timer);props.chat.input(false)})
</script>

<template>
  <aside v-show="open" class="space-chat" aria-label="공간 채팅" @pointerdown.stop @click.stop @keydown.stop @keyup.stop>
    <header>
      <h2>공간 채팅</h2>
      <button type="button" class="quiet" :aria-pressed="chat.quiet"
        :title="chat.quiet?'다른 사람의 말풍선과 알림 보이기':'다른 사람의 말풍선과 알림 숨기기'"
        @click="chat.quiet=!chat.quiet">
        <component :is="chat.quiet?BellOff:Bell" :size="14"/> 집중 모드
      </button>
      <button aria-label="패널 닫기" type="button" @click="emit('close')"><X :size="18"/></button>
    </header>
    <div class="messages" role="log" ref="log" @scroll="scroll">
      <div class="empty-chat" v-if="!chat.messages.length">아직 대화가 없습니다.</div>
      <div v-for="m in chat.messages" :key="m.messageId??m.id" class="chat-line" :class="{mine:!m.system&&m.userId===self,'system-note':m.system}">
        <template v-if="m.system"><Traveler v-if="m.text.startsWith('님')" :flight="flight" :id="m.userId" :name="m.nickname"/>{{m.text}}</template>
        <template v-else><b><Traveler :id="m.userId" :flight="flight" :name="m.userId===self?'나':m.nickname||'참석자'"/></b><span>{{m.text}}</span></template>
      </div>
    </div>
    <button type="button" class="jump" v-if="missed" @click="bottom"><ArrowDown :size="14"/> 새 메시지 {{missed}}</button>
    <div class="chat-status" v-if="!online||chat.error" role="status">{{chat.error || '연결을 기다리고 있어요.'}}</div>
    <div v-if="chat.failed" class="retry-line">
      <div><b>전송 미확인</b><span>{{chat.failed.text}}</span></div>
      <button type="button" :disabled="!online" @click="send(chat.failed)">재시도</button>
      <button type="button" aria-label="재전송 취소" @click="chat.failed=undefined"><X :size="14"/></button>
    </div>
    <form class="chat-form" @submit.prevent="submit">
      <textarea ref="field" aria-label="채팅 메시지" :value="chat.draft" maxlength="500" rows="1"
        placeholder="메시지를 입력하세요" @input="edit" @keydown="keydown"
        @compositionstart="composing=true" @compositionend="finish" @blur="chat.input(false)"></textarea>
      <button type="submit" aria-label="전송" :disabled="!ready"><Send :size="18"/></button>
    </form>
    <footer><span v-if="chat.pending" role="status">보내는 중…</span><span v-else>{{chat.quiet?'상대 말풍선과 초대 알림 숨김':'Enter 전송 · Shift + Enter 줄바꿈'}}</span><span>{{chat.draft.length}} / 500</span></footer>
  </aside>
</template>

<style src="./spatialChat.css"></style>
