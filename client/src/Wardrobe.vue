<script setup lang="ts">
import AtlasCover from './AtlasCover.vue'
import { computed, onMounted, ref, watch } from 'vue';
import { Check, LockKeyhole, Shuffle,RotateCcw,ChevronLeft,Undo2,Sparkles,X,Coins } from 'lucide-vue-next';
import { api, errorText } from './api';
import { useStudio } from './store';
import {
  signature,animal, currentLook,streetColors,
  kinds,
  names,
  selectPart,
  type Catalog,
  type Outfit,
  type Wardrobe,
} from './wardrobe';
import {essentials,pieces,looks,collections,preview} from './fashion'
import AvatarPreview from './AvatarPreview.vue';
const store = useStudio(),
  catalog = ref<Catalog>(),
  state = ref<Wardrobe>(),
  o = ref<Outfit>(signature('snow')),
  slot = ref('top'),
  tab = ref('꾸미기'),
  note = ref(''),
  busy = ref(false),
  motion = ref('Idle'),
  preset = ref('1');
const dirty=computed(()=>Object.keys(o.value).some(k=>o.value[k] !== (state.value?.outfit ?? catalog.value?.defaults)?.[k]))
function cancelEdit(){
  clearDyes()
  o.value={...(state.value?.outfit ?? catalog.value?.defaults)}
  motion.value='Idle'
  note.value='마지막으로 적용한 모습으로 돌아왔어요.'
}
let generation=0
const endpoint = '/me/wardrobe';
const owned = (id: string) => !catalog.value?.rules[id] || state.value?.owned.includes(id) === true;
const allowed=(k:string,v:string)=>!catalog.value?.exclusions[o.value.kind]?.[k]?.includes(v)
const locked = computed(() => Object.values(o.value).some((v) => !owned(v)));
const items = computed(() =>
  Object.entries(catalog.value?.slots || {})
    .flatMap(([k, values]) => Object.entries(values).map(([v, label]) => ({ k, v, label })))
    .filter((i) =>
      tab.value === '꾸미기'
        ? slot.value==='suit'?!!pieces[i.v]?.joined:i.k === slot.value&&!pieces[i.v]?.joined
        : tab.value === '상점'
          ? !!catalog.value?.rules[i.v]
          : owned(i.v) &&
            i.v !== 'none' &&
            equipment.includes(i.k),
    ),
);
// Per-item preview dyes live only for this fitting. A saved explicit shade
// wins over the fabric default, including a pre-existing blue outfit.
const topDyes:Outfit={}
const dyedCards=ref<Outfit>({})
function clearDyes(){
  dyedCards.value={}
  for(const id of Object.keys(topDyes))delete topDyes[id]
}
function choose(k:string,v:string){
  if(!allowed(k,v)||busy.value)return
  remember()
  if(k==='kind'){
    if(v!==o.value.kind)ready.value=''
    motion.value='Idle'
    clearDyes()
  }
  if(k==='top' && essentials[o.value.top]){
    topDyes[o.value.top]=o.value.color
    o.value.color='original'
  }
  selectPart(o.value, k, v)
  if(k==='top' && essentials[v] && topDyes[v])o.value.color=topDyes[v]
  if(!slots.value.includes(slot.value))slot.value='top'
  note.value = owned(v) ? '' : '미리 입어 보는 중입니다. 보유한 아이템만 저장할 수 있어요.';
  if (k === 'study') motion.value = v;
}
function random() {
  if (!catalog.value) return;
  remember()
  for (const [k, choices] of Object.entries(catalog.value.slots)) {
    if(k==='kind'||['color','pants','shoes','skin','face','study'].includes(k))continue
    const values = Object.keys(choices).filter((v) => allowed(k, v) && owned(v));
    selectPart(o.value, k, values[Math.floor(Math.random() * values.length)]);
  }
  note.value = '새 코디를 입어 봤어요.';
}
function normalize(w:Wardrobe):Wardrobe{
  return {...w,outfit:currentLook(w.outfit),presets:Object.fromEntries(Object.entries(w.presets).map(([k,v])=>[k,currentLook(v)]))};
}
async function load() {
  const seq=++generation; state.value = undefined;history.value=[];
  if (!store.me){o.value=signature('snow');return}
  try {
    const loaded=await api<Wardrobe>(endpoint);
    if(seq!==generation)return;
    state.value=normalize(loaded);
    clearDyes()
    o.value = { ...state.value.outfit };
  } catch (e) {
    note.value = errorText(e);
  }
}
watch(() => store.me?.id, load);
onMounted(async () => {
  try {
    const [doc]=await Promise.all([fetch('/models/wardrobe.json',{cache:'no-cache'}).then(r=>r.json()),load()])
    catalog.value=doc
  } catch {
    note.value = '아이템 목록을 열 수 없습니다.';
  }
});
async function save(buy?: string, asPreset = false) {
  if (busy.value) return;
  busy.value = true;
  try {
    const seq=generation
    const result=await api<Wardrobe>(
      endpoint,
      'PUT',
      buy ? { buy } : { outfit: o.value, ...(asPreset ? { preset: preset.value } : {}) },
    );
    if(seq!==generation)return
    state.value=normalize(result);
    if(!buy){
      history.value=[];
      window.dispatchEvent(new Event('studio.outfit'))
      localStorage.setItem('studio.outfit',crypto.randomUUID())
    }
    note.value = buy
      ? '보관함에 추가했습니다.'
      : asPreset
        ? '현재 코디와 프리셋을 저장했습니다.'
        : '저장했습니다. 입장한 공간에도 반영됩니다.';
  } catch (e) {
    note.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
const motionNames: Outfit = {
  Idle: '대기',
  Walk: '걷기',
  Turn: '방향 전환',
  SitDown: '앉기',
  Study: '공부',
  StandUp: '일어서기',
};

const history=ref<Outfit[]>([]),group=ref('전체'),only=ref(false),ready=ref('')
const equipment=['top','bottom','foot','eyes','hat','neck','bag','pin','audio']
const tone:Outfit={suit:'color',top:'color',bottom:'pants',foot:'shoes'}
const order=['sheep','croc','leopard','snow','gecko','beagle','siam','hamster','giraffe','boy','girl']
const roster=computed(()=>order.filter(k=>group.value==='전체'||animal(k)===(group.value==='동물')))
const worn=computed(()=>equipment.filter(k=>!(k==='bottom'&&joined.value)&&o.value[k]&&o.value[k]!=='none'))
const slots=computed(()=>['top','bottom','foot','suit',...Object.keys(names).slice(3)].filter(k=>!['pants','color','shoes'].includes(k)&&(!animal(o.value.kind)||!['hair','hairColor'].includes(k))&&(!['beagle','hamster','siam','gecko'].includes(o.value.kind)||k!=='skin')&&(o.value.kind!=='hamster'||k!=='iris')))
function remember(){
 history.value=[...history.value.slice(-19),{...o.value}]
}
function set(look:Outfit){
 remember();o.value={...look};motion.value='Idle';note.value=''
 if(!slots.value.includes(slot.value))slot.value='top'
}
function undo(){const prev=history.value.pop();if(prev){o.value=prev;note.value='';motion.value='Idle';if(!slots.value.includes(slot.value))slot.value='top'}}
const streetPieces=new Set(Object.keys(streetColors))
function explain(k:string){
 return k==='bottom'?'햄스터 전용':k==='audio'?'귀·뿔과 간섭':k==='hat'?'귀·뿔과 간섭':'전용 체형'
}
const query=ref(''),style=ref(''),shade=ref(''),sort=ref(''),myOnly=ref(false)
const rack=ref<HTMLElement>()
const filtering=computed(()=>tab.value==='프리셋'||tab.value==='보관함'||tab.value==='꾸미기'&&!!tone[slot.value])
const recommended:Outfit={sheep:'011',croc:'034',leopard:'063',snow:'123',gecko:'112',beagle:'052',siam:'062',hamster:'015',giraffe:'074',boy:'043',girl:'111'}
const swatches:Outfit={블랙:'222028',그레이:'857975',블루:'395b90',네이비:'252940',레드:'a82925',오렌지:'ce581f',그린:'436046',옐로우:'cea037',브라운:'764835',크림:'efe1cc'}
function family(hex:string){
 const rgb=(s:string)=>[0,2,4].map(i=>parseInt(s.slice(i,i+2),16))
 const channels=rgb(hex)
 const difference=(s:string)=>rgb(swatches[s]).reduce((v,t,i)=>v+(t-channels[i])**2,0)
 return Object.keys(swatches).sort((a,b)=>difference(a)-difference(b))[0]
}
function matches(label:string,id:string){
 const item=pieces[id]
 const styles=item?.styles??(streetPieces.has(id)?['S']:[])
 if(style.value&&!styles.includes(style.value))return false
 const dye=item?.dye??streetColors[id]
 if(shade.value&&(!dye||family(dye)!==shade.value))return false
 if(myOnly.value&&!owned(id))return false
 return [label,id,...styles.map(s=>collections[s])].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())
}
const collection=computed(()=>{
 const list=looks.filter(l=>matches([l.name,l.ref,pieces[l.bottom]?.name,pieces[l.foot]?.name].join(' '),l.top))
 if(sort.value==='new')list.reverse()
 if(sort.value==='pick')list.sort((a,b)=>Number(b.id===recommended[o.value.kind])-Number(a.id===recommended[o.value.kind]))
 return list
})
function clearFilters(){
 query.value='';style.value='';shade.value='';sort.value='';myOnly.value=false
}
watch([tab,slot],clearFilters)
watch([tab,slot,query,style,shade,sort,myOnly,only],()=>rack.value?.scrollTo(0,0),{flush:'post'})
const joined=computed(()=>pieces[o.value.top]?.joined)
const palettes=computed(()=>{
 const s=slot.value==='suit'?'top':slot.value
 return Object.entries(catalog.value?.slots[tone[s]]??{}).filter(([v])=>v!=='original'||pieces[o.value[s]])
})
function applyLook(l:typeof looks[number]){
 const copy={...o.value}
 for(const k of ['top','bottom','foot'] as const)if(l[k])selectPart(copy,k,l[k])
 set(copy)
}
function wearing(l:typeof looks[number]){
 return l.top===o.value.top&&(!l.bottom||l.bottom===o.value.bottom)&&l.foot===o.value.foot
}
const visibleItems=computed(()=>{
 const list=items.value.filter(i=>(!only.value||allowed(i.k,i.v))&&(!filtering.value||matches(i.label,i.v)))
 if(filtering.value&&sort.value==='new')return list.reverse()
 if(filtering.value&&sort.value==='pick'){
   const fav=looks.find(l=>l.id===recommended[o.value.kind])!
   return list.sort((a,b)=>Number(Object.values(fav).includes(b.v))-Number(Object.values(fav).includes(a.v)))
 }
 if(tab.value==='꾸미기'||tab.value==='보관함'){
   const initial=signature(o.value.kind)[slot.value]
   const rank=(v:string)=>streetPieces.has(v)?(v===initial?2:1):0
   list.sort((a,b)=>rank(b.v)-rank(a.v))
 }
 return list
})
const labels:Outfit={'croc-set':'카이 룩','leopard-set':'레오 룩',AIRWAYS:'에어웨이즈',STUDY:'스터디',SEASONAL:'시즌'}
const suits=computed(()=>({
  ...Object.fromEntries(['croc','leopard'].map(kind=>{
    const {top,bottom,foot,color,pants,shoes}=signature(kind)
    return [kind+'-set',{top,bottom,foot,color,pants,shoes}]
  })),...catalog.value?.sets
}))
function applySet(key:string,style:Outfit){
  set({...(key.endsWith('-set')?o.value:signature(o.value.kind)),...style})
}
const photos=ref<Record<string,{kind:string,id:string,dye:string,url:string}>>({})
const photoSlots=computed(()=>{
 const clothing=slot.value==='suit'?'top':slot.value
 const keys=tab.value==='꾸미기'?[clothing]:['보관함','상점'].includes(tab.value)?['top','bottom','foot']:[]
 return keys.filter(k=>tone[k]&&!(k==='bottom'&&joined.value))
})
function photo(k:string,url:string){
  if(k==='top'&&essentials[o.value.top]){
    if(o.value.color==='original')delete dyedCards.value[o.value.top]
    else dyedCards.value[o.value.top]=url
  }
  photos.value[k]={kind:o.value.kind,id:o.value[k],dye:o.value[tone[k]],url}
}
function thumbnail(k:string,id:string){
 const image=photos.value[k]
 if(image&&image.kind===o.value.kind&&image.id===id&&id===o.value[k]&&image.dye===o.value[tone[k]]&&!(k==='bottom'&&joined.value))return image.url
 if(k==='top'&&o.value.top!==id&&topDyes[id]&&dyedCards.value[id])return dyedCards.value[id]
 return pieces[id]?preview(id):'/models/atelier/thumb-'+id+'.webp'
}
const readyToSave=computed(()=>ready.value===o.value.kind&&!busy.value&&!!state.value&&!locked.value)
</script>
<template>
 <main class="fitting hero-page">
  <AtlasCover view="collection" />
  <template v-if="catalog">
  <div class="headline">
    <div><RouterLink to="/mypage"><ChevronLeft :size="14"/>마이페이지</RouterLink></div>
    <RouterLink v-if="store.journey" to="/flight">비행으로 돌아가기 →</RouterLink>
    <RouterLink v-else-if="store.membership" :to="'/rooms/'+store.spaces.find(s=>s.roomId===store.membership?.roomId)?.slug">공간으로 돌아가기 →</RouterLink>
    <span class="points"><Coins :size="16"/> {{state?.points??0}} P</span>
  </div>
  <div class="bench">
    <section class="family sheet">
     <h2>캐릭터 <small>{{roster.length}}</small></h2>
     <div class="segments"><button v-for="t in ['전체','동물','사람']" :key="t" :aria-pressed="group===t" @click="group=t">{{t}}</button></div>
     <div class="crew">
       <button v-for="id in roster" :key="id" class="item" :disabled="busy" :aria-pressed="o.kind===id" @click="choose('kind',id)">
        <img :src="'/models/atelier/'+id+'.webp'" alt=""/><b>{{catalog.slots.kind[id]}}</b>
        <small>{{kinds[id]}}</small><Check v-if="o.kind===id" :size="17"/>
       </button>
     </div>
     <h3>추천 코디 <button class="lookbook" @click="tab='프리셋'">전체 {{looks.length}}벌 →</button></h3>
     <div class="sets">
      <button v-for="(style,id) in suits" :key="id" :disabled="busy" @click="applySet(id,style)">
       <img :src="'/models/atelier/thumb-'+id+'.webp'" alt=""/>{{labels[id]}}
      </button>
     </div>
    </section>
    <section class="studio">
     <AvatarPreview :outfit="o" :photo-slots="photoSlots" @photo="photo" :motion="motion" @ready="id=>ready=id"/>
     <div class="tag"><small>0km　/　{{String(order.indexOf(o.kind)+1).padStart(2,'0')}}</small>
      <h2>{{catalog.slots.kind[o.kind]}}</h2><span>{{kinds[o.kind]}}</span>
     </div>
     <select aria-label="동작 미리보기" v-model="motion"><option v-for="(name,id) in {...motionNames,Read:'읽기',Write:'필기',Type:'타자'}" :key="id" :value="id">{{name}}</option></select>
    </section>
    <section class="shelf sheet">
     <div class="segments"><button v-for="t in ['꾸미기','보관함','상점','프리셋']" :key="t" :aria-pressed="tab===t" @click="tab=t">{{t}}</button></div>
     <template v-if="tab==='프리셋'">
      <details class="saved">
      <summary>내 코디 세 벌 · 저장 및 불러오기</summary>
      <label>저장 위치 <select v-model="preset"><option v-for="n in 3" :key="n" :value="String(n)">{{n}}</option></select></label>
      <button class="pill" :disabled="!readyToSave" @click="save(undefined,true)">현재 코디와 프리셋 저장</button>
      <button v-for="(look,id) in state?.presets" :key="id" class="pill" @click="set(look)">{{id}} · {{catalog.slots.kind[look.kind]}} 불러오기</button>
      <p>프리셋 저장 시 지금 입은 코디도 적용됩니다.</p>
      </details>
      <div class="caption"><h2>컬렉션 <small>{{collection.length}}</small></h2><span class="hint">한 번에 입기</span></div>
      <div v-if="filtering" class="filters">
       <input type="search" v-model="query" placeholder="이름 · 번호" aria-label="컬렉션 검색"/>
       <select v-model="style" aria-label="패션 스타일"><option value="">모든 스타일</option><option v-for="(label,id) in collections" :value="id" :key="id">{{label}}</option></select>
       <select v-model="shade" aria-label="원단 색상"><option value="">색상</option><option v-for="(_,id) in swatches" :key="id" :value="id">{{id}}</option></select>
       <select v-model="sort" aria-label="정렬"><option value="">기본순</option><option value="pick">추천순</option><option value="new">최신순</option></select>
      </div>
      <div class="rack looks" ref="rack">
       <button v-for="l in collection" :key="l.id" :data-look="l.id" class="product" :aria-pressed="wearing(l)" :disabled="busy" @click="applyLook(l)">
        <img :src="preview(l.id)" alt="" loading="lazy"/>
        <small>{{l.id.slice(0,2)}} · {{l.pos}} {{l.id===recommended[o.kind]?'추천':''}}</small>
        <b>{{l.name}}</b><Check v-if="wearing(l)" class="tick" :size="16"/>
       </button>
       <button v-if="!collection.length" class="clear" @click="clearFilters">결과 없음 · 필터 초기화</button>
      </div>
     </template>
     <template v-else>
      <div class="tabs" v-if="tab==='꾸미기'"><button v-for="k in slots" :key="k" :aria-pressed="k===slot" @click="slot=k">{{k==='suit'?'올인원':names[k]}}</button></div>
      <div class="caption"><h2>{{tab==='꾸미기'?(slot==='suit'?'올인원':names[slot]):tab==='상점'?'여행과 공부 보상':'내 아이템'}}</h2><label v-if="filtering&&tab!=='보관함'"><input type="checkbox" v-model="myOnly"> 보유만</label><label><input type="checkbox" v-model="only"> 착용 가능만</label></div>
      <div v-if="filtering" class="filters">
       <input type="search" v-model="query" placeholder="이름 · 번호" aria-label="컬렉션 검색"/>
       <select v-model="style" aria-label="패션 스타일"><option value="">모든 스타일</option><option v-for="(label,id) in collections" :value="id" :key="id">{{label}}</option></select>
       <select v-model="shade" aria-label="원단 색상"><option value="">색상</option><option v-for="(_,id) in swatches" :key="id" :value="id">{{id}}</option></select>
       <select v-model="sort" aria-label="정렬"><option value="">기본순</option><option value="pick">추천순</option><option value="new">최신순</option></select>
      </div>
      <div v-if="tab==='꾸미기'&&tone[slot]" class="swatches">
       <button v-for="[hex,name] in palettes" :key="hex" :aria-label="name" :title="name" :aria-pressed="o[tone[slot]]===hex" :style="{background:hex==='original'?'conic-gradient(#ffb08a,#6688a3,#c3b99a,#ffb08a)':'#'+hex}" @click="choose(tone[slot],hex)"></button>
      </div>
      <p v-if="tab==='상점'">공부 10분당 1P · 여행 완료 시 20P</p>
      <p v-if="joined&&tab==='꾸미기'&&['bottom','suit'].includes(slot)" class="hint">올인원 착용 중 · 하의를 고르면 기본 상의로 바뀝니다.</p>
      <div class="rack" :class="{merch:tab!=='꾸미기'||equipment.includes(slot)||slot==='suit',shop:tab==='상점'}" ref="rack">
       <div v-for="i in visibleItems" :key="i.k+i.v">
        <button class="product" :data-piece="i.v" :disabled="busy||!allowed(i.k,i.v)" :aria-pressed="o[i.k]===i.v&&!(joined&&i.k==='bottom')" @click="choose(i.k,i.v)">
         <X v-if="i.v==='none'" :size="21" class="remove"/>
         <img v-else-if="equipment.includes(i.k)" :src="thumbnail(i.k,i.v)" alt="" loading="lazy"/>
         <i v-else-if="/^[a-f0-9]{6}$/.test(i.v)" :style="{background:'#'+i.v}"></i>
         <b>{{i.label}}</b>
         <small v-if="!allowed(i.k,i.v)">{{explain(i.k)}}</small>
         <small v-else-if="!owned(i.v)"><LockKeyhole :size="11"/> {{catalog.rules[i.v].label}}</small>
         <small v-else-if="equipment.includes(i.k)&&i.v!=='none'" class="stock">{{catalog.rules[i.v]?'보유':'기본 제공'}}</small>
         <Check class="tick" v-if="o[i.k]===i.v&&!(joined&&i.k==='bottom')" :size="16"/>
        </button>
        <button class="purchase" v-if="!owned(i.v)&&catalog.rules[i.v]?.price" :disabled="busy||!state||state.points<catalog.rules[i.v].price!" @click="save(i.v)">포인트로 받기</button>
       </div>
       <p v-if="!visibleItems.length">이 체형에 맞는 아이템이 없습니다.</p>
      </div>
     </template>
    </section>
  </div>
  <section class="toolbar sheet">
   <div class="summary"><strong>{{dirty?'미리보기 · 저장 전':state?'저장된 모습':'미리보기'}}</strong>
   <div class="equipped"><button v-for="k in worn" :key="k" @click="equipment.indexOf(k)>2?choose(k,'none'):(tab='꾸미기',slot=k==='top'&&joined?'suit':k)">{{catalog.slots[k]?.[o[k]]}} <X v-if="equipment.indexOf(k)>2" :size="11"/></button></div></div>
   <div class="actions">
    <button class="pill" aria-label="랜덤 코디" title="랜덤 코디" @click="random"><Shuffle :size="16"/></button>
    <button class="pill" aria-label="한 단계 취소" title="한 단계 취소" :disabled="!history.length" @click="undo"><Undo2 :size="16"/></button>
    <button class="pill" @click="set(signature(o.kind))"><RotateCcw :size="15"/>기본 복장</button>
    <button class="pill" :disabled="!dirty||busy" @click="remember();cancelEdit()">취소</button>
    <button class="pill apply" v-if="store.me" :disabled="!readyToSave" @click="save()"><Sparkles :size="16"/>저장하기</button>
    <RouterLink v-else class="pill apply" to="/auth?next=/avatar-studio">로그인 후 저장</RouterLink>
   </div>
   <p v-if="note||locked" role="status">{{note||'잠긴 아이템은 미리보기에서만 입을 수 있어요.'}}</p>
  </section>
  </template>
  <p v-else role="status">{{note||'옷장을 준비하고 있어요.'}}</p>
 </main>
</template>
<style scoped src="./fitting.css"></style>
