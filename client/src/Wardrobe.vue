<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { Check, LockKeyhole, Shuffle, RotateCcw, ChevronLeft, Sparkles } from 'lucide-vue-next';
import { api, errorText } from './api';
import { useStudio } from './store';
import {
  animal, currentLook,
  kinds,
  names,
  selectPart,
  type Catalog,
  type Outfit,
  type Wardrobe,
} from './wardrobe';
import AvatarPreview from './AvatarPreview.vue';
const store = useStudio(),
  catalog = ref<Catalog>(),
  state = ref<Wardrobe>(),
  o = ref<Outfit>({}),
  slot = ref('kind'),
  tab = ref('꾸미기'),
  note = ref(''),
  busy = ref(false),
  motion = ref('Idle'),
  preset = ref('1');
const dirty=computed(()=>Object.keys(o.value).some(k=>o.value[k] !== (state.value?.outfit ?? catalog.value?.defaults)?.[k]))
function cancelEdit(){
  o.value={...(state.value?.outfit ?? catalog.value?.defaults)}
  motion.value='Idle'
  note.value='마지막으로 적용한 모습으로 돌아왔어요.'
}
let generation=0
const endpoint = '/me/wardrobe';
const owned = (id: string) => !catalog.value?.rules[id] || state.value?.owned.includes(id) === true;
const allowed = (k: string, v: string) =>
  !(
    animal(o.value.kind) &&
    ((k === 'hair' && v !== 'crop') || (['hat', 'audio'].includes(k) && v !== 'none'))
  );
const locked = computed(() => Object.values(o.value).some((v) => !owned(v)));
const items = computed(() =>
  Object.entries(catalog.value?.slots || {})
    .flatMap(([k, values]) => Object.entries(values).map(([v, label]) => ({ k, v, label })))
    .filter((i) =>
      tab.value === '꾸미기'
        ? i.k === slot.value
        : tab.value === '상점'
          ? !!catalog.value?.rules[i.v]
          : owned(i.v) &&
            i.v !== 'none' &&
            ['top', 'hat', 'bag', 'neck', 'eyes', 'audio', 'pin'].includes(i.k),
    ),
);
function choose(k: string, v: string) {
  selectPart(o.value, k, v);
  note.value = owned(v) ? '' : '미리 입어 보는 중입니다. 보유한 아이템만 저장할 수 있어요.';
  if (k === 'study') motion.value = v;
}
function random() {
  if (!catalog.value) return;
  for (const [k, choices] of Object.entries(catalog.value.slots)) {
    const values = Object.keys(choices).filter((v) => allowed(k, v) && owned(v));
    selectPart(o.value, k, values[Math.floor(Math.random() * values.length)]);
  }
  note.value = '새 코디를 입어 봤어요.';
}
function normalize(w:Wardrobe):Wardrobe{
  return {...w,outfit:currentLook(w.outfit),presets:Object.fromEntries(Object.entries(w.presets).map(([k,v])=>[k,currentLook(v)]))};
}
async function load() {
  const seq=++generation; state.value = undefined;
  if (!store.me) return;
  try {
    const loaded=await api<Wardrobe>(endpoint);
    if(seq!==generation)return;
    state.value=normalize(loaded);
    o.value = { ...state.value.outfit };
  } catch (e) {
    note.value = errorText(e);
  }
}
watch(() => store.me?.id, load);
onMounted(async () => {
  try {
    catalog.value = await (await fetch('/models/wardrobe.json')).json();
    o.value = { ...catalog.value!.defaults };
    await load();
  } catch {
    note.value = '아이템 목록을 열 수 없습니다.';
  }
});
async function save(buy?: string, asPreset = false) {
  if (busy.value) return;
  busy.value = true;
  try {
    state.value = await api<Wardrobe>(
      endpoint,
      'PUT',
      buy ? { buy } : { outfit: o.value, ...(asPreset ? { preset: preset.value } : {}) },
    );
    state.value=normalize(state.value);
    if(!buy){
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
  Turn: '회전 발동작',
  SitDown: '앉기',
  Study: '공부',
  StandUp: '일어서기',
};
</script>
<template>
  <section class="atelier wrap">
    <RouterLink to="/mypage" class="back"><ChevronLeft :size="16" />마이페이지</RouterLink>
    <RouterLink v-if="store.journey" to="/flight" class="return">진행 중인 비행으로 돌아가기 →</RouterLink>
    <RouterLink v-else-if="store.membership" :to="'/rooms/'+store.spaces.find(s=>s.roomId===store.membership?.roomId)?.slug" class="return">공간으로 돌아가기 →</RouterLink>
    <header>
      <div>
        <small>MY STUDY ATLAS</small>
        <h1>아바타 스튜디오</h1>
      </div>
      <strong>{{ state?.points ?? 0 }} P</strong>
    </header>
    <div v-if="catalog" class="workbench">
      <section class="stage">
        <AvatarPreview :outfit="o" :motion="motion" />
        <div class="identity">
          <small>{{dirty?'미리보기 · 저장 전':state?'현재 적용 중':'미리보기'}}</small>
          <h2>{{ catalog.slots.kind[o.kind] }}</h2>
          <span>{{ kinds[o.kind] }} · 드래그로 회전</span>
        </div>
        <select v-model="motion" aria-label="동작 미리보기">
          <option v-for="(v, k) in { ...motionNames, ...catalog.slots.study }" :key="k" :value="k">
            {{ v }}
          </option>
        </select>
      </section>
      <section class="closet" :inert="busy || (!!store.me && !state && !note)">
        <div class="tabs">
          <button
            v-for="t in ['꾸미기', '보관함', '상점', '프리셋']"
            :key="t"
            :aria-pressed="tab === t"
            @click="tab = t"
          >
            {{ t }}
          </button>
        </div>
        <div v-if="tab === '꾸미기'" class="slots">
          <button v-for="(v, k) in names" :key="k" :aria-pressed="slot === k" @click="slot = k">
            {{ v }}
          </button>
        </div>
        <template v-if="tab === '프리셋'"
          ><h2>내 코디 세 벌</h2>
          <label
            >저장 위치
            <select v-model="preset">
              <option v-for="n in ['1', '2', '3']" :key="n">{{ n }}</option>
            </select></label
          ><button :disabled="!state || busy || locked" @click="save(undefined, true)">
            현재 코디와 프리셋 저장</button
          ><button
            v-for="(look, n) in state?.presets"
            :key="n"
            @click="
              o = { ...look };
              note = '불러온 코디를 확인하고 저장하세요.';
            "
          >
            {{ n }} · {{ catalog.slots.kind[look.kind] }} 불러오기
          </button></template
        >
        <template v-else
          ><h2>
            {{
              tab === '꾸미기' ? names[slot] : tab === '상점' ? '여행과 공부 보상' : '보유한 아이템'
            }}
          </h2>
          <p v-if="tab === '상점'">
            공부 10분마다 1P, 완료한 여행마다 20P를 받습니다. 포인트는 무료이며 현금 결제는
            없습니다.
          </p>
          <p v-if="tab==='꾸미기' && slot==='kind'" class="crew-help">캐릭터를 고르면 기본 복장으로 미리 입어 봅니다. 저장하면 여행과 공부 공간에 적용돼요.</p>
          <div class="items" :class="{crew:tab==='꾸미기' && slot==='kind'}">
            <div v-for="i in items" :key="i.k + i.v">
              <button
                class="item"
                :disabled="busy || (!!store.me && !state) || !allowed(i.k, i.v)"
                :aria-pressed="o[i.k] === i.v"
                @click="choose(i.k, i.v)"
              >
                <img
                  v-if="i.k === 'kind'"
                  :src="'/models/portraits/crew-' + i.v + '.webp'"
                  alt=""
                  @error="($event.target as HTMLImageElement).style.display = 'none'"
                />
                <i v-if="/^[a-f0-9]{6}$/.test(i.v)" :style="{ background: '#' + i.v }"></i>
                <span
                  >{{ i.label }} <small v-if="i.k === 'kind'">{{ kinds[i.v] }}</small></span
                >
                <small>{{
                  !allowed(i.k, i.v)
                    ? '이 캐릭터는 착용 불가'
                    : !owned(i.v)
                      ? catalog.rules[i.v].label
                      : o[i.k] === i.v
                        ? '장착 중'
                        : '보유'
                }}</small>
                <Check v-if="o[i.k] === i.v" :size="16" /><LockKeyhole
                  v-else-if="!owned(i.v)"
                  :size="15"
                />
              </button>
              <button
                v-if="!owned(i.v) && catalog.rules[i.v]?.price"
                :disabled="busy || !state || state.points < catalog.rules[i.v].price!"
                @click="save(i.v)"
              >
                포인트로 받기
              </button>
            </div>
          </div></template
        >
        <div class="tools">
          <button :disabled="!dirty || busy" @click="cancelEdit">취소</button>
          <button
            @click="
              o = { ...catalog.defaults };
              note = '기본 코디를 입었습니다.';
            "
          >
            <RotateCcw :size="16" />초기화</button
          ><button @click="random"><Shuffle :size="16" />랜덤 코디</button
          ><button
            v-if="store.me"
            class="primary"
            :disabled="busy || !state || locked"
            @click="save()"
          >
            <Sparkles :size="16" />저장하기</button
          ><RouterLink v-else class="primary" to="/auth?next=/avatar-studio">로그인 후 저장</RouterLink>
        </div>
        <p role="status">{{ note }}</p>
      </section>
    </div>
  </section>
</template>
<style scoped>
.atelier {
  max-width: 1220px;
  padding-block: 28px 74px;
  color: var(--graphite);
}
.return {float:right;color:var(--graphite);font-size:14px;font-weight:650}
.workbench > * {min-width:0}
@media(max-width:520px){.return{float:none;display:block;margin-top:10px}.atelier .stage select{max-width:112px}}
.atelier header,
.tools,
.tabs,
.slots {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.atelier header {
  justify-content: space-between;
  margin: 18px 0 25px;
}
.atelier h1 {
  font-size: clamp(29px, 4vw, 48px);
  letter-spacing: -0.055em;
  margin: 6px 0;
}
.atelier small {
  font-size: 12px;
  color: var(--muted);
}
.atelier header small,
.identity small {
  font: 700 11px Georgia;
  letter-spacing: 0.16em;
  color: var(--copper);
}
.atelier strong {
  border: 1px solid #d6cbb6;
  border-radius: 22px;
  padding: 9px 19px;
  color: var(--copper);
}
.workbench {
  display: grid;
  grid-template-columns: 1fr 1.08fr;
  gap: 22px;
  align-items: start;
}
.stage,
.closet {
  border: 1px solid #2323291f;
  border-radius: 24px;
  box-shadow: 0 13px 45px #2323290b;
}
.stage {
  position: sticky;
  top: 94px;
  height: clamp(440px, 69vh, 680px);
  overflow: hidden;
}
.identity {
  position: absolute;
  top: 24px;
  left: 24px;
  pointer-events: none;
  font-size: 12px;
}
.identity h2 {
  margin: 5px 0;
  font-size: 28px;
}
.stage select {
  position: absolute;
  top: 20px;
  right: 16px;
  width: auto;
}
.closet {
  padding: clamp(14px, 2vw, 26px);
  background: #ffffffbf;
  backdrop-filter: blur(16px);
  min-width: 0;
}
.closet h2 {
  font-size: 21px;
  margin: 24px 0 14px;
}
.atelier button,
.atelier select,
.primary {
  border: 1px solid #ced5cc;
  border-radius: 20px;
  padding: 10px 14px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 41px;
}
.atelier button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.tabs {
  border-bottom: 1px solid #d9dfd6;
  padding-bottom: 16px;
  margin-bottom: 17px;
}
.tabs button {
  flex: 1;
  white-space: nowrap;
  border: 0;
  font-weight: 700;
  padding-inline: 4px;
}
.atelier [aria-pressed='true'],
.atelier .primary {
  background: var(--action);
  color: var(--graphite);
}
.slots button {
  font-size: 13px;
  padding: 6px 11px;
  min-height: 34px;
}
.items {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.items .item {
  position: relative;
  width: 100%;
  min-height: 80px;
  border-radius: 15px;
  align-items: start;
  flex-direction: column;
  text-align: left;
  padding: 15px;
}
.items .item[aria-pressed='true'] {
  background: #ffb08a33;
  border-color: var(--copper);
  color: var(--graphite);
}
.item svg {
  position: absolute;
  right: 10px;
  top: 11px;
}
.item i {
  height: 24px;
  width: 24px;
  border-radius: 50%;
  box-shadow: 0 0 0 1px #0002;
}
.item img {
  width: 100%;
  height: 96px;
  object-fit: contain;
}
.tools {
  margin-top: 24px;
  border-top: 1px solid #dae0d8;
  padding-top: 18px;
}
.tools .primary {
  margin-left: auto;
}
.atelier p {
  font-size: 14px;
  line-height: 1.55;
}
.atelier p:empty {
  margin: 0;
}
@media (max-width: 800px) {
  .workbench {
    grid-template-columns: 1fr;
  }
  .stage {
    position: relative;
    top: auto;
    height: clamp(300px, 46vh, 460px);
  }
  .identity {
    left: 14px;
    top: 14px;
  }
  .identity span {
    display: none;
  }
  .stage select {
    top: 10px;
    right: 10px;
  }
  .tools .primary {
    width: 100%;
  }
  .atelier header {
    margin: 8px 0 16px;
  }
  .atelier strong {
    padding: 6px 10px;
  }
  .atelier {
    padding-top: 14px;
  }
}
.crew-help{font-size:13px;line-height:1.6}
.items.crew .item{display:grid;grid-template-columns:1fr auto;align-items:center;gap:8px;padding:10px 12px 14px;border:1px solid #93847752;border-radius:20px;background:#f3f0ea;color:#232329;overflow:hidden}
.items.crew .item[aria-pressed=true]{border-color:#ffb08a;box-shadow:inset 0 0 0 1px #ffb08a;background:#fff4eb}
.crew .item img{position:static;grid-column:1/-1;width:100%;height:clamp(105px,16vh,172px);object-fit:contain;border-radius:13px;margin:0}
.crew .item span{font-weight:700;font-size:17px}
.crew .item small{display:block;font-size:12px;color:#564f49}
.crew .item svg{position:absolute;top:12px;right:12px;color:#232329;background:#ffb08a;border-radius:50%;padding:3px}
@media(max-width:520px){.items.crew .item{grid-template-columns:1fr;gap:4px}.crew .item img{height:116px}}
</style>
