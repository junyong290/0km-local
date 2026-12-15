<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStudio } from './store';
import { api, errorText, refreshCsrf } from './api';

import RecoveryCode from './RecoveryCode.vue';
import {guestRoom} from './guest'
import { ArrowRight, BookOpen, Check, Compass, Eye, EyeOff, LoaderCircle, Orbit, Plane } from 'lucide-vue-next';
import { quiet } from './motion';
const route = useRoute(),
  router = useRouter(),
  store = useStudio(),
  mode = ref<'login' | 'signup' | 'find' | 'reset' | 'issue'>(route.query.recover === 'issue' ? 'issue' : 'login'),
  code = ref(''),
  issued = ref(''),
  confirmation = ref(''),
  found = ref(''),
  notice = ref(''),
  email = ref(''),
  password = ref(''),
  nickname = ref(''),
  error = ref(''),
  busy = ref(false);
function announce() {
  try { localStorage.setItem('studio.account.change', crypto.randomUUID()); }
  catch { /* A cross-tab notification is optional. */ }
}
// The legacy callback returns "/" for new atlas routes. Remember only
// these non-sensitive, internal paths in this tab. Invite URLs stay server-side.
const returnKey='0km.atlas.oauth-return'
const atlasPath=/^\/(?:explore|landmarks|spaces\/[a-z0-9-]{1,60})$/
function destination(next:string){
  if(guestRoom||next!=='/'||!route.query.oauth)return next
  try{
    const [at,path]=String(sessionStorage.getItem(returnKey)||'').split('|')
    sessionStorage.removeItem(returnKey)
    if(atlasPath.test(path)&&Date.now()-Number(at)<600000)return path
  }catch{/* cookies may be available even without session storage */}
  return next
}
const remember=ref(false),terms=ref(false),joining=ref(false),days=ref(30),enabled=ref<boolean>()
const failures:Record<string,string>={
  expired:'인증 시간이 지났습니다. 다시 로그인해 주세요.',cancel:'카카오 로그인을 취소했습니다.',
  failed:'카카오 인증을 완료하지 못했습니다. 다시 시도해 주세요.',
  restricted:'이 계정은 외부 접속이 허용되지 않았습니다. 방장에게 문의해 주세요.',
  linkedElsewhere:'이미 연결된 계정입니다. 기존 연결을 확인해 주세요.'
}
const opening = ref(!quiet.value && !route.query.oauth)
const signup = computed(() => joining.value || mode.value === 'signup')
const showPassword = ref(false), showConfirmation = ref(false)
const connecting = ref(false), verified = ref(false)
const locked = computed(() => busy.value || verified.value)
let active = true, introTimer: number, successTimer: number

function reveal() {
  opening.value = false
  window.clearTimeout(introTimer)
  window.removeEventListener('keydown', reveal, true)
  window.removeEventListener('pointerdown', reveal, true)
}
onMounted(() => {
  if (opening.value) {
    introTimer = window.setTimeout(reveal, 1500)
    window.addEventListener('keydown', reveal, true)
    window.addEventListener('pointerdown', reveal, true)
  }
  void checkProvider()
})
onBeforeUnmount(() => {
  active = false
  reveal()
  window.clearTimeout(successTimer)
})

// Only after server authentication & session restoration. Never await a CSS event.
function confirmAccount(continueTo?: () => void) {
  if (!active) return
  reveal()
  verified.value = true
  successTimer = window.setTimeout(() => {
    verified.value = false
    continueTo?.()
  }, quiet.value ? 0 : 360)
}

// The outgoing form exists for its brief fade only, before Vue unmounts it.
let followFocus = false
function retire(form: Element) {
  followFocus = !!form.querySelector(':focus-visible')
  form.setAttribute('inert', '')
  form.querySelectorAll('input,button').forEach(el => el.setAttribute('disabled', ''))
}
function enterForm(form: Element) {
  if (followFocus && document.activeElement === document.body) {
    form.querySelector('input')?.focus()
  }
  followFocus = false
}
async function checkProvider(){
  error.value=""
  const result=String(route.query.oauth||'')
  if(result) busy.value=true
  try {
    const status=await api<{enabled:boolean,pending:boolean,days:number}>('/auth/kakao/status')
    enabled.value=status.enabled;days.value=status.days
    if(!active)return
    if(result==='ok'||result==='linked'){
      await store.init()
      if(!store.me)throw Error(failures.expired)
      announce();confirmAccount(finish);return
    }
    if(result==='join'&&status.pending)joining.value=true
    else if(result){error.value=failures[result]||failures.expired;await router.replace({path:'/auth',query:{next:route.query.next}})}
  }catch(e){error.value=errorText(e)}
  finally{if(result)busy.value=false}
}
async function kakao(){
  if(locked.value || !enabled.value)return
  connecting.value=true;busy.value=true;error.value=''
  try{
    if(!guestRoom && (store.identity==='offline'||store.catalogStatus==='offline')){
      try{
        await api('/health','GET',undefined,undefined,4500)
        void store.loadCatalog(true)
      }catch{
        connecting.value=false;busy.value=false
        error.value='회원 서버의 응답이 없어요. 0km 실행 후 다시 로그인해 주세요.'
        return
      }
    }
    const {url}=await api<{url:string}>('/auth/kakao/start','POST',{remember:remember.value,next:route.query.next})
    if(!guestRoom)try{
      const next=String(route.query.next||'')
      if(atlasPath.test(next))sessionStorage.setItem(returnKey,Date.now()+'|'+next)
      else sessionStorage.removeItem(returnKey)
    }catch{/* use the server-approved destination */}
    if(active)location.assign(url)
  }catch(e){connecting.value=false;busy.value=false;error.value=errorText(e)}
}
function change(next: typeof mode.value) {
  reveal();
  showPassword.value = showConfirmation.value = false;
  mode.value = next;
  password.value = confirmation.value = '';
  error.value = notice.value = found.value = code.value = issued.value = '';
}
function finish() {
  issued.value = '';
  if (mode.value === 'reset') {
    change('login');
    notice.value = '비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.';
    return;
  }
  if (mode.value === 'issue' && !route.query.next) {
    router.replace('/mypage');
    return;
  }
  const next = String(route.query.next ?? (mode.value==='signup'?'/avatar':'/'));
  router.replace(destination(next.startsWith('/') && !next.startsWith('//') ? next : '/'));
}
async function issueCode() {
  issued.value = (await api<{code:string}>('/auth/recovery/issue', 'POST', {password:password.value})).code;
  password.value = '';
}
async function submit() {
  if (locked.value || issued.value) return;
  busy.value = true;
  error.value = notice.value = '';
  try {
    if(joining.value){
      const result=await api<{next:string}>('/auth/kakao/finish','POST',{nickname:nickname.value,terms:terms.value})
      await refreshCsrf();await store.init()
      if(!store.me)throw Error(failures.expired)
      announce();confirmAccount(() => router.replace(destination(result.next)));return
    }
    if (mode.value === 'find') {
      found.value = (await api<{email:string}>('/auth/recovery/email', 'POST', {code:code.value})).email;
      email.value = found.value;
      return;
    }
    if (mode.value === 'reset') {
      if (password.value !== confirmation.value) throw Error('새 비밀번호가 일치하지 않습니다.');
      issued.value = (await api<{code:string}>('/auth/recovery/reset', 'POST', {
        code:code.value, email:email.value, password:password.value,
      })).code;
      password.value = confirmation.value = code.value = '';
      store.clearAccount();
      await refreshCsrf();
      announce();
      return;
    }
    if (mode.value === 'issue') {
      await issueCode();
      return;
    }
    if (mode.value === 'signup' && password.value !== confirmation.value) throw Error('비밀번호가 일치하지 않습니다.');
    await store.auth(mode.value, {
      email: email.value,
      remember:remember.value,
      password: password.value,
      ...(mode.value === 'signup' ? { nickname: nickname.value } : {}),
    });
    announce();
    if (mode.value === 'signup') {
      try {
        await issueCode();
        confirmAccount();
      } catch (e) {
        change('issue');
        notice.value = '가입했습니다. 복구 코드 발급을 다시 시도해 주세요.';
        throw e;
      }
      return;
    }
    confirmAccount(finish);
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="access" @focusin="reveal">
    <div class="access-shell" :class="{ opening: opening && !quiet, swapped: signup }">
      <div class="access-glass" aria-hidden="true"></div>
      <aside class="access-guide" aria-label="0km">
        <span class="wordmark"><Orbit :size="31"/><b>0km</b></span>
        <strong>몸은 여기,<br>몰입은 저 멀리.</strong>
        <ul>
          <li><Compass/>공간 탐색</li>
          <li><Plane/>함께 비행</li>
          <li><BookOpen/>나의 기록</li>
        </ul>
      </aside>
      <Transition name="access-exchange" mode="out-in" @before-leave="retire" @after-enter="enterForm">
        <form :key="signup ? 'join' : 'enter'" class="form-card" :class="{ first: signup }"
            :aria-busy="busy" @submit.prevent="submit">
          <p v-if="guestRoom">초대받은 비행으로 돌아갑니다. 이 초대로 가입한 계정 또는 방장이 외부 로그인을 허용한 계정으로 로그인하세요.</p>
          <RecoveryCode v-if="issued" :code="issued" @done="finish" />
          <template v-else-if="joining">
            <h1>처음 오셨네요</h1>
            <p>이미 0km 계정이 있다면 이메일로 로그인하고 마이페이지에서 카카오를 연결하세요. 새로 가입하면 별도 계정이 생깁니다.</p>
            <label>닉네임<input v-model.trim="nickname" required minlength="2" maxlength="20" autocomplete="nickname"></label>
            <details open><summary>이용 조건과 개인정보 처리</summary><p>본인 계정으로 참여하고 다른 사람의 기록과 개인정보를 보호해 주세요. 로그인과 기록 연결을 위해 카카오 회원번호와 동의 시각을 계정에 저장합니다. 닉네임은 다른 참가자에게 표시됩니다. 동의하지 않으면 간편 가입을 진행할 수 없습니다.</p></details>
            <label class="check"><input type="checkbox" v-model="terms" required>위 조건과 정보 저장에 동의합니다 (필수)</label>
            <p v-if="error" role="alert">{{error}}</p>
            <button class="btn dark" :disabled="locked||!terms">{{ busy ? '연결 중…' : '가입하고 계속하기' }}</button>
            <button type="button" class="link-button" :disabled="locked" @click="joining=false;router.replace({path:'/auth',query:{next:route.query.next}})">기존 계정으로 로그인</button>
          </template>
          <template v-else-if="mode === 'find' || mode === 'reset' || mode === 'issue'">
            <h1>{{ mode === 'find' ? '아이디 찾기' : mode === 'reset' ? '비밀번호 재설정' : '복구 코드 발급' }}</h1>
            <p v-if="mode === 'issue'">현재 비밀번호를 확인하고 새 코드를 발급합니다. 이전 코드는 만료됩니다.</p>
            <p v-else>가입할 때 또는 마이페이지에서 저장한 복구 코드를 입력하세요.</p>
            <p v-if="notice" role="status">{{ notice }}</p>
            <template v-if="found">
              <p role="status">가입 아이디는 <strong>{{ found }}</strong>입니다.</p>
              <button class="btn dark" type="button" @click="change('login')">로그인하기</button>
              <button class="link-button" type="button" @click="found = ''; mode = 'reset'">비밀번호 재설정</button>
            </template>
            <template v-else>
              <label v-if="mode === 'reset'">가입 이메일<input v-model.trim="email" type="email" autocomplete="username" required /></label>
              <label v-if="mode !== 'issue'">복구 코드<input v-model.trim="code" type="password" autocomplete="off" maxlength="80" required /></label>
              <label v-if="mode !== 'find'">{{ mode === 'reset' ? '새 비밀번호' : '현재 비밀번호' }}
                <input v-model="password" type="password" :minlength="mode === 'reset' ? 8 : 1" maxlength="128" :autocomplete="mode === 'reset' ? 'new-password' : 'current-password'" required />
              </label>
              <label v-if="mode === 'reset'">새 비밀번호 확인<input v-model="confirmation" type="password" autocomplete="new-password" required /></label>
              <p v-if="mode === 'reset'">8~128자로 입력하세요. 변경하면 모든 기기에서 로그아웃되고 새 복구 코드가 발급됩니다.</p>
              <p v-if="error" role="alert" class="notice">{{ error }}</p>
              <button class="btn dark" :disabled="busy">{{ mode === 'find' ? '아이디 확인' : mode === 'reset' ? '비밀번호 변경' : '새 코드 발급' }}</button>
              <button type="button" class="link-button" :disabled="busy" @click="mode === 'issue' ? finish() : change('login')">{{ mode === 'issue' ? '돌아가기' : '로그인으로 돌아가기' }}</button>
            </template>
          </template>
          <template v-else>
            <header>
              <h1>{{ signup ? '회원가입' : '로그인' }}</h1>
              <p v-if="notice" role="status">{{ notice }}</p>
            </header>
            <div class="access-fields">
              <label v-if="signup">닉네임
                <input v-model.trim="nickname" required minlength="2" maxlength="20"
                       autocomplete="nickname" :readonly="locked" placeholder="2~20자" />
              </label>
              <label>이메일
                <input v-model.trim="email" type="email" required autocomplete="username"
                       placeholder="name@example.com" :readonly="locked" maxlength="254" />
              </label>
              <div class="access-secret">
                <label>비밀번호
                  <input v-model="password" :readonly="locked" :type="showPassword ? 'text' : 'password'"
                         :minlength="signup ? 8 : 1" maxlength="128"
                         :placeholder="signup ? '8~128자' : '비밀번호를 입력하세요'"
                         :autocomplete="signup ? 'new-password' : 'current-password'" required />
                </label>
                <button type="button" :aria-label="showPassword ? '비밀번호 숨기기' : '비밀번호 표시'"
                        @click="showPassword = !showPassword">
                  <EyeOff v-if="showPassword"/><Eye v-else/>
                </button>
              </div>
              <div v-if="signup" class="access-secret">
                <label>비밀번호 확인
                  <input v-model="confirmation" :readonly="locked" :type="showConfirmation ? 'text' : 'password'"
                         autocomplete="new-password" placeholder="한 번 더 입력하세요" maxlength="128" required />
                </label>
                <button type="button" :aria-label="showConfirmation ? '확인 비밀번호 숨기기' : '확인 비밀번호 표시'"
                        @click="showConfirmation = !showConfirmation">
                  <EyeOff v-if="showConfirmation"/><Eye v-else/>
                </button>
              </div>
            </div>
            <div class="access-options">
              <label class="check"><input type="checkbox" v-model="remember" :disabled="locked">로그인 상태 유지</label>
              <small>최대 {{days}}일 · 공용 기기에서는 선택하지 마세요.</small>
            </div>
            <p v-if="error" role="alert" class="notice">{{ error }}</p>
            <div class="access-actions">
              <button class="btn dark" :disabled="locked">
                {{ busy && !connecting ? '연결 중…' : signup ? '가입하기' : '로그인' }}
                <LoaderCircle v-if="busy && !connecting" class="access-spinner" :size="17"/>
                <ArrowRight v-else :size="17"/>
              </button>
              <button type="button" class="kakao" :disabled="locked || !enabled" @click="kakao">
                <LoaderCircle v-if="connecting" class="access-spinner" :size="20"/>
                <svg v-else viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 2C5.95 2 1 5.88 1 10.66c0 3.06 2.06 5.76 5.17 7.3l-1.3 4.56c-.08.32.27.51.52.34l5.4-3.59 1.21.06c6.07 0 11-3.89 11-8.67S18.07 2 12 2Z"/></svg>
                {{ connecting ? '카카오에 연결 중…' : '카카오로 로그인' }}
              </button>
              <button type="button" v-if="enabled===undefined && error" @click="checkProvider" :disabled="locked">
                인증 서버 다시 연결
              </button>
              <small v-if="enabled===false">이 서버에서 카카오 로그인을 준비 중입니다. 이메일로 이용할 수 있어요.</small>
            </div>
            <div class="recovery-links">
              <template v-if="!signup && !guestRoom">
                <button type="button" :disabled="locked" @click="change('find')">아이디 찾기</button>
                <button type="button" :disabled="locked" @click="change('reset')">비밀번호 찾기</button>
              </template>
              <button class="link-button" type="button" :disabled="locked"
                      @click="change(signup ? 'login' : 'signup')">
                {{ signup ? '이미 계정이 있으신가요? 로그인' : '회원가입' }}
              </button>
            </div>
          </template>
        </form>
      </Transition>
      <span v-if="verified" class="access-confirm" role="status" aria-label="인증 완료"><Check :size="30"/></span>
    </div>
  </section>
</template>
<style src="./access.css"></style>
