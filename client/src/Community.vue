<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { Search, MessagesSquare, Plus, ArrowLeft, ArrowUpRight } from 'lucide-vue-next';
import { api, errorText } from './api';
import { useStudio } from './store';
interface Post {
  id: string;
  title: string;
  body: string;
  userId?: string;
  authorId?: string;
  nickname?: string;
  createdAt?: string;
}
interface Comment {
  id: string;
  body: string;
  userId?: string;
  authorId?: string;
  nickname?: string;
}
const store = useStudio(),
  posts = ref<Post[]>([]),
  selected = ref<Post>(),
  comments = ref<Comment[]>([]),
  error = ref(''),
  mode = ref('list'),
  title = ref(''),
  body = ref(''),
  reply = ref(''),
  busy = ref(false),
  editing = ref(''),
  editText = ref('');
const query = ref('');
const results = computed(() => {
  const term = query.value.trim().toLocaleLowerCase();
  return term ? posts.value.filter(p => [p.title, p.nickname, p.body].some(t => t?.toLocaleLowerCase().includes(term))) : posts.value;
});
const own = (r: { userId?: string; authorId?: string }) =>
  !!store.me && (r.userId === store.me.id || r.authorId === store.me.id);
async function list() {
  try {
    posts.value = await api('/posts');
    error.value = '';
    mode.value = 'list';
  } catch (e) {
    error.value = errorText(e);
  }
}
async function open(id: string) {
  try {
    const [post, rows] = await Promise.all([
      api<Post>('/posts/' + id),
      api<Comment[]>('/posts/' + id + '/comments'),
    ]);
    selected.value = post;
    comments.value = rows;
    reply.value = '';
    error.value = '';
    mode.value = 'detail';
  } catch (e) {
    error.value = errorText(e);
  }
}
function write(edit = false) {
  mode.value = edit ? 'edit' : 'write';
  title.value = edit ? selected.value!.title : '';
  body.value = edit ? selected.value!.body : '';
}
async function act(f: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  try {
    error.value = '';
    await f();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
async function save() {
  await act(async () => {
    const result = await api<Post>(
      mode.value === 'edit' ? '/posts/' + selected.value!.id : '/posts',
      mode.value === 'edit' ? 'PATCH' : 'POST',
      { category: 'FREE', title: title.value, body: body.value },
    );
    await open(result.id);
  });
}
async function remove() {
  if (!window.confirm('이 게시글을 삭제할까요?')) return;
  await act(async () => {
    await api('/posts/' + selected.value!.id, 'DELETE');
    await list();
  });
}
async function saveComment(id?: string) {
  await act(async () => {
    const p = selected.value!;
    await api(id ? '/comments/' + id : '/posts/' + p.id + '/comments', id ? 'PATCH' : 'POST', {
      body: id ? editText.value : reply.value,
    });
    editing.value = '';
    await open(p.id);
  });
}
async function delComment(id: string) {
  if (!window.confirm('이 댓글을 삭제할까요?')) return;
  await act(async () => {
    await api('/comments/' + id, 'DELETE');
    await open(selected.value!.id);
  });
}
onMounted(list);
</script>
<template>
  <section class="wrap subpage narrow">
    <div class="page-head atlas-banner salon-art">
      <span class="eyebrow"><MessagesSquare :size="15" /> COMMUNITY</span>
      <h1>커뮤니티</h1>
      <p>마음에 든 창가 자리나 오늘의 공부 이야기를 나눠 보세요.</p>
    </div>
    <div v-if="mode === 'list'" class="surface">
      <div class="panel-heading">
        <h2>자유 게시판</h2>
        <button v-if="store.me" class="btn dark" @click="write()"><Plus :size="16" /> 글쓰기</button
        ><RouterLink v-else class="btn outline" to="/auth?next=/community"
          >로그인하고 글쓰기</RouterLink
        >
      </div>
      <label class="salon-search"><Search :size="18"/><input type="search" v-model="query" placeholder="제목, 작성자, 본문 검색" aria-label="게시글 검색"/>
        <span aria-live="polite">{{ results.length }}개</span>
      </label>
      <p v-if="posts.length && !results.length" class="empty">검색 결과가 없습니다. 다른 단어로 찾아보세요.</p>
      <button v-for="p in results" :key="p.id" class="post-row" @click="open(p.id)">
        <span
          >{{ p.title }}<small>{{ p.nickname }} {{ p.createdAt?.slice(0, 10) }}</small></span
        ><ArrowUpRight :size="17" />
      </button>
      <div v-if="!posts.length && !error" class="empty">아직 게시글이 없습니다.</div>
    </div>
    <form v-else-if="mode === 'write' || mode === 'edit'" class="surface" @submit.prevent="save">
      <h2>{{ mode === 'edit' ? '글 수정' : '글쓰기' }}</h2>
      <label>제목<input v-model.trim="title" required maxlength="160" /></label
      ><label
        >내용<textarea v-model.trim="body" required rows="8" maxlength="8000"></textarea>
      </label>
      <div class="actions">
        <button class="btn dark" :disabled="busy">저장</button
        ><button type="button" class="outline" @click="list">취소</button>
      </div>
    </form>
    <article v-else-if="selected" class="surface">
      <button class="back" @click="list"><ArrowLeft :size="16" /> 게시판</button>
      <h2>{{ selected.title }}</h2>
      <RouterLink v-if="selected.userId" class="back" :to="'/members/' + selected.userId"
        >{{ selected.nickname || '작성자' }} 프로필</RouterLink
      >
      <p class="body-text">{{ selected.body }}</p>
      <div v-if="own(selected)" class="actions">
        <button @click="write(true)">수정</button><button @click="remove">삭제</button>
      </div>
      <h3>댓글 {{ comments.length }}</h3>
      <div v-for="c in comments" :key="c.id" class="comment">
        <RouterLink v-if="c.userId" :to="'/members/' + c.userId"
          ><b>{{ c.nickname || '회원' }}</b></RouterLink
        ><template v-if="editing === c.id"
          ><input v-model.trim="editText" aria-label="수정할 댓글" /><button
            @click="saveComment(c.id)"
          >
            저장
          </button></template
        ><template v-else
          ><p>{{ c.body }}</p>
          <button
            v-if="own(c)"
            @click="
              editing = c.id;
              editText = c.body;
            "
          >
            수정</button
          ><button v-if="own(c)" @click="delComment(c.id)">삭제</button></template
        >
      </div>
      <form v-if="store.me" @submit.prevent="saveComment()">
        <label>댓글<input v-model.trim="reply" required maxlength="1500" /></label
        ><button class="outline" :disabled="busy">댓글 등록</button>
      </form>
    </article>
    <p v-if="error" class="notice" role="alert">
      {{ error }} <button @click="list">다시 조회</button>
    </p>
  </section>
</template>
