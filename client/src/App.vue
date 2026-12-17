<script setup lang="ts">
import { shallowRef, computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { startMateSync } from './mateSync';
import { Mail, Shirt, Menu, X } from 'lucide-vue-next';
import { Compass, Plane, MessagesSquare, BookOpen, UserRound, Orbit } from 'lucide-vue-next';
import { useRoute, useRouter } from 'vue-router';
import { useStudio } from './store';
import {guestRoom,guestPath} from './guest';
import { still,setStill } from './motion';
import TravelHub from './TravelHub.vue'
import './social.css'
import ThemeSwitch from './ThemeSwitch.vue';
import StudyOwner from './StudyOwner.vue'
import StudyAlerts from './StudyAlerts.vue';
const betaEntry=!!document.querySelector('meta[name="beta-entry"]')
const store = useStudio(),
  route = useRoute();
const suspended=ref(false)
const stopMate = startMateSync(store);
onBeforeUnmount(stopMate);
const nav = [
  { to: '/explore', label: '공간 탐색', icon: Compass },
  { to: '/flight', label: '비행', icon: Plane },
  { to: '/community', label: '커뮤니티', icon: MessagesSquare },
  { to: '/journal', label: '내 기록', icon: BookOpen },
  { to: '/avatar-studio', label: '아바타 스튜디오', icon: Shirt },
  { to: '/mate', label: '0km MATE', icon: Mail },
];
// Keep a live scene mounted only on the short trip through account or wardrobe.
const router=useRouter()
const held=shallowRef(router.currentRoute.value)
watch(router.currentRoute, next=>{
  if ((['/mypage','/avatar-studio'].includes(next.path)||next.path==='/community'&&!!next.query.post) &&
      ((held.value.path==='/flight' && store.journey) || held.value.path.startsWith('/rooms/'))) return
  held.value=next
})
const overlay=computed(()=>route.fullPath!==held.value.fullPath)
const compact = ref(false);
function sizeHeader() {
  if (window.scrollY > 72) compact.value = true;
  else if (window.scrollY < 24) compact.value = false;
}
function reconnect() {
  if(document.hidden)return
  if(store.identity==='offline')void store.init()
  else void store.loadCatalog(true)
}
onMounted(() => {
  window.addEventListener('online',reconnect)
  document.addEventListener('visibilitychange',reconnect)
  void store.init();
  sizeHeader();
  window.addEventListener('scroll', sizeHeader, { passive: true });
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll',sizeHeader)
  window.removeEventListener('online',reconnect)
  document.removeEventListener('visibilitychange',reconnect)
})
const open = ref(false),
  toggle = ref<HTMLButtonElement>();
watch(
  () => route.fullPath,
  () => (open.value = false),
);
function closeOutside(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) open.value = false;
}
</script>
<template>
  <a class="skip" href="#content" @click.prevent="$el.ownerDocument.getElementById('content')?.focus()">본문으로 이동</a>
  <header v-if="guestRoom" class="topbar guest-header">
    <div class="topinner"><a :href="betaEntry?'/beta':'/#'+guestPath" class="wordmark" aria-label="0km 홈페이지 체험"><Orbit :size="27"/><b>0km</b></a>
      <RouterLink :to="guestPath">초대받은 비행</RouterLink>
      <a v-if="betaEntry" href="/beta">전체 체험</a>
      <ThemeSwitch/>
      <button v-if="store.me" @click="store.logout().then(()=>router.replace({path:'/auth',query:{next:route.fullPath}}))">로그아웃</button>
    </div>
  </header>
  <header v-else-if="!route.path.startsWith('/rooms/')" class="topbar"
    :class="{ compact, 'at-home': route.path === '/', 'menu-open': open }">
    <div
      class="topinner"
      @keydown.esc="
        open = false;
        toggle?.focus();
      "
      @focusout="closeOutside"
    >
      <RouterLink to="/" class="wordmark" aria-label="0km 홈"
        ><Orbit :size="27" :stroke-width="1.5" /><b>0km</b><i></i
        ><small>STUDY ATLAS</small></RouterLink
      >
      <button
        ref="toggle"
        class="nav-toggle"
        aria-controls="primary-nav"
        :aria-expanded="open"
        :aria-label="open ? '메뉴 닫기' : '메뉴 열기'"
        @click="open = !open"
      >
        <component :is="open ? X : Menu" :size="21" />
      </button>
      <nav
        id="primary-nav"
        class="mainnav"
        :class="{ open }"
        aria-label="주 메뉴"
        @click="open = false"
      >
        <RouterLink
          v-for="n in nav"
          :key="n.to"
          :to="n.to"
          :class="{
            active:
              n.to === '/explore'
                ? route.path === '/explore' || route.path.startsWith('/spaces/')
                : route.path === n.to || (n.to === '/flight' && route.path.startsWith('/study-flights')),
          }"
          ><component :is="n.icon" :size="18" /><span>{{ n.label }}</span></RouterLink
        >
      </nav>
      <div class="sky-tools">
      <ThemeSwitch/>
      <div id="travel-tools"></div>
      <RouterLink
        class="account-link"
        to="/mypage"
        :class="{ active: route.path === '/mypage' }"
        aria-label="마이페이지"><UserRound :size="17" /><span>마이페이지</span></RouterLink
      >
      </div>
    </div>
  </header>
  <TravelHub v-if="store.me&&!guestRoom" :key="store.me.id" :uid="store.me.id" :header="!route.path.startsWith('/rooms/')"/>
  <StudyAlerts v-if="!guestRoom" />
  <StudyOwner v-if="store.me" :key="store.me.id" @block="suspended=$event"/>
  <main v-if="!store.me||!suspended" id="content" tabindex="-1">
    <div :inert="overlay" :style="{display:overlay?'none':'contents'}">
      <RouterView :route="held" :key="held.path + String(held.query.party || '')"/>
    </div>
    <RouterView v-if="overlay"/>
  </main>
  <!-- Do not paint the footer at the top during the first lazy route import. -->
  <footer v-if="route.matched.length && !route.path.startsWith('/rooms/')" class="footer">
    <span class="footer-brand">0km</span><span>STUDY ATLAS</span><label class="motion-pref"><input type="checkbox" :checked="still" @change="setStill(($event.target as HTMLInputElement).checked)">동작 줄이기</label><small>© 0km Studio</small>
  </footer>
</template>

<style>
.topinner .mainnav a { white-space:nowrap }
@media (min-width:801px) and (max-width:1120px){
  .topinner .mainnav{gap:6px}
  .topinner .mainnav a{padding-inline:4px;font-size:13px}
  .topinner .wordmark :is(i,small){display:none}
}
@media (max-width: 980px) {
  .topinner .wordmark :is(i, small) {
    display: none;
  }
}
@media (max-width: 800px) {
  .topbar .topinner {
    height: 64px;
    grid-template-columns: auto minmax(0, 1fr) 44px;
    gap: 10px;
    padding-block: 0;
  }
  .topinner .account-link {
    grid-column: 2;
    grid-row: 1;
  }
  .topinner .nav-toggle {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 1px solid var(--border);
    border-radius: 50%;
    background: transparent;
    grid-column: 3;
    grid-row: 1;
  }
  .topinner .mainnav {
    display: none;
    position: absolute;
    inset: 100% 0 auto;
    padding: 10px 20px 18px;
    gap: 4px;
    background: var(--paper);
    box-shadow: 0 12px 24px #2323291a;
  }
  .topinner .mainnav.open {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .mainnav a {
    min-height: 46px;
    justify-content: center;
  }
}
@media (prefers-reduced-motion: no-preference) {
  @keyframes studio-reveal {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  #content {
    animation: studio-reveal 180ms ease-out;
  }
}
</style>
