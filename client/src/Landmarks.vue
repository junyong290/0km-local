<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { ArrowLeft, ExternalLink, MapPin, Search, ArrowUpRight } from 'lucide-vue-next';
import { useStudio } from './store';
import { useRoute } from 'vue-router';
import { api } from './api';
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
  showMap = ref(true),
  loading = ref(false),
  region = ref(''),
  mapRevision = ref(0)
const cities: Record<string,string> = {seoul:'서울',busan:'부산',paris:'파리'}
const normalize = (s:string) => s.toLowerCase().replace(/\s+/g,'')
const filtered = computed(() => store.landmarks.filter(r =>
  (!region.value || r.citySlug===region.value) &&
  normalize([r.name, r.slug, r.citySlug, cities[r.citySlug || '']].join(' ')).includes(normalize(query.value))
))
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
  const n = ++epoch
  selected.value=r
  loading.value=true
  linked.value=[]
  error.value=''
  showMap.value=true
  const [source,rooms]=await Promise.allSettled([
    api<Source>('/landmarks/'+r.id+'/provenance','GET',undefined,undefined,6000),
    api<Space[]>('/landmarks/'+r.id+'/spaces','GET',undefined,undefined,6000)
  ])
  if(n!==epoch)return
  loading.value=false
  if(source.status==='fulfilled')selected.value=source.value
  if(rooms.status==='fulfilled')linked.value=rooms.value
  if(source.status==='rejected'||rooms.status==='rejected')
    error.value=rooms.status==='rejected'?'연결된 공간을 불러오지 못했습니다.':'자료 출처를 불러오지 못했습니다.'
}
watch([filtered,()=>route.query.id],([rows,id])=>{
  if(!rows.length){++epoch;selected.value=undefined;return}
  const r=rows.find(l=>l.id===id)??rows.find(l=>l.id===selected.value?.id)??rows[0]
  if (r.id!==selected.value?.id || error.value) void open(r)
},{immediate:true})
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
        <div class="city-pills" aria-label="지역 선택">
          <button v-for="(label,key) in {'':'전체',...cities}" :key="key" :aria-pressed="region===key" @click="region=String(key)">{{label}}</button>
        </div>
        <p v-if="store.landmarkStatus==='offline'" class="notice" role="alert">
          지도 목록 서버의 응답이 없습니다. 연결 상태를 확인해 주세요.
          <button @click="store.loadCatalog(true)">다시 연결</button>
        </p>
        <button
          v-for="l in filtered"
          :key="l.id"
          class="post-row"
          :aria-pressed="selected?.id === l.id"
          @click="open(l)"
        >
          {{ l.name }} <ArrowUpRight :size="15" />
        </button>
        <p v-if="store.landmarkStatus==='loading'" role="status">랜드마크를 불러오고 있어요.</p>
        <p v-else-if="store.landmarkStatus==='ready' && !filtered.length">지역과 검색어에 맞는 랜드마크가 없어요.</p>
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
        <iframe :key="mapUrl+mapRevision"
          v-if="showMap && mapUrl"
          class="source-map"
          title="OpenStreetMap 랜드마크 지도"
          :src="mapUrl"
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
        <div v-if="showMap&&mapUrl" class="map-actions">
          <button @click="mapRevision++">지도 새로고침</button>
          <a :href="'https://www.openstreetmap.org/?mlat='+selected.latitude+'&mlon='+selected.longitude+'#map=15/'+selected.latitude+'/'+selected.longitude" target="_blank" rel="noopener">큰 지도 열기 ↗</a>
        </div>
        <p v-if="error" role="alert">{{error}} <button @click="open(selected)">다시 시도</button></p>
        <h3>연결된 창작 공간</h3>
        <RouterLink class="post-row" v-for="s in linked" :key="s.id" :to="'/spaces/' + s.slug"
          >{{ s.name }} <ArrowUpRight :size="15"
        /></RouterLink>
        <p v-if="!linked.length&&!loading&&!error">연결된 공개 공간이 없습니다.</p>
      </article>
    </div>

  </section>
</template>
<style scoped>
.city-pills,.map-actions{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 16px}
.city-pills button{padding:9px 15px;border-radius:22px;background:transparent;color:inherit;border:1px solid #9485786b}
.city-pills button[aria-pressed=true]{background:#ffb08a!important;color:#232329!important}
.map-actions{align-items:center;justify-content:space-between;font-size:.84rem}
.map-actions a,.map-actions button{color:inherit;text-decoration:underline;text-underline-offset:4px}
.source-grid .surface{min-width:0}.source-map{min-height:310px;width:100%;border:0;border-radius:14px}
</style>
