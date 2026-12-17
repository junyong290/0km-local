import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import { guestRoom, guestPath, privateBeta } from './guest'
import { preloadCover } from './coverImages'
import App from './App.vue'
import Landing from './Landing.vue'
import './studio.css'
import './premium.css'
import './atlas.css'
import './glass.css'
import './brand.css'
import './appearance.css'
import './edition.css'
import './surfaces.css'
import './theme-transition.css'
// Retire only the former appearance preference. Keep audio, controls and journeys.
try { localStorage.removeItem('0km-hud') } catch {}
const router = createRouter({
  history: createWebHashHistory(),
  // Replacing the ticket query on the fixed flight stage must not force
  // synchronous layout of the newly mounted video and HUD via scrollTo.
  scrollBehavior: (to, from, saved) => {
    if (!saved && to.path === '/flight' && from.path === to.path &&
        from.query.view === 'ticket' && !to.query.view &&
        document.querySelector('.journey-studio.flight-edge')) return false
    return saved ?? { top: 0 }
  },
  routes: [
    { path: '/', component: Landing },
    { path: '/mate', component: () => import('./Mate.vue') },
    { path: '/explore', component: () => import('./Explore.vue') },
    { path: '/spaces/:slug', component: () => import('./Space.vue') },
    { path: '/rooms/:slug', component: () => import('./Room.vue') },
    { path: '/auth', component: () => import('./Account.vue') },
    { path: '/admin', component: () => import('./Admin.vue') },
    { path: '/landmarks', component: () => import('./Landmarks.vue') },
    { path: '/members/:id', component: () => import('./Member.vue') },
    { path: '/flight', component: () => import('./Flight.vue') },
    { path: '/study-flights/:id?', component: () => import('./StudyFlight.vue') },
    { path: '/community', component: () => import('./Community.vue') },
    { path: '/journal', component: () => import('./Journal.vue') },
    { path: '/mypage', component: () => import('./MyPage.vue') },
    { path: '/flight-summary/:id', component: () => import('./FlightSummary.vue') },
    { path: '/avatar', redirect: '/avatar-studio' },
    { path: '/avatar-studio', component: () => import('./Wardrobe.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
if(privateBeta)router.beforeEach(to=>to.path==='/admin'?'/':true)
if(guestRoom)router.beforeEach(to=>{
  if(to.path===guestPath || to.path==='/auth')return true
  if(to.path==='/flight' && (!to.query.party || to.query.party===guestRoom))return true
  return guestPath
})
router.beforeEach(to => {
  if (!to.query.party && !to.query.view) preloadCover(to.path)
})
// Reload other tabs when the identity changes, so private state cannot carry over.
window.addEventListener('storage', event => {
  if (event.key === 'studio.account.change') location.reload()
})
createApp(App).use(createPinia()).use(router).mount('#app')
