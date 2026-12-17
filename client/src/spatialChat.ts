import { onBeforeUnmount, reactive, watch } from 'vue'
import type { Chat } from './types'

export type Activity = 'CLEAR' | 'TYPING' | 'GAME' | 'AWAY'
export interface Speaker {
  id: string
  anchor: string
  nickname: string
  studyState?: string | null
}
export interface Line { text: string; clientMessageId: string }
const key = (msg: Chat) => String(msg.messageId ?? msg.id)
const quietKey = '0km:chat:quiet'

// Shared by cafe STOMP and the authenticated cabin pose exchange. Received
// history can fill in gaps, but never creates bubbles or typing notifications.
export function useSpatialChat() {
  const chat = reactive({
    messages: [] as Chat[],
    bubbles: new Map<string, {id:string; text:string}>(),
    signals: new Map<string, Activity>(),
    activity: 'CLEAR' as Activity,
    quiet: localStorage.getItem(quietKey) === '1',
    error: '',
    failed: undefined as Line | undefined,
    pending: undefined as Line | undefined,
    draft: '',
    unread: 0,
  })
  const bubbleTimers = new Map<string, number>()
  const signalTimers = new Map<string, number>()
  let pause = 0, idle = 0, lastTouch = 0
  let typing = false, away = document.hidden, playing = false
  function update() {
    chat.activity = away ? 'AWAY' : typing ? 'TYPING' : playing ? 'GAME' : 'CLEAR'
  }
  function input(active: boolean) {
    clearTimeout(pause)
    typing = active
    if (active) pause = window.setTimeout(() => input(false), 1850)
    update()
  }
  function activity(id: string, state: Activity) {
    clearTimeout(signalTimers.get(id))
    signalTimers.delete(id)
    if (state === 'CLEAR' || !state) { chat.signals.delete(id); return }
    chat.signals.set(id, state)
    signalTimers.set(id, window.setTimeout(() => activity(id, 'CLEAR'), state === 'TYPING' ? 3000 : 16000))
  }
  function clearBubble(id: string) {
    clearTimeout(bubbleTimers.get(id))
    bubbleTimers.delete(id)
    chat.bubbles.delete(id)
  }
  function add(m: Chat, live: boolean, self: string, reading: boolean) {
    if (!m.userId || !m.text || !(m.messageId ?? m.id)) return
    if (chat.messages.some(old => key(old) === key(m))) return
    chat.messages.push(m)
    if (chat.messages.length > 500) chat.messages.shift()
    if (!live || m.system) return
    const id = m.userId
    activity(id, 'CLEAR')
    if (id !== self && !reading) chat.unread++
    clearBubble(id)
    if (chat.quiet && id !== self) return
    chat.bubbles.set(id, { id: key(m), text: m.text })
    const duration = 5000 + Math.min(3500, Math.max(0, Array.from(m.text).length - 28) * 48)
    bubbleTimers.set(id, window.setTimeout(() => clearBubble(id), duration))
  }
  function history(rows: Chat[]) {
    const existing = new Set(chat.messages.map(key))
    chat.messages = [...rows.filter(m => !existing.has(key(m))), ...chat.messages]
      .sort((a,b) => Number(key(a)) - Number(key(b))).slice(-500)
  }
  function forget(id: string) { clearBubble(id); activity(id, 'CLEAR') }
  function reset(roomChanged = false) {
    input(false)
    for (const id of bubbleTimers.keys()) clearBubble(id)
    for (const id of signalTimers.keys()) activity(id, 'CLEAR')
    if (roomChanged) {
      chat.messages = []
      chat.failed = undefined
      chat.pending = undefined
      chat.error = chat.draft = ''
      chat.unread = 0
    }
  }
  watch(() => chat.quiet, yes => {
    localStorage.setItem(quietKey, yes ? '1' : '0')
    if (yes) {
      for (const id of bubbleTimers.keys()) clearBubble(id)
      chat.unread = 0
    }
  })
  function touch() {
    const now = Date.now()
    if (!away && now - lastTouch < 1000) return
    lastTouch = now
    away = false
    update()
    clearTimeout(idle)
    idle = window.setTimeout(() => { away = true; input(false) }, 180000)
  }
  function visibility() {
    if (document.hidden) { away = true; input(false) }
    else touch()
  }
  const ac = new AbortController()
  for (const type of ['pointerdown','keydown','wheel','input']) {
    window.addEventListener(type, touch, { capture: true, passive: true, signal: ac.signal })
  }
  document.addEventListener('visibilitychange', visibility, { signal: ac.signal })
  visibility()
  onBeforeUnmount(() => { ac.abort(); clearTimeout(idle); reset(true) })
  return Object.assign(chat, { input, activityFrom:activity, add, history, reset, forget,
    setPlaying(value: boolean) { playing = value; update() },
    allowsInvites() { return !chat.quiet },
  })
}
export type Conversation = ReturnType<typeof useSpatialChat>
