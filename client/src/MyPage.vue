<script setup lang="ts">
import {visible} from './social'
async function shareActivity(e:Event){
  const field=e.target as HTMLInputElement
  field.disabled=true
  try{visible.value=(await api<{visible:boolean}>('/me/presence','POST',{visible:field.checked})).visible}
  catch{field.checked=visible.value;window.alert('공개 설정을 저장하지 못했어요. 다시 시도해 주세요.')}
  finally{field.disabled=false}
}
import MateConnection from "./MateConnection.vue";
import { reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ChevronRight, CircleUserRound, LogOut, Plane, Settings2, Shirt, Tickets } from 'lucide-vue-next'
import { useStudio } from './store'
import { api, errorText } from './api'
import type { Member } from './types'
import { dateText, path, phaseText, type Party } from './studyFlights'
import { lookPreferences as look, saveLookPreferences, selectLookOwner } from './look'

import AvatarPreview from './AvatarPreview.vue'
import AccountLink from './AccountLink.vue'
import type { Wardrobe } from './wardrobe'
const lookPreview=ref<Wardrobe>()
type Booking = Pick<Party, 'id' | 'name' | 'zone' | 'departure' | 'phase'> & { origin:string; airport:string; seat?:string }
type Active = {
  journey?: { seatId?:string; routeSnapshot?: {origin:string; arrivalAirport:string} }
  draft?: { confirmedSeatId?:string; ticketId?:string }
}
const store = useStudio(), router = useRouter()
const profile = reactive({nickname:'',bio:'',avatar:'sand',shareState:true,shareFollows:true})
const flights = ref<Booking[]>([]), active = ref<Active>({})
const loading = ref(true), saving = ref(false), saved = ref(false)
const error = ref(''), accountError = ref('')
let generation = 0
async function bookings() {
  const seq = ++generation
  loading.value = true
  error.value = ''
  try {
    const [list, state] = await Promise.all([api<Booking[]>('/study-flights'), api<Active>('/me/active-state')])
    if (seq === generation) { flights.value = list; active.value = state }
  } catch (e) {
    if (seq === generation) error.value = errorText(e)
  } finally {
    if (seq === generation) loading.value = false
  }
}
watch([() => store.me?.id, () => store.identity], () => {
  const user = store.me
  if (!user) {
    if (store.identity === 'ready') void router.replace({path:'/auth',query:{next:'/mypage'}})
    return
  }
  selectLookOwner(user.id)
  void api<Wardrobe>('/me/wardrobe').then(v=>{if(store.me?.id===user.id)lookPreview.value=v}).catch(()=>{})
  Object.assign(profile,{nickname:user.nickname, bio:user.bio ?? '', avatar:user.avatar ?? 'sand',
    shareState:user.shareState ?? true, shareFollows:user.shareFollows ?? true})
  void bookings()
}, { immediate:true })
async function save() {
  if (saving.value || !store.me) return
  saving.value = true
  accountError.value = ''
  try {
    const updated = await api<Partial<Member>>('/me/profile','PATCH',{...profile})
    if (store.me) store.me = {...store.me,...updated}
    saved.value = true
  } catch (e) { accountError.value = errorText(e) }
  finally { saving.value = false }
}
async function logout() {
  try { await store.logout(); await router.replace('/') }
  catch (e) { accountError.value = errorText(e) }
}
</script>
<template>
  <section class="wrap subpage account-page">
    <div class="page-head">
      <span class="eyebrow"><CircleUserRound :size="16"/> MY ATLAS</span>
      <h1>마이페이지</h1>
    </div>
    <template v-if="store.me">
      <div class="account-grid">
        <aside>
          <div class="identity">
            <div v-if="lookPreview" style="position:relative;height:250px;border-radius:20px;overflow:hidden"><AvatarPreview :outfit="lookPreview.outfit" motion="Idle"/></div>
            <CircleUserRound v-else :size="34" :stroke-width="1.3"/>
            <h2>{{store.me.nickname}}</h2>
            <p>{{store.me.email}}</p>
            <RouterLink to="/avatar-studio"><Shirt :size="20"/>내 캐릭터 꾸미기 <ArrowRight :size="18"/></RouterLink>
            <RouterLink to="/journal"><Tickets :size="20"/>공부와 여행 기록 <ArrowRight :size="18"/></RouterLink>
          </div>
          <MateConnection/>
          <form class="surface" @submit.prevent="save" @input="saved=false">
            <h2>프로필</h2>
            <label>닉네임<input v-model.trim="profile.nickname" required minlength="2" maxlength="20"/></label>
            <label>소개<textarea v-model.trim="profile.bio" maxlength="200" rows="3"></textarea></label>
            <label>프로필 색상<select v-model="profile.avatar">
              <option value="sand">모래색</option><option value="sage">세이지</option>
              <option value="ink">먹색</option><option value="clay">점토색</option>
            </select></label>
            <label class="check"><input type="checkbox" :checked="visible" @change="shareActivity"/>여행 친구에게 접속·활동 상태 공개</label>
            <label class="check"><input type="checkbox" v-model="profile.shareState"/>집중 상태 공개</label>
            <label class="check"><input type="checkbox" v-model="profile.shareFollows"/>팔로우 목록 공개</label>
            <button class="btn dark" :disabled="saving">{{saving ? '저장 중…' : '변경 저장'}}</button>
            <p v-if="saved" role="status">프로필을 저장했습니다.</p>
            <p v-if="accountError" role="alert">{{accountError}}</p>
            <div class="security">
              <RouterLink v-if="store.me?.email" to="/auth?recover=issue">계정 복구 코드 발급</RouterLink>
              <RouterLink v-if="store.me.canAdmin || store.me.role === 'ADMIN'" to="/admin">원천 데이터 관리</RouterLink>
              <button type="button" @click="logout"><LogOut :size="16"/>로그아웃</button>
            </div>
          </form>
          <AccountLink/>
        </aside>
        <div class="account-main">
          <section class="surface">
            <h2><Tickets :size="22"/>내 예약과 탑승권</h2>
            <p v-if="loading" role="status">탑승권을 확인하고 있어요.</p>
            <template v-else-if="error"><p role="alert">{{error}}</p><button class="btn outline" @click="bookings">다시 불러오기</button></template>
            <template v-else>
              <RouterLink v-if="active.journey || active.draft" class="booking" to="/flight">
                <div><small>{{active.journey ? '진행 중인 비행' : active.draft?.ticketId ? '발급한 탑승권' : '준비 중인 여행'}}</small>
                  <strong v-if="active.journey?.routeSnapshot">{{active.journey.routeSnapshot.origin}} → {{active.journey.routeSnapshot.arrivalAirport}}</strong>
                  <strong v-else>여행 이어가기</strong>
                  <span>{{active.journey?.seatId || active.draft?.confirmedSeatId || '좌석을 선택해 주세요'}}</span>
                </div><ChevronRight :size="19"/>
              </RouterLink>
              <RouterLink v-for="f in flights" :key="f.id" :to="{path:path(f.id),query:{action:'enter'}}" class="booking">
                <div><small>{{phaseText[f.phase]}} · {{f.origin}} → {{f.airport}}<template v-if="f.seat"> · {{f.seat}}</template></small>
                  <strong>{{f.name}}</strong><span>{{dateText(f.departure,f.zone)}}</span></div><ChevronRight :size="19"/>
              </RouterLink>
              <p v-if="!flights.length && !active.journey && !active.draft">아직 예약한 비행이 없어요. 노선을 고르거나 친구와 함께 출발할 방을 만들어 보세요.</p>
            </template>
            <div class="actions">
              <RouterLink class="btn dark" to="/study-flights">함께 떠나는 공부 <ArrowRight :size="16"/></RouterLink>
              <RouterLink class="btn outline" to="/flight"><Plane :size="16"/>노선 보기</RouterLink>
            </div>
          </section>
          <section class="surface preferences">
            <h2><Settings2 :size="22"/>환경 설정</h2>
            <p>시선 설정은 이 기기에 자동으로 저장됩니다.</p>
            <label class="check"><input v-model="look.invertX" type="checkbox" @change="saveLookPreferences"/>시선 좌우 반전</label>
            <label class="check"><input v-model="look.invertY" type="checkbox" @change="saveLookPreferences"/>시선 상하 반전</label>
            <label>마우스 감도 · {{look.sensitivity.toFixed(1)}}×
              <input type="range" min=".4" max="2" step=".1" v-model.number="look.sensitivity" @input="saveLookPreferences"/>
            </label>
          </section>
        </div>
      </div>
    </template>
    <div v-else-if="store.identity==='offline'" role="alert">계정에 연결할 수 없습니다. <button class="btn outline" @click="store.init()">다시 연결</button></div>
    <p v-else role="status">계정을 확인하고 있어요.</p>
  </section>
</template>
<style scoped>
.account-page {max-width:1120px}
.account-grid {display:grid; grid-template-columns:minmax(280px,.78fr) minmax(0,1.22fr);gap:clamp(20px,3vw,38px);align-items:start}
aside,.account-main {display:grid;gap:22px;min-width:0}
.surface,.identity {padding:clamp(22px,2.6vw,36px);margin:0;min-width:0}
.identity {color:var(--cloud);background:linear-gradient(140deg,#232329f5,#47424af2);border-radius:var(--atlas-radius);overflow-wrap:anywhere}
.identity h2 {font-size:28px; margin:16px 0 4px}
.identity p {color:var(--cloud);font-size:14px;margin:0 0 24px}
.identity a {display:flex;align-items:center;gap:10px;border-top:1px solid #ffffff44;padding-top:18px;min-height:48px}
.identity a svg:last-child {margin-left:auto}
.surface h2 {display:flex;align-items:center;gap:10px;font-size:22px;margin-bottom:20px}
.surface label {display:grid;gap:8px;margin:16px 0;font-size:15px}
.surface .check {display:flex;align-items:center;min-height:40px;margin:0}
input[type=checkbox] {width:18px;height:18px}
input {accent-color:var(--forest)}
input[type=range] {width:100%;min-height:36px;padding:0}
form .btn {margin-top:16px;width:100%}
.security,.actions {display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;margin-top:20px}
.security :is(button,a) {display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0;font-size:14px}
.booking {display:flex;justify-content:space-between;align-items:center;gap:16px;border-top:1px solid var(--border);padding:19px 0}
.booking div {display:grid;gap:6px;min-width:0;overflow-wrap:anywhere}
.booking strong {font-size:20px}
.booking span {font-size:14px;color:var(--muted)}
.booking small {color:var(--copper);font-weight:600}
.booking:hover strong,.security :is(a,button):hover {text-decoration:underline;text-underline-offset:4px}
@media(max-width:720px) {
  .account-grid {display:flex;flex-direction:column;align-items:stretch;gap:18px}
  aside,.account-main {display:contents}
  form {order:3}
  .preferences {order:4}
}
</style>
