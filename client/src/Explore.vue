<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  MapPin,
  Search,
  Bookmark,
  Layers,
  UsersRound,
  Globe2,
  Armchair,
} from 'lucide-vue-next';
import { concepts, cover, sources, thumbnail } from './catalog';
import { useStudio } from './store';
import { errorText } from './api';
const store = useStudio(),
  router = useRouter(),
  city = ref('전체'),
  query = ref(''),
  showSearch = ref(false),
  slide = ref(0),
  notice = ref('');
function warmDetail(){ void import('./Space.vue').catch(()=>{}) }
const publicConcepts = computed(() =>
  store.catalogStatus === 'ready'
    ? concepts.filter((s) => store.spaces.some((row) => row.slug === s.slug))
    : concepts,
);
const hero = computed(
  () => publicConcepts.value[slide.value % Math.max(1, publicConcepts.value.length)] ?? concepts[0],
);
const filtered = computed(() =>
  publicConcepts.value.filter(
    (s) =>
      (city.value === '전체' || s.city === city.value) &&
      (s.name + s.en + s.city + s.landmark + s.type)
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  ),
);
const live = (slug: string) => store.spaces.find((s) => s.slug === slug);
async function save(slug: string) {
  const row = live(slug);
  if (!store.me) {
    router.push({ path: '/auth', query: { next: '/explore' } });
    return;
  }
  if (!row) {
    notice.value = '카탈로그 연결 후 이 공간을 저장할 수 있습니다.';
    return;
  }
  try {
    await store.favorite(row.id);
    notice.value = '찜 목록에 반영했습니다.';
  } catch (e) {
    notice.value = errorText(e);
  }
}
</script>
<template>
  <section class="wrap explore">
    <div v-if="publicConcepts.length" class="hero" :style="{ '--hero-color': hero.color }">
      <img class="hero-img" fetchpriority="high" decoding="async" :src="cover(hero.slug)" :srcset="sources(hero.slug)" sizes="(max-width: 680px) 94vw, (max-width: 1500px) 92vw, 1400px" :alt="hero.name + ' 창작 공간 이미지'" />
      <div class="hero-shade"></div>
      <div class="hero-content">
        <span class="hero-location"
          ><MapPin :size="14" />{{
            hero.city === '서울' ? 'SEOUL' : hero.city === '부산' ? 'BUSAN' : 'PARIS'
          }}
          <i /> {{ hero.country }} {{ hero.city }}</span
        >
        <h1>{{ hero.name }}</h1>
        <p>{{ hero.blurb }}</p>
        <RouterLink class="btn paper" :to="'/spaces/' + hero.slug"
          >공간 둘러보기 <ArrowUpRight :size="17"
        /></RouterLink>
      </div>
      <div class="hero-controls">
        <span v-if="hero.slug === 'hangang-sunset'" class="concept-credit">콘셉트 이미지</span
        ><span class="slide-no"
          >{{ String(slide + 1).padStart(2, '0') }} <i />
          {{ String(publicConcepts.length).padStart(2, '0') }}</span
        ><button
          aria-label="이전 공간"
          @click="slide = (slide + publicConcepts.length - 1) % publicConcepts.length"
        >
          <ArrowLeft :size="16" /></button
        ><button aria-label="다음 공간" @click="slide = (slide + 1) % publicConcepts.length">
          <ArrowRight :size="16" />
        </button>
      </div>
    </div>
    <div class="atlas-head">
      <div>
        <span class="eyebrow"><Globe2 :size="14" /> SPACE ATLAS</span>
        <h2>공간 아틀라스</h2>
      </div>
      <div class="atlas-tools">
        <RouterLink class="outline search-button" to="/landmarks"
          ><MapPin :size="16" />랜드마크 지도</RouterLink
        ><button
          class="outline search-button"
          :aria-expanded="showSearch"
          @click="showSearch = !showSearch"
        >
          <Search :size="16" />공간 검색
        </button>
      </div>
    </div>
    <div v-if="showSearch" class="search-line" @keydown.esc="showSearch=false;query=''">
      <Search :size="17" /><input
        v-model="query"
        placeholder="공간, 랜드마크 또는 도시 검색"
        aria-label="공간 검색어" type="search"
      /><button
        @click="
          query = '';
          showSearch = false;
        "
      >
        닫기
      </button>
    </div>
    <div class="filter-line">
      <div class="filters" aria-label="도시 필터">
        <button
          v-for="c in ['전체', '서울', '부산', '파리']"
          :key="c"
          :class="{ selected: city === c }"
          :aria-pressed="city === c"
          @click="city = c"
        >
          {{ c }}<small v-if="c === '전체'">{{ publicConcepts.length }}</small>
        </button>
      </div>
      <span class="collection-count"
        ><Layers :size="14" /> {{ filtered.length }}개의 창작 공간</span
      >
    </div>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <p v-if="store.catalogStatus==='offline'" class="notice" role="alert">공간 서버 응답이 없어 소개 이미지만 표시합니다. <button @click="store.loadCatalog(true)">다시 연결</button></p>
    <div class="cardgrid">
      <article v-for="s in filtered" :key="s.slug" class="space-card">
        <RouterLink :to="'/spaces/' + s.slug" class="cardimage" @pointerenter="warmDetail" @focus="warmDetail" :style="{ background: s.color }"
          ><img
            :src="thumbnail(s.slug)" loading="lazy" decoding="async"
            :alt="s.name + ' Blender 공간 렌더'"
            @error="($event.target as HTMLImageElement).hidden = true"
          /><span class="glass-tag"
            ><MapPin :size="12" />{{ s.city }} · {{ s.area }}</span
          ></RouterLink
        >
        <button class="save-card" :aria-label="s.name + ' 찜'" @click="save(s.slug)">
          <Bookmark
            :size="17"
            :fill="store.favorites.includes(live(s.slug)?.id ?? '') ? 'currentColor' : 'none'"
          />
        </button>
        <div class="card-body">
          <span class="card-en">{{ s.en }}</span
          ><RouterLink :to="'/spaces/' + s.slug"
            ><h3>{{ s.name }} <ArrowUpRight :size="18" /></h3
          ></RouterLink>
          <p>
            <Armchair :size="14" /> {{ s.type }}<i />30석<span v-if="live(s.slug)?.ready"
              ><UsersRound :size="13" />{{ live(s.slug)?.occupancy }}명 접속</span
            >
          </p>
        </div>
      </article>
    </div>
    <div v-if="!filtered.length" class="empty">
      조건에 맞는 공간이 없습니다.
      <button
        @click="
          query = '';
          city = '전체';
        "
      >
        필터 초기화
      </button>
    </div>
  </section>
</template>
