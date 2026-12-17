<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ArrowDown, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Crown, Gamepad2, Info, MessageCircle, Plane, Send, Users, WifiOff, X } from 'lucide-vue-next'
import Traveler from './Traveler.vue'
import {traveler} from './social'
import { viewOf, type LoungeProps } from './lounge'
import { crewKind } from './wardrobe'
import type { makeLounge } from './loungeScene'

const props = withDefaults(defineProps<LoungeProps>(), {limit:300})
const emit = defineEmits<{send:[text:string]}>()
const stage = ref<HTMLElement>(), area = ref<HTMLElement>(), field = ref<HTMLTextAreaElement>(), log = ref<HTMLElement>()
const compact = ref(false), drawer = ref<'chat'|'summary'>(), unread = ref(0)
const chatOpen = computed(()=> !compact.value || drawer.value === 'chat')
const departing = computed(()=> props.countdown != null && props.countdown >= 0 && props.countdown <= 3)
const view = viewOf(props)
// Large flights retain their full capacity. Page just the rendered rigs.
const page = ref(Math.max(0,Math.floor(props.people.findIndex(p=>String(p.id)===String(props.me))/8)))
const pages = computed(()=>Math.max(1,Math.ceil(props.people.length/8)))
watch(pages,n=>page.value=Math.min(page.value,n-1))
const group = computed(()=>props.people.slice(page.value*8,page.value*8+8))
const loaded = reactive(new Set<string>())
const balloons = reactive(new Map<string,{id:string;text:string}>())
const expiry = new Map<string,number>()
const fallback = ref(false)
let scene:ReturnType<typeof makeLounge>|undefined, gone=false
let small:MediaQueryList
function adapt(){compact.value = small.matches; drawer.value = undefined}
function toggle(name:'chat'|'summary'){drawer.value = drawer.value===name ? undefined : name}
function escape(){
  if(composing.value)return
  drawer.value = undefined
  field.value?.blur()
}
onMounted(async()=>{
  small = matchMedia('(max-width: 820px), (max-height: 560px)')
  small.addEventListener('change',adapt)
  adapt()
  bottom()
  try {
    const {makeLounge} = await import('./loungeScene')
    if(gone)return
    scene = makeLounge(stage.value!,area.value!,view,(id,ok)=>ok?loaded.add(id):loaded.delete(id),()=>fallback.value=true)
    scene.sync(group.value)
    scene.begin(departing.value)
  } catch(e) {
    fallback.value=true
    console.warn('Lounge rendering unavailable',e)
  }
})
watch(group,guests=>{
  scene?.sync(guests)
  for(const id of balloons.keys())if(!guests.some(g=>String(g.id)===id))clearBalloon(id)
},{deep:true,flush:'post'})
watch(departing,start=>{scene?.begin(start); if(start)escape()})

const draft = ref(''), composing = ref(false), pinned = ref(true)
let lastComposition=-Infinity
function finish(){composing.value=false;lastComposition=performance.now()}
function bottom(){
  if(log.value)log.value.scrollTop=log.value.scrollHeight
  pinned.value=true
  unread.value=0
}
function scroll(){
  const el=log.value!
  pinned.value=el.scrollHeight-el.scrollTop-el.clientHeight<28
  if(pinned.value && chatOpen.value)unread.value=0
}
function clearBalloon(id:string){
  clearTimeout(expiry.get(id));expiry.delete(id);balloons.delete(id)
}
function submit(){
  const text=draft.value.trim()
  if(!text || composing.value || props.busy || departing.value || text.length>props.limit)return
  emit('send',text)
  draft.value=''
  field.value?.focus({preventScroll:true})
  bottom()
}
function key(e:KeyboardEvent){
  if(e.isComposing || e.keyCode===229 || composing.value)return
  if(e.key!=='Enter'||e.shiftKey)return
  e.preventDefault()
  if(!e.repeat && performance.now()-lastComposition>45)submit()
}
watch(chatOpen, async open=>{
  if(open){await nextTick();bottom()}
  else composing.value=false
})
// Diff message ids, not the array reference. Poll snapshots include history.
let known = new Set(props.messages.map(m=>String(m.id)))
watch(()=>props.messages.map(m=>String(m.id)), ids=>{
  const added = props.messages.filter(m=>!known.has(String(m.id)))
  known = new Set(ids)
  if(!added.length)return
  for(const m of added){
    if(m.system || m.author==null)continue
    const stamp=typeof m.at==='string'?Date.parse(m.at):m.at
    if(stamp && Date.now()-stamp>10000)continue
    const id=String(m.author)
    clearBalloon(id)
    balloons.set(id,{id:String(m.id),text:Array.from(m.text.trim()).slice(0,46).join('')})
    expiry.set(id,window.setTimeout(()=>clearBalloon(id),4300))
  }
  if(chatOpen.value && (pinned.value||added.some(m=>String(m.author)===String(props.me))))nextTick(bottom)
  else unread.value+=added.length
})
onBeforeUnmount(()=>{
  gone=true
  small?.removeEventListener('change',adapt)
  for(const timer of expiry.values())clearTimeout(timer)
  scene?.dispose()
})
</script>
<template>
  <section class="boarding-lounge" :class="{'lounge-start':departing,'lounge-flat':fallback}"
    :aria-label="view.gate?'탑승 라운지':'게임 라운지'" @keydown.stop @keyup.stop @keydown.esc="escape"
    @pointerdown.stop @click.stop @wheel.stop>
    <div ref="stage" class="lounge-stage" :style="{backgroundImage:view.gate&&!fallback?'none':'url('+view.backdrop+')'}" aria-hidden="true"></div>
    <div class="lounge-top lounge-panel" :inert="departing">
      <div class="lounge-brand">
        <component :is="view.gate?Plane:Gamepad2" :size="20"/>
        <div><small>0km {{ view.gate?'BOARDING':'PLAY' }} LOUNGE</small><h2>{{title}}</h2></div>
        <span class="lounge-count"><Users :size="14"/>{{people.length}} / {{capacity}}</span>
        <div class="lounge-pages" v-if="pages>1">
          <button type="button" aria-label="이전 참여자" :disabled="!page" @click="page--"><ChevronLeft :size="15"/></button>
          <span aria-live="polite">{{page+1}} / {{pages}}</span>
          <button type="button" aria-label="다음 참여자" :disabled="page+1===pages" @click="page++"><ChevronRight :size="15"/></button>
        </div>
      </div>
      <div class="lounge-toolbar"><slot name="toolbar"/></div>
    </div>
    <div class="lounge-field" ref="area" aria-label="참여자" @click="escape">
      <div v-for="person in group" :key="person.id" class="lounge-tag" @click.stop="traveler(person.speaker||String(person.id),$event,flight)" :data-guest="person.id"
        :class="{'lounge-me':String(person.id)===String(me)}">
        <transition name="lounge-pop">
          <span v-if="balloons.has(String(person.id))" class="lounge-balloon" :key="balloons.get(String(person.id))!.id"
            aria-hidden="true">{{balloons.get(String(person.id))!.text}}</span>
        </transition>
        <div class="lounge-name">
          <Crown v-if="person.host" aria-label="방장" :size="13"/>
          <Traveler :id="person.speaker||String(person.id)" :flight="flight" :name="person.name"/>
          <em v-if="String(person.id)===String(me)">나</em>
        </div>
        <span class="lounge-state">
          <template v-if="person.seat">{{person.seat}} · </template>
          <template v-if="person.status">{{person.status}}</template>
          <template v-else-if="person.online===false"><WifiOff :size="11"/> 연결 중</template>
          <template v-else-if="person.ready"><Check :size="12"/> 준비 완료</template>
          <template v-else><Clock3 :size="11"/> 준비 중</template>
        </span>
        <img v-if="fallback" :src="'/models/atelier/'+crewKind(person.outfit?.kind||'boy')+'.webp'" alt="">
        <span v-else-if="!loaded.has(String(person.id))" class="lounge-wait">···</span>
      </div>
    </div>
    <div v-if="compact" class="lounge-switches" :inert="departing">
      <button type="button" :aria-expanded="drawer==='summary'" @click="toggle('summary')"><Info :size="16"/> {{view.gate?'비행':'게임'}} 정보</button>
      <button type="button" :aria-expanded="drawer==='chat'" @click="toggle('chat')"><MessageCircle :size="16"/> 채팅 <b v-if="unread">{{unread}}</b></button>
    </div>
    <div class="lounge-rail" :inert="departing">
      <aside class="lounge-summary lounge-panel" v-show="!compact||drawer==='summary'">
        <button v-if="compact" class="lounge-dismiss" type="button" aria-label="정보 닫기" @click="escape"><X :size="16"/></button>
        <slot name="summary"/>
      </aside>
      <aside class="lounge-chat lounge-panel" v-show="chatOpen" aria-label="라운지 채팅">
        <div class="lounge-chat-title"><MessageCircle :size="16"/>라운지 채팅
          <button v-if="compact" type="button" aria-label="채팅 접기" @click="escape"><ChevronDown :size="18"/></button>
        </div>
        <div class="lounge-log" role="log" ref="log" @scroll="scroll">
          <p v-if="!messages.length" class="lounge-empty">친구에게 첫인사를 건네 보세요.</p>
          <p v-for="m in messages" :key="m.id" :class="{'lounge-event':m.system,'lounge-mine':String(m.author)===String(me)}">
            <Traveler :id="people.find(u=>u.id===m.author)?.speaker||String(m.author||'')" :name="!m.system&&String(m.author)===String(me)?'나':m.name" :flight="flight"/>{{m.system&&m.name?m.text.replace(m.name,''):' '+m.text}}</p>
        </div>
        <button v-if="unread" type="button" class="lounge-unread" @click="bottom"><ArrowDown :size="13"/>새 메시지 {{unread}}</button>
        <form class="lounge-compose" @submit.prevent="submit">
          <textarea v-model="draft" aria-label="라운지 메시지" placeholder="메시지 입력" :maxlength="limit" ref="field" rows="1"
            @keydown="key" @compositionstart="composing=true" @compositionend="finish"></textarea>
          <button type="submit" :disabled="busy||composing||!draft.trim()" aria-label="전송"><Send :size="16"/></button>
        </form>
      </aside>
    </div>
    <div class="lounge-bottom" :inert="departing">
      <span v-if="notice" class="lounge-note lounge-panel" role="status">{{notice}}</span>
      <div class="lounge-actions"><slot name="actions"/></div>
    </div>
    <div v-if="departing" class="lounge-countdown" role="status">
      <strong :key="countdown??0">{{countdown ? Math.ceil(countdown) : view.gate?'출발':'시작'}}</strong>
    </div>
    <slot />
  </section>
</template>
<style src="./lounge.css"></style>
