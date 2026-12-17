<script setup lang="ts">
import {useRoute} from 'vue-router'
import FlightModes from '../FlightModes.vue'
import {Plane} from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { filterRoutes, flightTime, recommendRoutes, type FlightRoute, type RouteFilters } from './destinations'
const props = defineProps<{routes: FlightRoute[]; loading: boolean}>()
const emit = defineEmits<{choose: [route: FlightRoute, goal: number, pause: number]; prime: []; preview: []}>()
const goal = ref(90), pause = ref(10), includeBreak = ref(false), query = ref(String(useRoute().query.airport||''))
const filters = ref<RouteFilters>({ region:'', country:'', duration:'' })
const countries = computed(() => [...new Map(filterRoutes(props.routes, {region:filters.value.region})
  .filter(r=>r.countryCode && r.countryName).map(r=>[r.countryCode!,r.countryName!])).entries()]
  .sort((a,b)=>a[1].localeCompare(b[1],'ko')))
const goalInput = ref<HTMLInputElement>()
function primeOnHover(event: PointerEvent) {
  if (event.pointerType === 'mouse') emit('prime')
}
function preset(minutes:number) {
  goal.value = minutes
  if (minutes===240) goalInput.value?.select()
}
function clearFilters() {
  filters.value = { region:'', country:'', duration:'' }
  query.value=''
}
const valid = computed(() => Number.isInteger(goal.value) && goal.value >= 1 && goal.value <= 1440 && (!includeBreak.value || (Number.isInteger(pause.value) && pause.value >= 0 && pause.value <= 1440)))
const desired = computed(() => goal.value + (includeBreak.value ? pause.value : 0))
const ordered = computed(() => {
  if (!valid.value) return []
  return recommendRoutes(filterRoutes(props.routes, filters.value), desired.value, query.value)
})
const matches = computed(() => ordered.value.filter(x => x.fits))
const alternatives = computed(() => ordered.value.filter(x => !x.fits))
function choose(r:FlightRoute) { if(valid.value) emit('choose',r,goal.value,includeBreak.value ? pause.value : 0) }
</script>
<template>
  <section class="destination-picker" aria-labelledby="departure-board">
    <FlightModes/>
    <slot name="notice" />
    <div class="flight-intent"><button class="flight-preview" @pointerenter="primeOnHover" @focus="emit('prime')" @click="emit('preview')"><Plane :size="16"/>항공기 미리보기</button><h2>얼마나 집중할까요?</h2><span v-if="valid">목표 {{ flightTime(desired) }} · 가까운 비행시간순</span></div>
    <div class="presets" role="group" aria-label="공부 목표 시간">
      <button v-for="m in [30,60,90,120,180,240]" :key="m" type="button" :aria-pressed="m===240 ? goal>=240 : goal===m" @click="preset(m)">{{ flightTime(m) }}{{ m===240?' 이상':'' }}</button>
      <button type="button" @click="goalInput?.focus()">직접 입력</button>
    </div>
    <form @submit.prevent class="destination-plan">
      <label>공부 시간 (분)<input ref="goalInput" v-model.number="goal" type="number" min="1" max="1440" required></label>
      <label class="break-toggle"><input v-model="includeBreak" type="checkbox">휴식 포함</label>
      <label v-if="includeBreak">휴식 (분)<input v-model.number="pause" type="number" min="0" max="1440"></label>
      <label>도시·국가·공항 검색<input v-model="query" type="search" placeholder="도시 또는 공항 코드"></label>
      <div class="filters">
        <label>구간<select aria-label="구간" v-model="filters.region" @change="filters.country=''"><option value="">모든 구간</option><option value="domestic">국내 · 김포 출발</option><option value="international">해외 · 인천 출발</option></select></label>
        <label>도착 국가·지역<select v-model="filters.country"><option value="">전체</option><option v-for="[code,name] in countries" :key="code" :value="code">{{name}}</option></select></label>
        <label>비행 소요시간<select v-model="filters.duration"><option value="">전체 시간</option><option value="short">2시간 미만</option><option value="medium">2시간 이상 4시간 미만</option><option value="long">4시간 이상 8시간 미만</option><option value="overnight">8시간 이상</option></select></label>
        <button type="button" @click="clearFilters">필터 초기화</button>
      </div>
    </form>
    <p v-if="includeBreak && valid" aria-live="polite">공부 {{ flightTime(goal) }} + 휴식 {{ flightTime(pause) }} = 비교 시간 {{ flightTime(desired) }}</p>
    <p aria-live="polite" v-if="loading">운항 시간표를 불러오고 있습니다.</p>
    <p v-else-if="!valid" role="alert">공부 시간은 1~1440분, 휴식은 0~1440분으로 입력하세요.</p>
    <p v-else-if="!props.routes.length">현재 운항 자료를 확인할 수 없습니다.</p>
    <template v-else>
      <p v-if="!ordered.length">검색에 맞는 도착지가 없습니다.</p>
      <p v-else-if="!matches.length" aria-live="polite">희망 시간 {{ flightTime(desired) }}에 맞는 직항이 없습니다. 가장 가까운 노선은 {{ ordered[0].r.name }}행 {{ flightTime(ordered[0].r.durationMinutes) }}입니다. 비행 중 일부만 공부하거나 <a href="#/explore">공간에 바로 입장</a>할 수 있습니다.</p>
      <template v-for="group in [{name:'희망 시간에 맞는 노선',items:matches},{name:'다른 직항 노선',items:alternatives}]" :key="group.name">
        <h2 v-if="group.items.length">{{ group.name }}</h2>
        <ul v-if="group.items.length" class="destination-board">
          <li v-for="{r,difference} in group.items" :key="r.id">
            <button type="button" @pointerenter="primeOnHover" @focus="emit('prime')" @click="choose(r)" :aria-label="`${r.origin} → ${r.arrivalAirport} ${r.name} 선택 · 예정 ${r.durationMinutes}분 · 목표와 ${difference}분 차이`">
              <span><small class="airport-code">{{ r.origin }} → {{ r.arrivalAirport }}</small><strong>{{ r.name }}</strong><small>{{ r.countryName }} · 대표편 {{ r.flightNumber }}</small></span>
              <span><small>{{ r.durationMethod==='MEAN'?'평균 예정 소요시간':'대표편 예정 소요시간' }}</small><strong>{{ flightTime(r.durationMinutes) }}</strong><small>희망 {{ flightTime(desired) }} · {{ difference===0?'일치':(difference>0?'+':'−')+Math.abs(difference)+'분' }}</small></span><span aria-hidden="true">↗</span>
            </button><small v-if="r.arrivalAirportInfo" class="terminal-name">{{ r.origin==='GMP'?'서울 김포':'인천' }} → {{ r.arrivalAirportInfo.name }}</small>
            <a :href="r.sourceUrl" target="_blank" rel="noopener noreferrer">{{ r.sourcePublisher || '운항 시간표' }} · {{ r.sampleCount || 1 }}편 · 확인 {{ r.verifiedOn }}</a>
            <small class="terminal-name" v-if="r.durationMethod==='MEAN'">대한항공 동계 매일 직항 중 확인한 {{r.sampleCount}}편 기준</small>
            <small class="terminal-name" v-if="r.operatingDays && r.operatingDays!=='DAILY'">대표편 운항 {{ [...r.operatingDays].map(d=>'월화수목금토일'[Number(d)-1]).join('·') }}요일 · 가상 비행은 매일 가능</small>
          </li>
        </ul>
      </template>
    </template>

  </section>
</template>
<style scoped>
.flight-preview{order:2;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:42px;border-radius:24px;background:var(--paper-glass);border:var(--paper-edge);padding:8px 15px;color:var(--ink);font:inherit;font-size:13px;font-weight:650;cursor:pointer}
.flight-preview:hover{border-color:var(--copper)}
.flight-intent span{margin-inline-start:auto}
@media(max-width:660px){.flight-intent span{order:3;margin:0;width:100%}.flight-preview{margin-inline-start:auto;font-size:12px;padding-inline:10px}}

.destination-picker{margin:auto;width:min(100%,68rem);padding:clamp(1rem,3vw,2.7rem);color:var(--graphite)}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.5rem;margin-bottom:1.55rem}
header small{width:100%;color:var(--copper);letter-spacing:.15em;font-weight:650}
h1{font-size:clamp(2.2rem,4vw,3.6rem);margin:0}
.destination-plan,.presets,.filters{display:flex;align-items:end;gap:.7rem;flex-wrap:wrap}
.destination-plan{gap:1rem;padding:clamp(14px,2vw,24px);margin:1.25rem 0 2.4rem}
.destination-plan label{display:grid;gap:.4rem;font-size:.87rem;font-weight:600}
.destination-plan input:not([type=checkbox]),.filters select{min-height:44px;padding:.5rem .75rem;max-width:100%}
.destination-plan .break-toggle{display:flex;align-items:center;min-height:44px}
.filters{width:100%;padding-top:1rem;border-top:1px solid #23232927}
.presets button,.filters button{min-height:44px;border:var(--paper-edge);border-radius:24px;background:#ffffff96;color:inherit;padding:.5rem 1rem;cursor:pointer}
.presets button[aria-pressed=true]{color:var(--graphite);background:var(--action);box-shadow:inset 0 1px #ffffff54}
.destination-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(25rem,100%),1fr));gap:16px;list-style:none;padding:0;margin-bottom:2rem}
.destination-board li{background:var(--paper-glass);border:var(--paper-edge);border-radius:20px;padding:14px;box-shadow:var(--paper-depth)}
.destination-board button{display:grid;grid-template-columns:minmax(0,1fr) auto 1em;align-items:center;gap:.7rem;width:100%;min-height:65px;text-align:left;line-height:1.55;color:inherit;background:transparent;border:0;border-radius:12px;padding:.65rem .5rem;cursor:pointer}
.destination-board button:hover,.presets button:not([aria-pressed=true]):hover,.filters button:hover{background:#ffb08a28}
.destination-board strong,.destination-board small{display:block}
.destination-board strong{font-size:1.24rem}
.destination-board small{color:var(--muted);font-size:.79rem}
.destination-picker a:not(.together-link){color:var(--graphite)}
.destination-board a{display:inline-block;padding:.4rem .5rem;font-size:.76rem}
.terminal-name{padding:.6rem .5rem 0;border-top:1px solid #23232921}
.destination-board .airport-code{white-space:nowrap;color:var(--copper);font-weight:700;letter-spacing:.08em}
@media(max-width:520px){.filters label,.destination-plan label{flex:1 1 9rem;min-width:0}.filters select,.destination-plan input:not([type=checkbox]){width:100%;box-sizing:border-box}.destination-board button{grid-template-columns:1fr auto}.destination-board button>span:last-child{display:none}}
@media(forced-colors:active){.presets button[aria-pressed=true]{outline:2px solid Highlight}}
</style>
