<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import {
  ArrowLeft,
  ArrowRight,
  MapPin,
  Armchair,
  ExternalLink,
  Box,
  UsersRound,
} from 'lucide-vue-next';
import { warmRoom, warmFigure } from './roomAssets';
import { useStudio } from './store';
import { concepts, cover, sources } from './catalog';
import { api, tabId, errorText } from './api';
import type { Membership } from './types';
const route = useRoute(),
  router = useRouter(),
  store = useStudio(),
  error = ref(''),
  busy = ref(false),
  confirm = ref(false);
const concept = computed(() =>
    store.catalogStatus === 'ready' && !store.spaces.some((x) => x.slug === route.params.slug)
      ? undefined
      : concepts.find((x) => x.slug === route.params.slug),
  ),
  space = computed(() => store.spaces.find((x) => x.slug === route.params.slug));
const landmark = computed(() =>
  store.landmarks.find((l) => l.id === space.value?.primaryLandmarkId),
);
const reviews = ref<
    {
      id: string;
      rating: number;
      userId?: string;
      nickname?: string;
      body?: string;
      content?: string;
    }[]
  >([]),
  body = ref(''),
  rating = ref(5),
  editReview = ref(''),
  provenance = ref<Record<string, unknown>>({});
async function reloadReviews() {
  if (space.value) reviews.value = await api('/spaces/' + space.value.id + '/reviews');
}
watch(
  space,
  async (s,_,invalidate) => {
    if (!s) return
    // Do not fetch the whole atlas. Only a detail view that survives a quick
    // navigation is a useful signal, even on touch screens without hover.
    const timer=window.setTimeout(()=>{if(!document.hidden&&store.me)prepare()},160)
    invalidate(()=>clearTimeout(timer))
    await Promise.allSettled([
      reloadReviews(),
      api<Record<string, unknown>>('/landmarks/' + s.primaryLandmarkId + '/provenance').then(
        (v) => (provenance.value = v),
      ),
    ]);
  },
  { immediate: true },
);
async function review() {
  if (!space.value) return;
  try {
    await api(
      editReview.value ? '/reviews/' + editReview.value : '/spaces/' + space.value.id + '/reviews',
      editReview.value ? 'PATCH' : 'POST',
      { rating: rating.value, body: body.value },
    );
    body.value = '';
    editReview.value = '';
    await reloadReviews();
  } catch (e) {
    error.value = errorText(e);
  }
}
async function removeReview(id: string) {
  if (!window.confirm('이 리뷰를 삭제할까요?')) return;
  try {
    await api('/reviews/' + id, 'DELETE');
    await reloadReviews();
  } catch (e) {
    error.value = errorText(e);
  }
}
let hinted=''
function prepare(intent=false) {
  const slug=space.value?.slug
  if(!slug||!space.value?.ready||slug===hinted)return
  if(!intent && (navigator as Navigator&{connection?:{saveData?:boolean}}).connection?.saveData)return
  hinted=slug
  warmRoom(slug)
  void import('./Room.vue').catch(()=>{hinted=''})
  if(store.me)void Promise.all([import('./wardrobe'),api<{outfit:{kind:string}}>('/me/wardrobe')])
    .then(([w,m])=>warmFigure(w.avatarAsset(m.outfit.kind))).catch(()=>{})
}
const full=computed(()=>!!space.value && space.value.occupancy>=space.value.capacity && store.membership?.roomId!==space.value.roomId)
watch(()=>[space.value?.ready,store.me?.id,route.query.offer],()=>{
  if(space.value?.ready&&store.me&&route.query.offer&&route.query.action==='accept'&&!busy.value)
    void enter()
},{immediate:true,flush:'post'})
async function enter(mode = '3d') {
  if(busy.value)return
  if(mode==='3d')prepare(true)
  const nextRoom = {
    path: '/rooms/' + concept.value?.slug,
    query: mode === '2d' ? { mode: '2d' } : {},
  };
  if (!store.me) {
    router.push({ path: '/auth', query: { next: route.fullPath } });
    return;
  }
  const s = space.value;
  if (!s?.ready) return;
  const current = store.membership;
  if (current?.roomId === s.roomId) {
    router.push(nextRoom);
    return;
  }
  if(store.journey?.partyId){await router.push('/flight');return}
  if ((current || store.journey) && !confirm.value) {
    confirm.value = true;
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    store.membership = await api<Membership>(
      '/rooms/' + s.roomId + '/join',
      'POST',
      {
        tabId,
        ...(route.query.offer?{offer:route.query.offer}:{}),
        transitionIntent: current
          ? 'SWITCH_ROOM'
          : store.journey
            ? 'CANCEL_JOURNEY_AND_ENTER'
            : 'ENTER_ONLY',
        ...(current ? { ...store.control(), membershipId: current.id } : {}),
        ...(store.journey
          ? { journeyId: store.journey.id, expectedVersion: store.journey.version }
          : {}),
      },
      crypto.randomUUID(),
    );
    router.push(nextRoom);
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
    confirm.value = false;
  }
}
</script>
<template>
  <section v-if="concept" class="wrap detail">
    <RouterLink to="/explore" class="back"><ArrowLeft :size="16" /> 공간 아틀라스</RouterLink>
    <div class="detail-grid">
      <div class="detail-art" :style="{ background: concept.color }">
        <img fetchpriority="high" decoding="async" :src="cover(concept.slug)" :srcset="sources(concept.slug)" sizes="(max-width: 900px) 100vw, (max-width: 1500px) 62vw, 950px" :alt="concept.name + ' 창작 공간 이미지'" /><small
          >{{concept.slug==='hangang-sunset'?'콘셉트 이미지':'실제 3D 공간'}}</small
        >
      </div>
      <article class="detail-panel">
        <span class="eyebrow">{{ concept.en.toUpperCase() }}</span>
        <h1>{{ concept.name }}</h1>
        <p>{{ concept.blurb }}</p>
        <ul class="specs">
          <li><MapPin /> {{ concept.country }} · {{ concept.city }}</li>
          <li><Armchair /> {{ concept.type }} · 30석</li>
          <li v-if="space?.ready">
            <UsersRound /> 가상 접속 {{ space.occupancy }} / {{ space.capacity }}명
          </li>
        </ul>
        <p v-if="store.journey?.partyId">공동 비행 중입니다. 비행 화면에서 기록을 저장하고 나간 뒤 공간에 입장할 수 있어요.</p>
        <button
          class="btn dark"
          @pointerenter="prepare()" @focus="prepare()" @pointerdown="prepare(true)"
          :disabled="busy || store.catalogStatus!=='ready' || !space?.ready || full || store.identity==='loading'"
          @click="enter()"
        >
          {{
            store.catalogStatus==='offline' ? '공간 서버 연결 끊김' :
            store.catalogStatus==='loading' ? '공간 상태 확인 중' :
            busy ? '입장 확인 중' : store.journey?.partyId ? '비행으로 돌아가기' : !space?.ready
              ? '공간 공개 준비 중'
              : full
                ? '현재 만석'
                : store.membership?.roomId === space.roomId
                  ? '공간으로 돌아가기'
                  : '공간 입장'
          }}<ArrowRight :size="16" />
        </button>
        <button
          v-if="store.catalogStatus==='ready' && space?.ready"
          class="btn outline"
          :disabled="busy || full || store.identity==='loading'"
          @click="enter('2d')"
        >
          평면도로 입장</button
        ><RouterLink
          class="btn outline"
          @pointerenter="prepare()" @focus="prepare()"
          :to="{ path: '/rooms/' + concept.slug, query: { preview: '1' } }"
          ><Box :size="16" /> 3D 미리보기</RouterLink
        >
        <p v-if="store.catalogStatus==='offline'" class="notice" role="alert">
          서버에서 입장 상태를 확인하지 못했어요. <button @click="store.loadCatalog(true)">다시 연결</button>
        </p>
        <div v-if="confirm" class="notice">
          현재 진행 중인 기록을 저장하고 이동할까요? {{store.journey?'진행 중인 비행은 중도 종료돼요.':''}}
          <div>
            <button @click="enter()">기록 저장하고 이동하기</button>
            <button @click="router.push(store.membership?'/rooms/'+store.membership.slug:'/flight')">기존 공간으로 돌아가기</button>
            <button @click="confirm = false">취소</button>
          </div>
        </div>
        <p v-if="error" class="notice" role="alert">{{ error }}</p>
      </article>
    </div>
    <section class="detail-bottom">
      <div>
        <span class="eyebrow">LANDMARK</span>
        <h2>{{ landmark?.name ?? concept.landmark }}</h2>
        <p>이 랜드마크에서 영감을 받아 디자인한 가상의 공부 공간입니다.</p>
        <RouterLink
          v-if="landmark"
          class="back"
          :to="{ path: '/landmarks', query: { id: landmark.id } }"
          ><MapPin :size="15" />랜드마크 지도</RouterLink
        >
        <p v-if="landmark?.latitude != null">{{ landmark.latitude }}°, {{ landmark.longitude }}°</p>
        <a
          v-if="provenance?.sourceUrl || landmark?.sourceUrl"
          class="back"
          :href="String(provenance.sourceUrl || landmark?.sourceUrl)"
          target="_blank"
          rel="noopener noreferrer"
          >원천 자료 보기 <ExternalLink :size="14"
        /></a>
      </div>
      <div>
        <span class="eyebrow">SPACE REVIEWS</span>
        <h2>공간 리뷰</h2>
        <p v-if="space?.reviewCount">
          ★ {{ Number(space.averageRating).toFixed(1) }} · 리뷰 {{ space.reviewCount }}개
        </p>
        <p v-if="!reviews.length">
          {{ space ? '아직 작성된 리뷰가 없습니다.' : '연결 후 리뷰를 확인할 수 있어요.' }}
        </p>
        <p v-for="r in reviews" :key="r.id">
          ★ {{ r.rating }} · {{ r.body || r.content }}
          <template v-if="r.userId === store.me?.id"
            ><button
              @click="
                editReview = r.id;
                body = r.body || r.content || '';
                rating = r.rating;
              "
            >
              수정</button
            ><button @click="removeReview(r.id)">삭제</button></template
          >
        </p>
        <form v-if="space && store.me" @submit.prevent="review">
          <label
            >평점<select v-model.number="rating">
              <option v-for="n in 5" :key="n">{{ n }}</option>
            </select></label
          ><label>리뷰<input v-model.trim="body" required minlength="10" maxlength="2000" /></label
          ><button class="outline">{{ editReview ? '리뷰 수정 저장' : '리뷰 등록' }}</button>
        </form>
      </div>
    </section>
  </section>
  <section v-else class="wrap empty">
    공간을 찾을 수 없습니다. <RouterLink to="/explore">탐색으로 돌아가기</RouterLink>
  </section>
</template>
