<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStudio } from './store';
import { api, errorText, refreshCsrf } from './api';

import RecoveryCode from './RecoveryCode.vue';
import {guestRoom} from './guest'
import { ArrowRight, Orbit } from 'lucide-vue-next';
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
function announce() { localStorage.setItem('studio.account.change', crypto.randomUUID()); }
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
onMounted(checkProvider)
async function checkProvider(){
  error.value=""
  const result=String(route.query.oauth||'')
  try {
    const status=await api<{enabled:boolean,pending:boolean,days:number}>('/auth/kakao/status')
    enabled.value=status.enabled;days.value=status.days
    if(result==='ok'||result==='linked'){
      await store.init()
      if(!store.me)throw Error(failures.expired)
      announce();finish();return
    }
    if(result==='join'&&status.pending)joining.value=true
    else if(result){error.value=failures[result]||failures.expired;await router.replace({path:'/auth',query:{next:route.query.next}})}
  }catch(e){error.value=errorText(e)}
}
async function kakao(){
  busy.value=true;error.value=''
  try{
    if(!guestRoom && (store.identity==='offline'||store.catalogStatus==='offline')){
      try{
        await api('/health','GET',undefined,undefined,4500)
        void store.loadCatalog(true)
      }catch{
        busy.value=false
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
    location.assign(url)
  }catch(e){busy.value=false;error.value=errorText(e)}
}
function change(next: typeof mode.value) {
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
  if (busy.value || issued.value) return;
  busy.value = true;
  error.value = notice.value = '';
  try {
    if(joining.value){
      const result=await api<{next:string}>('/auth/kakao/finish','POST',{nickname:nickname.value,terms:terms.value})
      await refreshCsrf();await store.init()
      if(!store.me)throw Error(failures.expired)
      announce();await router.replace(destination(result.next));return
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
      } catch (e) {
        change('issue');
        notice.value = '가입했습니다. 복구 코드 발급을 다시 시도해 주세요.';
        throw e;
      }
      return;
    }
    finish();
  } catch (e) {
    error.value = errorText(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="wrap centered access">
    <div class="account-art" aria-hidden="true"></div>
    <div class="sky-title" aria-hidden="true"><span>0km　 /　 STUDY AIRWAYS</span><strong>오늘의 집중을<br>시작하세요.</strong></div>
    <form class="form-card" @submit.prevent="submit">
    <p v-if="guestRoom">초대받은 비행으로 돌아갑니다. 이 초대로 가입한 계정 또는 방장이 외부 로그인을 허용한 계정으로 로그인하세요.</p>
      <span class="eyebrow"><Orbit :size="15" /> 0KM ACCOUNT</span>
      <RecoveryCode v-if="issued" :code="issued" @done="finish" />
      <template v-else-if="joining">
        <h1>처음 오셨네요</h1>
        <p>이미 0km 계정이 있다면 이메일로 로그인하고 마이페이지에서 카카오를 연결하세요. 새로 가입하면 별도 계정이 생깁니다.</p>
        <label>닉네임<input v-model.trim="nickname" required minlength="2" maxlength="20" autocomplete="nickname"></label>
        <details open><summary>이용 조건과 개인정보 처리</summary><p>본인 계정으로 참여하고 다른 사람의 기록과 개인정보를 보호해 주세요. 로그인과 기록 연결을 위해 카카오 회원번호와 동의 시각을 계정에 저장합니다. 닉네임은 다른 참가자에게 표시됩니다. 동의하지 않으면 간편 가입을 진행할 수 없습니다.</p></details>
        <label class="check"><input type="checkbox" v-model="terms" required>위 조건과 정보 저장에 동의합니다 (필수)</label>
        <p v-if="error" role="alert">{{error}}</p>
        <button class="btn dark" :disabled="busy||!terms">가입하고 계속하기</button>
        <button type="button" class="link-button" @click="joining=false;router.replace({path:'/auth',query:{next:route.query.next}})">기존 계정으로 로그인</button>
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
      <h1>{{ mode === 'login' ? '로그인' : '회원가입' }}</h1>
      <p v-if="notice" role="status">{{ notice }}</p>
      <label v-if="mode === 'signup'"
        >닉네임<input
          v-model.trim="nickname"
          required
          minlength="2"
          maxlength="20"
          autocomplete="nickname" /></label
      ><label>이메일<input v-model.trim="email" type="email" required autocomplete="username" maxlength="254" /></label
      ><label
        >비밀번호<input
          v-model="password"
          type="password"
          :minlength="mode === 'signup' ? 8 : 1"
          maxlength="128"
          :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'"
          required
      /></label>
      <label v-if="mode === 'signup'">비밀번호 확인
        <input v-model="confirmation" type="password" autocomplete="new-password" maxlength="128" required />
      </label>
      <label class="check"><input type="checkbox" v-model="remember">로그인 상태 유지</label>
      <small>이 기기에서 최대 {{days}}일간 유지됩니다. 공용 기기에서는 선택하지 마세요.</small>
      <p v-if="error" role="alert" class="notice">{{ error }}</p>
      <button class="btn dark" :disabled="busy">
        {{ busy ? '연결 중…' : mode === 'login' ? '로그인' : '가입하기'
        }}<ArrowRight :size="16" /></button
      >
      <button type="button" class="kakao" :disabled="busy||!enabled" @click="kakao">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 2C5.95 2 1 5.88 1 10.66c0 3.06 2.06 5.76 5.17 7.3l-1.3 4.56c-.08.32.27.51.52.34l5.4-3.59 1.21.06c6.07 0 11-3.89 11-8.67S18.07 2 12 2Z"/></svg>카카오로 로그인
      </button>
      <button type="button" v-if="enabled===undefined && error" @click="checkProvider">인증 서버 다시 연결</button>
      <small v-if="enabled===false">이 서버에서 카카오 로그인을 준비 중입니다. 이메일로 이용할 수 있어요.</small>
      <div v-if="mode === 'login'" class="recovery-links">
        <button type="button" :disabled="busy" v-if="!guestRoom" @click="change('find')">아이디 찾기</button>
        <button type="button" :disabled="busy" v-if="!guestRoom" @click="change('reset')">비밀번호 찾기</button>
      </div>
      <button
        class="link-button"
        type="button"
        :disabled="busy"
        @click="change(mode === 'login' ? 'signup' : 'login')"
      >
        {{ mode === 'login' ? '회원가입' : '이미 계정이 있으신가요? 로그인' }}
      </button>
      </template>
    </form>
  </section>
</template>
<style scoped>
.wrap.centered.access{isolation:isolate;display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,440px);gap:32px;margin:28px auto;min-height:calc(100svh - 150px);padding:clamp(24px,5vw,76px);border-radius:28px;background:#232329;overflow:hidden}
.access .account-art{display:block;position:absolute;inset:0;width:100%;height:100%;z-index:-1;background:linear-gradient(100deg,#171924b5,#17192491 31%,transparent 72%),url('/media/cabin-sky.jpg') center/cover;border-radius:0}
.sky-title{color:#fff;text-shadow:0 2px 22px #28202f44;align-self:center}
.sky-title span{font-size:12px;letter-spacing:.19em;font-weight:700;color:#ffe0cb}
.sky-title strong{display:block;margin-top:24px;font-size:clamp(38px,4.6vw,72px);letter-spacing:-.055em;line-height:1.21}
.access .form-card{display:grid;gap:15px;width:100%;grid-column:2;align-self:center;box-sizing:border-box;padding:clamp(23px,3vw,40px);color:#232329;background:rgba(243,240,234,.91)!important;border:1px solid #ffffffbd;border-radius:26px;box-shadow:inset 0 1px 0 #fff,0 18px 64px #1d13243d;backdrop-filter:blur(22px) saturate(1.12)}
.access .form-card h1{font-size:clamp(29px,4vw,40px);margin:0 0 5px}
.access .form-card input:not([type=checkbox]){background:var(--field);color:var(--field-ink);width:100%;min-height:46px;font-size:16px;transition:var(--theme-paint,box-shadow .18s)}
.access input:focus-visible,.access button:focus-visible{outline:2px solid #232329;outline-offset:2px;box-shadow:0 0 0 5px #ffb08a}
.access .form-card .btn.dark{background:#232329!important;color:#fff!important;min-height:48px;border-radius:12px}
.access .form-card small,.access .form-card p{margin:0;color:var(--muted)}
.access .form-card [role=alert]{color:var(--error-ink)}
@media(max-width:760px){.wrap.centered.access{display:block;padding:32px 15px;margin:12px auto;min-height:0}.access .form-card{max-width:450px;margin:auto}.sky-title{max-width:450px;margin:0 auto 19px}.sky-title strong{display:none}}
.access .check{display:flex;align-items:center;gap:9px;cursor:pointer;margin:0}
.access .check input{width:19px;height:19px;padding:0;margin:0;accent-color:var(--control);flex:none}
.access small{font-size:12px;line-height:1.6}
.access .kakao{position:relative;display:flex;align-items:center;justify-content:center;background:#fee500!important;color:rgba(0,0,0,.85)!important;width:100%;min-height:48px;border:0;border-radius:12px;font-weight:600;font-size:16px;box-shadow:none;backdrop-filter:none}
.kakao svg{position:absolute;left:18px;fill:#000}
.access .kakao:disabled{opacity:1;filter:saturate(.48);cursor:not-allowed;border:1px dashed #605019}
@media(max-width:760px){.access .account-art{background-image:linear-gradient(#171924b8,transparent 33%),url('/media/cabin-sky.jpg')}}
.access details{line-height:1.7;font-size:14px}
.recovery-links { display: flex; justify-content: center; gap: 20px; }
.recovery-links button { width: auto; padding: 10px 0; background: transparent; color: var(--graphite); border: 0; text-decoration: underline; text-underline-offset: 4px; }
strong { overflow-wrap: anywhere; }
</style>
