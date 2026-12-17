<script setup lang="ts">
import { onBeforeUnmount, onMounted, onUpdated, ref } from 'vue'
import { BookOpen, Coffee, Gamepad2, Moon } from 'lucide-vue-next'
import { Vector3 } from 'three'
import Traveler from './Traveler.vue'
import type { Project } from './headAnchor'
import type { Speaker, Conversation } from './spatialChat'

const props=defineProps<{people:Speaker[]; self:string; chat:Conversation; walking?:string; flight?:string}>()
const root=ref<HTMLElement>()
const states={
  FOCUS: [BookOpen,'공부 중'], PAUSED: [Coffee,'휴식 중'],
  GAME: [Gamepad2,'게임 중'], AWAY: [Moon,'자리 비움'],
} as const
function status(person:Speaker) {
  const activity=person.id===props.self ? props.chat.activity : props.chat.signals.get(person.id)
  return activity==='GAME'||activity==='AWAY'?states[activity]:
    person.studyState==='FOCUS'||person.studyState==='PAUSED'?states[person.studyState]:undefined
}
function writing(id:string) {
  return (!props.chat.quiet || props.self===id) &&
    (props.self===id ? props.chat.activity : props.chat.signals.get(id))==='TYPING'
}
interface Tag {
  el:HTMLElement; anchor:string; visible:boolean; checked:number; hidden:boolean
  width:number; height:number; x:number; y:number; distance:number; last:string
  priority:number; face:Rect
}
let tags:Tag[]=[], width=0, height=0
const point=new Vector3(), dir=new Vector3(), candidates:Tag[]=[], placed:Tag[]=[]
interface Rect { x:number; y:number; width:number; height:number }
let hud:Element[]=[], exclusions:Rect[]=[]
function overlaps(t:Rect, p:Rect){
  return t.x<p.x+p.width+6 && t.x+t.width+6>p.x && t.y<p.y+p.height+4 && t.y+t.height+4>p.y
}
let lastPaint:(()=>void)|undefined
function measure(){
  const layer=root.value
  if(!layer)return
  width=layer.clientWidth; height=layer.clientHeight
  const origin=layer.getBoundingClientRect()
  exclusions=hud.map(el=>{
    const r=el.getBoundingClientRect()
    return {x:r.x-origin.x,y:r.y-origin.y,width:r.width,height:r.height}
  }).filter(r=>r.width && r.height)
  tags=Array.from(layer.children,child=>{
    const el=child as HTMLElement
    return {el, face:{x:0,y:0,width:0,height:0}, anchor:el.dataset.anchor!, visible:false, checked:-Infinity, hidden:true,
      width:el.offsetWidth,height:el.offsetHeight,x:0,y:0,distance:0,last:'',
      priority:el.querySelector('.speech')?2:el.classList.contains('own')?1:0}
  })
  lastPaint?.()
}
const observer=new ResizeObserver(measure)
function changed(){
  if(!root.value)return
  const layer=root.value
  const frame=layer.parentElement!
  const scope=frame.classList.contains('boarding-viewport') ? frame.parentElement! : frame
  const next=Array.from(scope.querySelectorAll(
    '.seat-look-tools,.walk-pad,.cabin-chat-toggle,.space-chat,.boarding-bar > button,.boarding-route,.air-id,.air-clock,.air-tools,.hud'
  ))
  if(next.length===hud.length && next.every((n,i)=>n===hud[i]) &&
    layer.children.length===tags.length && tags.every((t,i)=>t.el===layer.children[i] && t.anchor===t.el.dataset.anchor))return
  hud=next
  observer.disconnect()
  for(const node of hud)observer.observe(node)
  if(root.value){
    observer.observe(root.value)
    for(const child of root.value.children)observer.observe(child)
  }
  measure()
}
onMounted(changed)
onUpdated(changed)
onBeforeUnmount(()=>{observer.disconnect();lastPaint=undefined})
// Read from the actual rendered bones, including seating and camera blends.
// No scene traversal or DOM measurement in the frame loop.
let source: Parameters<Project> | undefined
function draw(){
  if(!source || !width || !height || !tags.length)return
  const [camera, find, blocked]=source
  const now=performance.now()
  candidates.length=placed.length=0
  for(const tag of tags){
    tag.visible=false
    const head=find(tag.anchor)
    if(!head)continue
    head.top(point)
    dir.subVectors(point,camera.position)
    const d=dir.length()
    if(d<.22||d>(tag.priority?13:9))continue
    point.project(camera)
    if(Math.abs(point.x)>1||Math.abs(point.y)>1||point.z< -1||point.z>1)continue
    if(now-tag.checked>135){
      tag.hidden=blocked(camera.position,dir.multiplyScalar(1/d),d)
      tag.checked=now
    }
    if(tag.hidden)continue
    tag.distance=d
    tag.x=(point.x+1)*width*.5
    tag.y=(1-point.y)*height*.5-5
    // Reserve a small area below the projected crown so the nearer
    // speaker's label doesn't cover another character's eyes.
    const radius=Math.min(58,height*camera.projectionMatrix.elements[5]*.115/d)
    tag.face.x=tag.x-radius
    tag.face.y=tag.y+6
    tag.face.width=radius*2
    tag.face.height=radius*1.9
    candidates.push(tag)
  }
  candidates.sort((a,b)=>b.priority-a.priority||a.distance-b.distance)
  for(const t of candidates){
    const x=t.x, y=t.y
    t.x=Math.round(Math.max(6,Math.min(width-t.width-6,x-t.width/2)))
    t.y=Math.round(y-t.height)
    if(t.y<4 && t.priority===2 && y>8){
      // A near head can reach the top of the viewport. Prefer a side
      // placement to clipping the bubble or obscuring ears and hats.
      t.x=Math.round(x>width/2?x-t.width-42:x+42)
      t.y=4
    }
    const face=candidates.find(p=>p!==t && overlaps(t,p.face))?.face
    if(face){
      const left=Math.floor(face.x-t.width-7), right=Math.ceil(face.x+face.width+7)
      const alternate=left>=4 && (right+t.width>width-4 || Math.abs(t.x-left)<Math.abs(t.x-right))?left:right
      if(alternate>=4 && alternate+t.width<=width-4 && Math.abs(x-alternate-t.width/2)<154)t.x=alternate
    }
    // Prefer a small lift. At the top edge, slide beside the nearest control
    // instead of drawing a name through a button or over the avatar's face.
    for(let pass=0;pass<4;pass++){
      const hit=placed.find(p=>overlaps(t,p)) || exclusions.find(p=>overlaps(t,p))
      if(!hit)break
      const above=Math.floor(hit.y-t.height-6)
      if(above>=4 && y-above-t.height<90){ t.y=above;continue }
      const left=Math.floor(hit.x-t.width-7), right=Math.ceil(hit.x+hit.width+7)
      t.x=left>=4 && (right+t.width>width-4 || Math.abs(t.x-left)<Math.abs(t.x-right))?left:right
    }
    if(t.y<4||t.x<4||t.x+t.width>width-4||Math.abs(x-t.x-t.width/2)>155 ||
      placed.length>=12||placed.some(p=>overlaps(t,p))||exclusions.some(p=>overlaps(t,p)))continue
    const pos='translate3d('+t.x+'px,'+t.y+'px,0)'
    if(t.last!==pos){ t.el.style.transform=pos;t.last=pos }
    t.visible=true
    placed.push(t)
  }
  for(const t of tags){
    const v=t.visible?'visible':'hidden'
    if(t.el.style.visibility!==v)t.el.style.visibility=v
  }
}
const paint:Project=(camera,find,blocked)=>{
  if(!source||source[0]!==camera||source[1]!==find)source=[camera,find,blocked]
  lastPaint=draw
  draw()
}
defineExpose({paint})
</script>
<template>
  <div class="speech-layer" ref="root" :data-motion="walking">
    <div class="head-tag" v-for="person in people" :key="person.id" :data-anchor="person.anchor"
      :class="{own:self===person.id}">
      <Transition name="speech">
        <div v-if="writing(person.id)" class="speech dots" key="typing" title="채팅 입력 중"><i/><i/><i/></div>
        <div v-else-if="chat.bubbles.has(person.id) && (!chat.quiet || self===person.id)"
          class="speech" :key="chat.bubbles.get(person.id)?.id">{{chat.bubbles.get(person.id)?.text}}</div>
      </Transition>
      <div class="name-tag">
        <component v-if="status(person)" :is="status(person)![0]" :aria-label="status(person)![1]" :size="13"/>
        <Traveler :id="person.id" :flight="flight" :name="person.nickname"><span>{{person.nickname}}</span></Traveler>
      </div>
    </div>
  </div>
</template>
