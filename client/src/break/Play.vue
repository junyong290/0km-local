<script setup lang="ts">
import { computed,ref,onMounted,onBeforeUnmount } from 'vue'
import { LockKeyhole, PlaneTakeoff, ArrowDown, ArrowLeft, ArrowRight, RotateCw, ChevronsDown } from 'lucide-vue-next'
import { catalog,format,portrait,type Match,type Player,type Input } from './games'
import PieceArt from './PieceArt.vue'
import Cover from './Cover.vue'
import Sketch from './Sketch.vue'
const props=defineProps<{match:Match;me:Player;now:()=>number;best?:number}>()
const emit=defineEmits<{send:[Input]}>()
const game=props.match.game,b=computed(()=>props.match.board)
const time=ref(props.now()-props.match.start)
const left=computed(()=>Math.max(0,Math.ceil(((game==='draw'&&!props.match.chosen?props.match.drawTime:props.match.end)-props.match.start-time.value)/1000)))
const step=computed(()=>Math.min(3,Math.floor(time.value/5000)))
const ended=computed(()=>!props.match.forever&&time.value>=props.match.end-props.match.start)
const current=computed(()=>b.value.holes.findIndex(([a,z])=>a<=time.value&&time.value<z))
const target=computed(()=>current.value!==b.value.caught?b.value.holes[current.value]?.[2]:-1)
const signal=computed(()=>b.value.attempts[step.value]?'result':time.value>=b.value.lights[step.value]?'go':'wait')
const flash=computed(()=>b.value?.flash&&!['mole','signal','circle'].includes(game)&&time.value-b.value.flashAt<510)
const mistake=computed(()=>['MISS','다시 확인','보드 가득 참'].includes(b.value?.label))
const attempt=(v:number,i:number)=>v<0?'부정 출발':v?v+' ms':step.value>i?'시간 초과':(i+1)+'회'
const products=['coffee','water','juice','sandwich'],names=['커피','물','주스','샌드위치'],cost=[3,1,2,5]
const controls=[ArrowLeft,ArrowRight,RotateCw,ArrowDown,ChevronsDown]
const keylist=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space','KeyC']
const field=computed(()=>{
  const board=b.value,values=[...board.grid]
  for(const j of board.shape){
    const x=board.x+j%4,y=Math.floor(j/4)
    values[(y+board.ghost)*10+x]=-1
  }
  for(const j of board.shape)values[(Math.floor(j/4)+board.y)*10+board.x+j%4]=board.kind
  return values
})
const zone=(n:number)=>n<2?'로비':n<6?'카페':n<10?'스터디룸':n<15?'도서관':n<21?'스카이 라운지':'전망대'
const floors=computed(()=>b.value.floors.map((x,i,a)=>({
  x:x-a[a.length-1],w:b.value.widths[i],n:b.value.hits+1+i-a.length
})))
const widthStyle=(w:number)=>({left:(1-w)*50+'%',width:w*100+'%'})
const blockPreview=computed(()=>[
  {cells:b.value.held,kind:b.value.heldKind,title:'보관 C'},
  {cells:b.value.next,kind:b.value.nextKind,title:'NEXT'}
])
const bag=computed(()=>b.value.holes[current.value]?.[3]===1)
let lastTarget=-1,frameAt=-1
const moving=ref<HTMLElement>()
let landingUntil=0
let frame=0,repeat=0,lastPress=-1000
function tick(){
  const t=props.now()-props.match.start
  // Update only the moving floor at display rate. Repainting the skyline or a
  // whole scoreboard per frame competes with the underlying flight video.
  if(game==='tower'&&moving.value&&t>=b.value.locked&&t>=landingUntil){
    frameAt=Math.floor(t)
    const x=-88*Math.cos(Math.PI*(frameAt-b.value.locked)/b.value.period)/b.value.width
    moving.value.style.transform='translateX('+x+'%)'
  }
  // Only invalidate the Vue tree on a visible change. The flying floor
  // above is a single composited transform, independent of HUD updates.
  const prev=time.value
  const crossed=(at:number)=>prev<at&&t>=at
  let update=Math.floor(prev/1000)!==Math.floor(t/1000)||crossed(0)
  if(t>=0&&b.value){
    const board=b.value
    if(game==='tower')update||=crossed(board.locked)||crossed(board.flashAt+650)
    if(game==='signal')update||=crossed(board.lights[Math.floor(t/5000)])
    if(game==='mole'){
      const slot=board.holes[current.value]
      update||=slot?crossed(slot[1]-80)||crossed(slot[1]):board.holes.some(h=>crossed(h[0]))
      update||=crossed(board.flashAt+180)||crossed(board.flashAt+480)
    }
    if(game==='blocks'&&board.clearedAt)update||=crossed(board.clearedAt+330)
    if(board.flash)update||=crossed(board.flashAt+510)
  }
  if(game==='draw'&&t-prev>=90)update=true
  if(update)time.value=t
  frame=requestAnimationFrame(tick)
}
function tap(key:number){
  const t=props.now()-props.match.start
  if(t<0||ended.value||props.match.phase!=='play')return
  if(game==='tower'&&(t<b.value.locked||t-lastPress<280))return
  if(game==='blocks'&&t-lastPress<42)return
  if(game==='mole'){
    if(current.value<0||lastTarget===current.value||current.value===b.value.caught)return
    if(target.value===key)lastTarget=current.value
    emit('send',{key,appearance:current.value});return
  }
  if(game==='blocks'&&key===5&&b.value.holdUsed)return
  if(game==='tower'){
    if(!moving.value||frameAt<b.value.locked)return
    landingUntil=t+280
  }
  lastPress=t
  emit('send',game==='tower'?{key,frameAt}:{key})
}
function key(e:KeyboardEvent){
  if(game==='draw'||game==='circle')return false
  const k=game==='blocks'?keylist.indexOf(e.code):['tower','signal'].includes(game)&&e.code==='Space'?0:
    game==='mole'&&/^[1-9]$/.test(e.key)?Number(e.key)-1:
    ['shop','gate'].includes(game)&&/^[1-6]$/.test(e.key)?Number(e.key)-1:-1
  if(k<0)return false
  if(!e.repeat||(game==='blocks'&&[0,1,3].includes(k)))tap(k)
  return true
}
defineExpose({key})
function release(){clearTimeout(repeat)}
function press(e:PointerEvent,k:number){
  if(!e.isPrimary||e.button!==0)return
  release();tap(k)
  if(game==='blocks'&&[0,1,3].includes(k)){
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const again=()=>{tap(k);repeat=window.setTimeout(again,85)}
    repeat=window.setTimeout(again,260)
  }
}
onMounted(()=>{tick();window.addEventListener('blur',release)})
onBeforeUnmount(()=>{cancelAnimationFrame(frame);release();window.removeEventListener('blur',release)})
</script>
<template>
<div class="br-play" :data-board="game">
  <div class="br-score">
    <small>{{match.round+1}} / {{match.order.length}}</small>
    <strong>{{catalog[game].name}}</strong>
    <span v-if="b">{{b.hits}}{{catalog[game].unit}} · {{b.combo}}연속</span>
    <span v-else>{{match.roster.find(p=>p.artist)?.name}} · 그리는 중</span>
    <b :key="me.points">{{match.mode==='trio'?b.score+'점':format(game,me.points)}}</b>
    <strong v-if="!match.forever" class="br-time" :class="{urgent:time>0&&left<=5}">{{time<0?(game==='draw'?5:20):left}}초</strong><strong v-else class="br-time">∞</strong>
  </div>
  <div v-if="match.group" class="br-racers">
    <span v-for="p in match.roster" :key="p.id"><img :src="portrait(p.avatar)" alt=""/>{{p.me?'나':p.name}} {{!p.online?'연결 중':p.artist?'그리는 중':p.solved?'정답 ✓':format(match.mode,p.points)}}<template v-if="game==='blocks'"> · {{p.hits}}줄</template></span>
  </div>
  <section v-if="match.phase==='between'" class="br-center">
    <h2>{{game==='draw'?match.word:catalog[game].name}}</h2>
    <strong>{{game==='draw'?me.solved?'정답!':'다음 차례':b.score+'점'}}</strong>
  </section>
  <section v-else-if="time<0" class="br-center">
    <div class="br-reel" v-if="match.mode==='trio'">
      <span v-for="(k,i) in match.order" :key="k" :class="{active:i===match.round}" :style="{animationDelay:i*.09+'s'}">{{catalog[k].name}}</span>
    </div>
    <span class="br-art br-intro" :data-game="game"><Cover :game="game"/></span>
    <h2>{{game==='draw'?(me.artist?'내가 그릴 차례':'친구가 그릴 차례'):catalog[game].name}}</h2>
    <p>{{game==='draw'&&!match.group?'제시어를 고르고 45초 동안 그려 보세요.':catalog[game].help}}</p>
    <strong :key="Math.ceil(-time/1000)" class="br-count">{{Math.ceil(-time/1000)}}</strong>
  </section>
  <section v-else-if="ended" class="br-center">기록을 확인하고 있어요…</section>
  <template v-else>
    <small class="br-hint" v-if="game!=='draw'" :class="{responding:flash}">{{catalog[game].help}}<template v-if="game==='mole'"> · +100 / −150</template></small>
    <div v-if="game==='mole'" class="br-meadow br-square">
      <button v-for="i in 9" :key="i" :aria-label="i+'번 구멍'" :class="{up:target===i-1,bag:target===i-1&&bag}" @pointerdown="press($event,i-1)" @click="!$event.detail&&tap(i-1)">
        <span><i v-if="target===i-1||current===b.caught&&b.holes[b.caught]?.[2]===i-1&&time-b.flashAt<180" :key="current"
          :class="{caught:target!==i-1,leaving:target===i-1&&b.holes[current][1]-time<80}">
          <PieceArt :kind="bag?'bag':'mole'"/>
        </i></span>
        <em v-if="b.cell===i-1&&time-b.flashAt<480&&target!==i-1" :key="b.flash" :class="{bad:b.label[0]!=='+'}">{{b.label}}</em>
      </button>
    </div>
    <Sketch v-else-if="game==='draw'||game==='circle'" :match="match" :me="me" @send="emit('send',$event)"/>
    <div v-else-if="game==='signal'" class="br-signal">
      <button :class="{lit:signal==='go',early:b.attempts[step]<0}" @pointerdown="press($event,0)" @click="!$event.detail&&tap(0)">
        <small><PlaneTakeoff :size="17"/> RUNWAY &nbsp; 0{{step+1}}</small>
        <span class="br-lamps" :data-state="signal"><i/><i/><i/></span><b>{{b.attempts[step]?attempt(b.attempts[step],step):signal==='go'?'이륙!':'대기'}}</b>
        <span>{{signal==='result'?step===3?'판정 완료':'다음 신호 준비':'탭 또는 Space'}}</span>
      </button>
      <div><span v-for="(v,i) in b.attempts" :key="i">{{attempt(v,i)}}</span></div>
    </div>
    <div v-else-if="game==='gate'||game==='shop'" class="br-quiz" :class="game">
      <div v-if="game==='gate'" class="br-ticket">
        <div><small>0km &nbsp; BOARDING PASS</small><strong><PlaneTakeoff/> {{b.city}}</strong></div>
        <div><small>GATE</small><strong>{{b.gate}}</strong></div>
      </div>
      <div v-else class="br-receipt"><small>0km &nbsp; CABIN CART &nbsp; / &nbsp; 주문 {{String(b.hits+1).padStart(2,'0')}}</small><div class="br-store">
        <span v-for="(qty,i) in b.qty" :class="{order:qty}" :key="i">
          <PieceArt :kind="products[i]"/>{{names[i]}}<small>{{cost[i]}}천 원</small><b>{{qty?'× '+qty:'—'}}</b>
        </span>
      </div></div>
      <div class="br-options"><button v-for="(v,i) in b.options" :key="i" @click="tap(i)">{{game==='shop'?v+',000원':v}}</button></div>
      <b>정확도 {{Math.round(100*b.hits/Math.max(1,b.hits+b.misses))}}%</b>
    </div>
    <button v-else-if="game==='tower'" :data-level="Math.min(5,b.level)" class="br-sky" aria-label="한 층 쌓기" @pointerdown="press($event,0)" @click="!$event.detail&&tap(0)">
      <span class="br-sun"/><span class="br-cloud"/><span class="br-cloud"/>
      <span class="br-city"><i v-for="j in 22" :key="j" :style="{height:22+(j*39)%72+'%'}"/></span>
      <strong>LV {{b.level}} · {{b.hits}}층 <small>{{zone(b.hits)}}</small></strong>
      <span class="br-level" v-if="b.levelUp&&time-b.flashAt<650" :key="b.level">LEVEL UP</span>
      <small>PERFECT {{b.perfect}}</small>
      <span class="br-highrise">
        <span v-for="(f,i) in floors" :key="f.n" class="br-floor" :class="{foundation:f.n===0}" :data-zone="zone(f.n)"
          :style="{...widthStyle(f.w),transform:'translate('+f.x/f.w*100+'%,'+(floors.length-i-1)*100+'%)'}"><i v-for="j in 5" :key="j"/><b>{{f.n===0?'0km':f.n+'F'}}</b></span>
        <span v-if="time>=b.locked||b.label==='MISS'" :key="b.flash" class="br-floor flying" :data-zone="zone(b.hits+1)"
          ref="moving" :class="{miss:time<b.locked}" :style="[widthStyle(b.width),time<b.locked?{transform:'translateX('+b.offset*100/b.width+'%)'}:{}]"><i v-for="j in 5" :key="j"/><b>{{b.hits+1}}F</b></span>
      </span>
    </button>
    <div v-else-if="game==='blocks'" class="br-blocks">
      <div class="br-field"><i v-for="(v,i) in field" :key="i" :data-v="v"/>
        <template v-if="b.clearedAt&&time-b.clearedAt<330">
          <em v-for="row in b.cleared" :key="b.clearedAt+'-'+row" :style="{top:row*5+'%'}"/>
        </template>
      </div>
      <div class="br-next">
        <component v-for="(slot,j) in blockPreview" :key="j" :is="j?'div':'button'" :class="j?'br-queue':'br-hold'"
          :disabled="!j&&b.holdUsed" @pointerdown="!j&&press($event,5)" @click="!j&&!$event.detail&&tap(5)">
          <b>{{slot.title}}</b>
          <span class="br-mini" :class="{empty:!slot.kind,line:slot.kind===1}">
            <i v-for="i in 8" :key="i" :data-v="slot.cells.includes(i-1)?slot.kind:0"/>
          </span>
          <small v-if="!j"><LockKeyhole v-if="b.holdUsed" :size="12"/>{{b.holdUsed?'착지 후':slot.kind?'교환':'보관'}}</small>
        </component>
        <small v-if="match.forever">최고 {{Math.max(best||0,b.raw)}}점</small>
      </div>
      <div class="br-controls"><button v-for="(icon,i) in controls" :key="i" :aria-label="['왼쪽','오른쪽','회전','한 칸 아래','즉시 착지'][i]"
        @pointerdown="press($event,i)" @lostpointercapture="release" @pointerup="release" @pointercancel="release" @click="!$event.detail&&tap(i)"><component :is="icon"/></button></div>
    </div>
    <span class="br-flash" v-if="flash" :key="b.flash" :class="{bad:mistake}">{{mistake?'×':'✓'}} {{b.label}}</span>
  </template>
</div>
</template>
