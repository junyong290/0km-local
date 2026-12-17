import { reactive } from 'vue'
import { api } from './api'
import type { Outfit } from './wardrobe'

export interface Page {
  completed?:Array<{id:string;title:string}>
  id: string
  positionNo: number
  total: number
  newer?: string
  older?: string
  date: string
  memo?: string
  outfit?: Outfit
  seat?: string
  photoRevision: number
  photoKind?: 'SPACE'|'HAND'
  focusedSeconds: number
  spaceName?: string
  slug?: string
  destination?: string
  origin?: string
  airport?: string
}

export const place = (page: Page) => page.destination || page.airport || page.spaceName || '나의 공부 공간'
export function duration({focusedSeconds: s}: Pick<Page,'focusedSeconds'>) {
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
}

// One ordered writer per session. No callback reads the current page or its input.
export function createNote(id: string, initial: string) {
  const state = reactive({text: initial, status: '', composing: false})
  let saved = initial, timer = 0, writing = false, revision = 0
  async function flush() {
    clearTimeout(timer)
    if (writing || state.composing) return
    if (state.text === saved) {
      if (state.status) state.status = '저장됨'
      return
    }
    const memo = state.text, sent = revision
    writing = true
    state.status = '저장 중'
    try {
      await api('/me/passport/' + id + '/memo', 'PUT', { memo })
      saved = memo
      state.status = '저장됨'
    } catch {
      state.status = '저장 실패'
    } finally {
      writing = false
      if (sent !== revision && !state.composing) void flush()
    }
  }
  function compose() {
    clearTimeout(timer)
    state.composing = true
  }
  function input(event: Event) {
    const el = event.target as HTMLInputElement
    if (state.composing || (event as InputEvent).isComposing) return
    const value = Array.from(el.value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')).slice(0,100).join('')
    if (value !== el.value) el.value = value
    if (state.text === value) {
      if (value !== saved && !writing) timer = window.setTimeout(flush, 550)
      return
    }
    state.text = value
    revision++
    state.status = ''
    clearTimeout(timer)
    timer = window.setTimeout(flush, 550)
  }
  function commit(event: CompositionEvent) {
    state.composing = false
    input(event)
    if (document.activeElement !== event.target) void flush()
  }
  const clean = () => !writing && !state.composing && state.text === saved
  return {state, flush, input, compose, commit, clean}
}
