<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStudio } from './store';
import { api, errorText } from './api';
import { UserRound, ArrowLeft } from 'lucide-vue-next';
import type { Member } from './types';
const route = useRoute(),
  router = useRouter(),
  store = useStudio(),
  member = ref<Member>(),
  followers = ref<Member[]>([]),
  following = ref<Member[]>([]),
  error = ref(''),
  busy = ref(false),
  followsMember = ref(false),
  id = String(route.params.id);
async function load() {
  try {
    member.value = await api<Member>('/members/' + id);
    if (member.value.shareFollows !== false || store.me?.id === id) {
      [followers.value, following.value] = await Promise.all([
        api<Member[]>('/members/' + id + '/followers'),
        api<Member[]>('/members/' + id + '/following'),
      ]);
    } else {
      followers.value = [];
      following.value = [];
    }
    followsMember.value = false;
    if (store.me && store.me.id !== id) {
      const seen = new Set<string>();
      for (let page = 0; ; page++) {
        const rows = await api<Member[]>('/members/' + store.me.id + '/following?page=' + page);
        if (rows.some((r) => r.id === id)) {
          followsMember.value = true;
          break;
        }
        if (rows.length < 40 || rows.every((r) => seen.has(r.id))) break;
        rows.forEach((r) => seen.add(r.id));
      }
    }
    error.value = '';
  } catch (e) {
    error.value = errorText(e);
  }
}
async function follow() {
  if (!store.me) {
    router.push({ path: '/auth', query: { next: route.fullPath } });
    return;
  }
  busy.value = true;
  try {
    await api('/members/' + id + '/follow', followsMember.value ? 'DELETE' : 'PUT');
    await load();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
watch(() => store.me?.id, load, { immediate: true });
</script>
<template>
  <section class="wrap subpage narrow">
    <RouterLink to="/community" class="back"><ArrowLeft :size="15" /> 커뮤니티</RouterLink>
    <article v-if="member" class="surface">
      <span class="eyebrow"><UserRound :size="15" /> MEMBER PROFILE</span>
      <h1>{{ member.nickname }}</h1>
      <p>{{ member.bio }}</p>
      <button v-if="store.me?.id !== id" class="btn dark" :disabled="busy" @click="follow">
        {{ followsMember ? '팔로우 취소' : '팔로우' }}
      </button>
      <p v-if="member.shareFollows === false && store.me?.id !== id">
        팔로우 목록을 비공개로 설정한 회원입니다.
      </p>
      <div v-else class="detail-bottom">
        <div>
          <h2>팔로워 {{ member.followerCount ?? followers.length }}</h2>
          <RouterLink
            v-for="m in followers"
            :key="m.id"
            class="post-row"
            :to="'/members/' + m.id"
            >{{ m.nickname }}</RouterLink
          >
        </div>
        <div>
          <h2>팔로잉 {{ member.followingCount ?? following.length }}</h2>
          <RouterLink
            v-for="m in following"
            :key="m.id"
            class="post-row"
            :to="'/members/' + m.id"
            >{{ m.nickname }}</RouterLink
          >
        </div>
      </div>
    </article>
    <p v-if="error" class="notice">{{ error }}</p>
  </section>
</template>
