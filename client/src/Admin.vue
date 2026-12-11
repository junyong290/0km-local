<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue';
import { Database, Search, Upload } from 'lucide-vue-next';
import { api, errorText } from './api';
import { useStudio } from './store';
const kind = ref<'landmarks' | 'spaces'>('spaces'),
  contentId = ref(''),
  visible = ref(true),
  anchor = ref(''),
  saved = ref('');
const store = useStudio(),
  runId = ref(''),
  run = ref<{ id: string; status: string; recordCount?: number; sha256?: string }>(),
  error = ref(''),
  busy = ref(false);
let timer = 0;
async function query() {
  if (!runId.value) return;
  try {
    run.value = await api('/admin/import-runs/' + encodeURIComponent(runId.value));
    error.value = '';
    if (run.value?.status === 'STAGING') timer = window.setTimeout(query, 1500);
  } catch (e) {
    error.value = errorText(e);
  }
}
async function stage() {
  busy.value = true;
  try {
    run.value = await api('/admin/import-runs', 'POST', {});
    runId.value = run.value!.id;
    await query();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
async function publish() {
  if (!run.value || run.value.status !== 'VALIDATED') return;
  busy.value = true;
  try {
    await api('/admin/import-runs/' + run.value.id + '/publish', 'POST', {});
    await query();
    await store.loadCatalog();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
async function manage() {
  busy.value = true;
  try {
    const result = await api<{ id: string; visible: boolean }>(
      '/admin/' + kind.value + '/' + encodeURIComponent(contentId.value),
      'PATCH',
      {
        visible: visible.value,
        ...(kind.value === 'spaces' && anchor.value ? { primaryLandmarkId: anchor.value } : {}),
      },
    );
    saved.value = result.visible ? '공개 상태로 저장했습니다.' : '숨김 상태로 저장했습니다.';
    await store.loadCatalog();
    error.value = '';
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
onBeforeUnmount(() => clearTimeout(timer));
</script>
<template>
  <section class="wrap narrow subpage">
    <div class="page-head">
      <span class="eyebrow"><Database :size="15" /> CONTENT OPERATIONS</span>
      <h1>원천 데이터 관리</h1>
    </div>
    <div v-if="store.me?.canAdmin || store.me?.role === 'ADMIN'" class="surface">
      <h2>공개 상태 관리</h2>
      <form @submit.prevent="manage">
        <label
          >콘텐츠 종류<select
            v-model="kind"
            @change="
              contentId = '';
              anchor = '';
            "
          >
            <option value="spaces">창작 공간</option>
            <option value="landmarks">랜드마크</option>
          </select></label
        ><label>콘텐츠 ID<input v-model.trim="contentId" required list="admin-ids" /></label
        ><datalist id="admin-ids">
          <option
            v-for="r in kind === 'spaces' ? store.spaces : store.landmarks"
            :key="r.id"
            :value="r.id"
          >
            {{ r.name }}
          </option></datalist
        ><label v-if="kind === 'spaces'"
          >주 랜드마크<select v-model="anchor">
            <option value="">기존 연결 유지</option>
            <option
              v-for="l in store.landmarks.filter(
                (l) => l.cityId === store.spaces.find((s) => s.id === contentId)?.cityId,
              )"
              :key="l.id"
              :value="l.id"
            >
              {{ l.name }}
            </option>
          </select></label
        ><label class="task"><input v-model="visible" type="checkbox" />공개</label
        ><button class="btn outline" :disabled="busy">상태 저장</button>
      </form>
      <p v-if="saved" role="status">{{ saved }}</p>
      <h2>원천 검증과 발행</h2>
      <p>서버에 준비된 원천 카탈로그를 검증하고, 검증된 실행 결과를 발행합니다.</p>
      <button class="btn dark" :disabled="busy" @click="stage">
        <Database :size="16" /> 새 검증 실행
      </button>
      <form class="inline-form" @submit.prevent="query">
        <input v-model.trim="runId" required placeholder="실행 ID" aria-label="실행 ID" /><button
          class="outline"
        >
          <Search :size="16" /> 조회
        </button>
      </form>
      <div v-if="run">
        <h3>{{ run.status }}</h3>
        <p>레코드 {{ run.recordCount ?? 0 }}건</p>
        <code class="hash">{{ run.sha256 }}</code
        ><button
          v-if="run.status === 'VALIDATED'"
          class="btn dark"
          :disabled="busy"
          @click="publish"
        >
          <Upload :size="16" /> 검증 결과 발행
        </button>
      </div>
    </div>
    <div v-else class="surface">
      <h2>관리자 권한이 필요합니다.</h2>
      <RouterLink v-if="!store.me" class="btn outline" to="/auth?next=/admin">로그인</RouterLink>
    </div>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
  </section>
</template>
