import { defineStore } from 'pinia'
import { guestRoom } from './guest'
import { ref } from 'vue'
import { api, ApiError, refreshCsrf, tabId } from './api'
import type { Member, Membership, Space, Focus, Landmark } from './types'
export const useStudio = defineStore('zerokm-studio', () => {
  const identity = ref<'loading' | 'ready' | 'offline'>('loading')
  const me = ref<Member | null>(null),
    membership = ref<Membership | null>(null),
    focus = ref<Focus | null>(null)
  const spaces = ref<Space[]>([]),
    landmarks = ref<Landmark[]>([]),
    catalogStatus = ref('loading'),
    favorites = ref<string[]>([])
  const journey = ref<Record<string, unknown> | null>(null)
  const focusReceived = ref(Date.now())
  function setFocus(value: Focus | null) {
    focus.value = value
    focusReceived.value = Date.now()
  }
  async function restore() {
    const state = await api<{
      membership: Membership | null
      focus: Focus | null
      journey: Record<string, unknown> | null
    }>('/me/active-state')
    membership.value = state.membership
    setFocus(state.focus)
    journey.value = state.journey
    if (guestRoom) return
    const f = await api<Array<{ type: string; targetId: string }>>('/me/favorites').catch(() => [])
    favorites.value = f.filter((x) => x.type === 'SPACE').map((x) => x.targetId)
  }
  async function loadCatalog() {
    if (guestRoom) return
    catalogStatus.value = 'loading'
    try {
      const [s, l] = await Promise.all([api<Space[]>('/spaces'), api<Landmark[]>('/landmarks')])
      spaces.value = s
      landmarks.value = l
      catalogStatus.value = 'ready'
    } catch {
      catalogStatus.value = 'offline'
    }
  }
  async function init() {
    identity.value = 'loading'
    await Promise.allSettled([
      loadCatalog(),
      (async () => {
        try {
          me.value = await api<Member>('/me')
          identity.value = 'ready'
          if (me.value) await restore()
        } catch (e) {
          if (!me.value) identity.value = e instanceof ApiError && e.status === 401 ? 'ready' : 'offline'
          if (!(e instanceof ApiError) || e.status !== 401) console.info('계정 상태 조회 대기')
        }
      })(),
    ])
  }
  async function auth(type: 'login' | 'signup', body: object) {
    me.value = await api<Member>('/auth/' + type, 'POST', body)
    await refreshCsrf()
    await restore()
  }
  function clearAccount() {
    me.value = null
    membership.value = null
    journey.value = null
    setFocus(null)
    favorites.value = []
  }
  async function logout() {
    await api('/auth/logout', 'POST', {})
    clearAccount()
    localStorage.setItem('studio.account.change', crypto.randomUUID())
    await refreshCsrf()
  }
  function control() {
    const m = membership.value
    if (!m) throw Error('다시 입장해 주세요.')
    return { tabId, controllerVersion: m.controllerVersion, expectedVersion: m.version }
  }
  async function favorite(id: string) {
    const exists = favorites.value.includes(id)
    if (exists) await api('/me/favorites/SPACE/' + id, 'DELETE')
    else await api('/me/favorites', 'POST', { type: 'SPACE', targetId: id })
    favorites.value = exists ? favorites.value.filter((x) => x !== id) : [...favorites.value, id]
  }
  return {
    identity,
    me,
    membership,
    focus,
    focusReceived,
    journey,
    spaces,
    landmarks,
    catalogStatus,
    favorites,
    init,
    loadCatalog,
    auth,
    logout,
    clearAccount,
    restore,
    setFocus,
    control,
    favorite,
  }
})
