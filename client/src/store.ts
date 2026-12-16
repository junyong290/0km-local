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
    landmarkStatus = ref('loading'),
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
  // Publish each feed independently, including during reconnection. A stalled
  // provenance/catalog query must never prevent a working space from opening.
  const pending = new Map<string, Promise<void>>()
  function feed<T>(path:string, status:{value:string}, accept:(rows:T[])=>void) {
    const existing = pending.get(path)
    if (existing) return existing
    status.value = 'loading'
    const task = api<T[]>(path, 'GET', undefined, undefined, 6000).then(rows => {
      if (!Array.isArray(rows)) throw Error()
      accept(rows)
      status.value = 'ready'
    }).catch(() => {status.value = 'offline'}).finally(() => pending.delete(path))
    pending.set(path,task)
    return task
  }
  function loadSpaces() {
    if (!guestRoom) return feed<Space>('/spaces',catalogStatus,rows => spaces.value=rows)
  }
  async function loadCatalog(retryOnly = false) {
    if (guestRoom) return
    await Promise.all([
      (!retryOnly || catalogStatus.value !== 'ready') && loadSpaces(),
      (!retryOnly || landmarkStatus.value !== 'ready') && feed<Landmark>('/landmarks',landmarkStatus,rows => landmarks.value=rows),
    ])
  }
  let boot: Promise<void> | undefined
  function init() {
    if (boot) return boot
    identity.value = 'loading'
    // Authentication and room ownership do not depend on the map.
    void loadCatalog(true)
    boot = Promise.allSettled([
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
    ]).then(()=>{}).finally(()=>{boot=undefined})
    return boot
  }
  async function auth(type: 'login' | 'signup', body: object) {
    const signedIn = await api<Member>('/auth/' + type, 'POST', body)
    // Session fixation protection rotates the CSRF token at login. Consumers
    // must not start authenticated writes until the new token is installed.
    await refreshCsrf()
    me.value = signedIn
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
    landmarkStatus,
    favorites,
    init,
    loadCatalog,
    loadSpaces,
    auth,
    logout,
    clearAccount,
    restore,
    setFocus,
    control,
    favorite,
  }
})
