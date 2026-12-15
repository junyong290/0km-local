<script setup lang="ts">
import StudyPassport from './StudyPassport.vue'
import PassportNotice from './PassportNotice.vue'
import { useRoute, useRouter } from 'vue-router'
import AtlasCover from './AtlasCover.vue'
import { concepts } from './catalog'
import { ref, watch } from 'vue';
import { BookOpen, Plus } from 'lucide-vue-next';

import { useStudio } from './store';
import type { Focus } from './types';
import { api, errorText } from './api';
const covers = new Set(concepts.map(s=>s.slug))
// Only cities represented by a studio scene receive an illustration.
// Other destinations keep their real airport stamp.
const cityArt:Record<string,[string,string]>={
  GMP:['hangang-sunset','서울 한강'],PUS:['gwangalli-ocean','부산 광안리'],
  CDG:['eiffel-atelier','파리 에펠탑'],ORY:['eiffel-atelier','파리 에펠탑']
}
interface Item {
  id: string;
  title: string;
  done?: boolean;
  completed?: boolean;
}
interface Plan {
  id: string;
  title: string;
  goalMinutes: number;
  focusedSeconds?: number;
  items?: Item[];
}
const route = useRoute(), router = useRouter()
const finished = ref('')
const store = useStudio(),
  trips = ref<Array<{id:string;state:string;focusedMs?:number;startedMs:number;seat?:string;origin?:string;airport?:string}>>([]),
  section = ref('나의 여권'),
  error = ref(''),
  plans = ref<Plan[]>([]),
  records = ref<any[]>([]),
  planTitle = ref(''),
  itemTitle = ref<Record<string, string>>({}),
  range = ref(7),
  goalMinutes = ref(25),
  selectedPlan = ref(''),
  editPlanId = ref(''),
  editPlanTitle = ref(''),
  editPlanGoal = ref(25),
  editingItem = ref(''),
  itemText = ref('');
function day(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
async function load() {
  if (!store.me) return;
  const end = new Date(),
    start = new Date();
  start.setDate(end.getDate() - range.value + 1);
  try {
    error.value = '';
    if (section.value === '계획' || !plans.value.length) {
      plans.value = await api('/me/plans');
      for (const p of plans.value)
        if (!p.items) {
          const d = await api<Plan>('/me/plans/' + p.id);
          p.items = d.items ?? [];
        }
    }
    if (section.value === '집중 기록') {
      const r = await api<any>('/me/focus-records?from=' + day(start) + '&to=' + day(end));
      records.value = Array.isArray(r) ? r : (r.days ?? r.records ?? []);
    }
    if (section.value === '여행 기록') trips.value = await api('/me/travel-records');
    if (section.value === '찜한 공간') await store.restore();
  } catch (e) {
    error.value = errorText(e);
  }
}
watch(() => route.query.passport, id => {
  if (id) section.value = '나의 여권'
})
function selectSection(name:string) {
  section.value = name
  if (route.query.passport) void router.replace({query:{...route.query, passport:undefined}})
}
watch(() => store.me?.id, () => {finished.value = ''})
watch([() => store.me?.id, section, range], load, { immediate: true });
async function action(run: () => Promise<unknown>) {
  try {
    await run();
    await load();
  } catch (e) {
    error.value = errorText(e);
  }
}
async function addPlan() {
  await action(async () => {
    await api('/me/plans', 'POST', { title: planTitle.value, goalMinutes: goalMinutes.value });
    planTitle.value = '';
  });
}
async function addItem(p: Plan) {
  await action(async () => {
    await api('/me/plans/' + p.id + '/items', 'POST', { title: itemTitle.value[p.id] });
    itemTitle.value[p.id] = '';
  });
}
async function session(verb: string) {
  await action(async () => {
    const f = store.focus;
    const next = await api<Focus>(
      f ? '/focus-sessions/' + f.id + '/' + verb : '/focus-sessions',
      'POST',
      f
        ? { expectedVersion: f.version }
        : {
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            targetMinutes:
              plans.value.find((p) => p.id === selectedPlan.value)?.goalMinutes ||
              goalMinutes.value,
            ...(selectedPlan.value ? { planId: selectedPlan.value } : {}),
          },
      crypto.randomUUID(),
    );
    finished.value = next.state === 'ENDED' ? next.id : ''
    store.setFocus(next.state === 'ENDED' ? null : next);
  });
}
function remove(p: Plan) {
  if (window.confirm('계획과 할 일을 삭제할까요?'))
    void action(() => api('/me/plans/' + p.id, 'DELETE'));
}
</script>
<template>
  <section class="wrap subpage column-edition hero-page">
    <AtlasCover view="journal" />
    <div v-if="!store.me" class="surface">
      <h2>내 공부 기록</h2>
      <p>로그인하면 계획, 집중 시간과 찜한 공간을 확인할 수 있습니다.</p>
      <RouterLink class="btn dark" to="/auth?next=/journal">로그인</RouterLink>
    </div>
    <template v-else
      ><div class="surface focus-summary">
        <div>
          <span class="eyebrow">FOCUS SESSION</span>
          <h2>
            {{
              store.focus ? (store.focus.state === 'PAUSED' ? '휴식 중' : '집중 중') : '집중 세션'
            }}
          </h2>
        </div>
        <div class="actions">
          <PassportNotice v-if="finished" :id="finished"/>
          <select
            v-if="!store.focus && plans.length"
            v-model="selectedPlan"
            aria-label="연결할 공부 계획"
          >
            <option value="">계획 없이 집중</option>
            <option v-for="p in plans" :key="p.id" :value="p.id">{{ p.title }}</option></select
          ><button v-if="!store.focus" @click="session('start')">집중 시작</button
          ><template v-else
            ><button @click="session(store.focus.state === 'PAUSED' ? 'resume' : 'pause')">
              {{ store.focus.state === 'PAUSED' ? '집중 재개' : '일시정지' }}</button
            ><button @click="session('end')">집중 종료</button></template
          >
        </div>
      </div>
      <div class="filters journal-nav">
        <button
          v-for="s in ['나의 여권', '계획', '집중 기록', '여행 기록', '찜한 공간']"
          :key="s"
          :class="{ selected: section === s }"
          :aria-pressed="section === s"
          @click="selectSection(s)"
        >
          {{ s }}
        </button>
      </div>
      <StudyPassport v-if="section === '나의 여권'" :key="store.me.id"
        :owner="store.me" :target="String(route.query.passport || '')" :finished="finished"/>
      <div v-else class="surface">
        <template v-if="section === '계획'"
          ><h2>공부 계획</h2>
          <form class="inline-form" @submit.prevent="addPlan">
            <input
              v-model.trim="planTitle"
              required
              maxlength="120"
              placeholder="새 계획 이름"
              aria-label="새 계획 이름"
            /><label
              >목표(분)<input
                v-model.number="goalMinutes"
                type="number"
                min="1"
                max="1440"
                required /></label
            ><button class="btn dark"><Plus :size="15" /> 추가</button>
          </form>
          <article v-for="p in plans" :key="p.id" class="plan">
            <div class="panel-heading">
              <h3>{{ p.title }} · {{ p.goalMinutes }}분</h3>
              <small v-if="p.focusedSeconds != null"
                >집중 {{ Math.floor(p.focusedSeconds / 60) }}분</small
              >
              <div>
                <button
                  @click="
                    editPlanId = p.id;
                    editPlanTitle = p.title;
                    editPlanGoal = p.goalMinutes;
                  "
                >
                  수정</button
                ><button @click="remove(p)">계획 삭제</button>
              </div>
            </div>
            <form
              v-if="editPlanId === p.id"
              @submit.prevent="
                action(async () => {
                  await api('/me/plans/' + p.id, 'PATCH', {
                    title: editPlanTitle,
                    goalMinutes: editPlanGoal,
                  });
                  editPlanId = '';
                })
              "
            >
              <label>계획 이름<input v-model.trim="editPlanTitle" required /></label
              ><label
                >목표(분)<input
                  v-model.number="editPlanGoal"
                  type="number"
                  min="1"
                  max="1440"
                  required /></label
              ><button class="outline">저장</button>
            </form>
            <div v-for="it in p.items" :key="it.id" class="task-row">
              <label class="task"
                ><input
                  type="checkbox"
                  :checked="it.done ?? it.completed"
                  @change="
                    action(() =>
                      api('/me/plan-items/' + it.id, 'PATCH', { done: !(it.done ?? it.completed) }),
                    )
                  "
                />{{ it.title }}</label
              ><button
                @click="
                  editingItem = it.id;
                  itemText = it.title;
                "
              >
                수정</button
              ><button @click="action(() => api('/me/plan-items/' + it.id, 'DELETE'))">삭제</button>
              <form
                v-if="editingItem === it.id"
                class="inline-form"
                @submit.prevent="
                  action(async () => {
                    await api('/me/plan-items/' + it.id, 'PATCH', { title: itemText });
                    editingItem = '';
                  })
                "
              >
                <input v-model.trim="itemText" required aria-label="할 일 수정" /><button>
                  저장
                </button>
              </form>
            </div>
            <form class="inline-form" @submit.prevent="addItem(p)">
              <input
                v-model="itemTitle[p.id]"
                required
                placeholder="할 일"
                aria-label="새 할 일"
              /><button class="outline">추가</button>
            </form>
          </article></template
        >
        <template v-else-if="section === '집중 기록'"
          ><div class="panel-heading">
            <h2>집중 기록</h2>
            <select v-model.number="range" aria-label="조회 기간">
              <option :value="7">최근 7일</option>
              <option :value="30">최근 30일</option>
            </select>
          </div>
          <p v-if="!records.length">이 기간의 집중 기록이 없습니다.</p>
          <p v-for="(r, i) in records" :key="i">
            {{ r.date || r.localDate }} ·
            {{ Math.floor((r.focusedSeconds ?? r.seconds ?? 0) / 60) }}분
            {{ (r.focusedSeconds ?? r.seconds ?? 0) % 60 }}초
          </p></template
        >
        <template v-else-if="section === '찜한 공간'"
          ><h2>찜한 공간</h2>
          <p v-if="!store.favorites.length">저장한 공간이 없습니다.</p>
          <RouterLink
            v-for="s in store.spaces.filter((x) => store.favorites.includes(x.id))"
            :key="s.id"
            class="post-row"
            :to="'/spaces/' + s.slug"
            ><img v-if="covers.has(s.slug)" class="journal-thumb" :src="'/models/'+s.slug+'.jpg'" alt="" loading="lazy"/>{{ s.name }}</RouterLink
          ></template
        >
        <template v-else-if="section === '여행 기록'">
          <h2>여행 기록</h2>
          <p v-if="!trips.length">아직 탑승한 비행이 없습니다. <RouterLink class="btn dark" to="/flight">첫 목적지 고르기</RouterLink></p>
          <small v-else>최근 탑승한 비행부터 최대 100건까지 표시합니다.</small>
          <article v-for="trip in trips" :key="trip.id" class="post-row">
            <img v-if="trip.airport && cityArt[trip.airport]" class="journal-thumb" loading="lazy"
              :src="'/models/'+cityArt[trip.airport][0]+'.jpg'" :alt="cityArt[trip.airport][1]+' 공간 일러스트'"/>
            <span v-else class="trip-stamp" aria-hidden="true">{{trip.airport}}</span><strong>{{trip.origin || '출발지'}} → {{trip.airport || '목적지'}} · {{trip.seat}}</strong>
            <p>{{new Date(trip.startedMs).toLocaleString('ko-KR')}} · {{trip.state === 'ARRIVED' ? '도착' : trip.state === 'ACTIVE' ? '비행 중' : trip.state === 'LEFT' ? '중도 종료' : '취소'}}</p>
            <RouterLink v-if="trip.state==='LEFT'" class="btn outline" :to="'/flight-summary/'+trip.id">집중 {{ Math.floor((trip.focusedMs||0)/60000) }}분 {{ Math.floor((trip.focusedMs||0)/1000)%60 }}초 · 요약 보기</RouterLink>
            <RouterLink v-if="trip.state === 'ACTIVE'" class="btn outline" to="/flight">비행 이어가기</RouterLink>
          </article>
        </template>
      </div></template
    >
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
  </section>
</template>
