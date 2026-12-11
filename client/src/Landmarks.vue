<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { ArrowLeft, ExternalLink, MapPin, Search, ArrowUpRight } from 'lucide-vue-next';
import { useStudio } from './store';
import { useRoute } from 'vue-router';
import { api, errorText } from './api';
import type { Landmark, Space } from './types';
type Source = Landmark & {
  provider?: string;
  datasetId?: string;
  sourceId?: string;
  retrievedAt?: string;
  license?: string;
  rawSha256?: string;
};
const store = useStudio(),
  route = useRoute(),
  query = ref(''),
  selected = ref<Source>(),
  linked = ref<Space[]>([]),
  error = ref(''),
  showMap = ref(false);
const filtered = computed(() =>
  store.landmarks.filter((r) => r.name.toLowerCase().includes(query.value.toLowerCase())),
);
const mapUrl = computed(() => {
  const r = selected.value;
  if (r?.latitude == null || r.longitude == null) return '';
  const lat = Number(r.latitude),
    lon = Number(r.longitude);
  return (
    'https://www.openstreetmap.org/export/embed.html?bbox=' +
    [lon - 0.012, lat - 0.007, lon + 0.012, lat + 0.007].join('%2C') +
    '&layer=mapnik&marker=' +
    lat +
    '%2C' +
    lon
  );
});
let epoch = 0;
async function open(r: Landmark) {
  const n = ++epoch;
  try {
    const [source, rows] = await Promise.all([
      api<Source>('/landmarks/' + r.id + '/provenance'),
      api<Space[]>('/landmarks/' + r.id + '/spaces'),
    ]);
    if (n !== epoch) return;
    selected.value = source;
    linked.value = rows;
    showMap.value = false;
    error.value = '';
  } catch (e) {
    error.value = errorText(e);
  }
}
watch(
  () => store.landmarks,
  (rows) => {
    if (rows.length) void open(rows.find((l) => l.id === route.query.id) ?? rows[0]);
  },
  { immediate: true },
);
</script>
<template>
  <section class="wrap subpage">
    <RouterLink class="back" to="/explore"><ArrowLeft :size="15" />공간 탐색</RouterLink>
    <div class="page-head">
      <span class="eyebrow"><MapPin :size="14" /> LANDMARK INDEX</span>
      <h1>랜드마크 지도</h1>
    </div>
    <div class="source-grid">
      <div class="surface">
        <div class="search-line">
          <Search :size="16" /><input
            v-model.trim="query"
            aria-label="랜드마크 검색"
            placeholder="랜드마크 검색"
          />
        </div>
        <button
          v-for="l in filtered"
          :key="l.id"
          class="post-row"
          :aria-pressed="selected?.id === l.id"
          @click="open(l)"
        >
          {{ l.name }} <ArrowUpRight :size="15" />
        </button>
        <p v-if="!filtered.length">
          {{
            store.catalogStatus === 'offline'
              ? '카탈로그 서버에 연결할 수 없습니다.'
              : '조회된 원천 자료가 없습니다.'
          }}
        </p>
      </div>
      <article v-if="selected" class="surface">
        <span class="eyebrow">{{ selected.provider }}</span>
        <h2>{{ selected.name }}</h2>
        <p>{{ selected.latitude }}°, {{ selected.longitude }}°</p>
        <p>
          {{ selected.datasetId }} / {{ selected.sourceId }}<br />취득일
          {{ selected.retrievedAt?.slice(0, 10) }}
        </p>
        <div class="actions">
          <a
            v-if="selected.sourceUrl"
            class="btn outline"
            :href="selected.sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            >원천 자료 <ExternalLink :size="14" /></a
          ><button class="outline" @click="showMap = !showMap">
            {{ showMap ? '지도 닫기' : '지도 열기' }}
          </button>
        </div>
        <iframe
          v-if="showMap && mapUrl"
          class="source-map"
          title="OpenStreetMap 랜드마크 지도"
          :src="mapUrl"
          loading="lazy"
          referrerpolicy="no-referrer"
        ></iframe>
        <h3>연결된 창작 공간</h3>
        <RouterLink class="post-row" v-for="s in linked" :key="s.id" :to="'/spaces/' + s.slug"
          >{{ s.name }} <ArrowUpRight :size="15"
        /></RouterLink>
        <p v-if="!linked.length">연결된 공개 공간이 없습니다.</p>
      </article>
    </div>
    <p v-if="error" class="notice">{{ error }}</p>
  </section>
</template>
