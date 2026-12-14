import { ref, watch } from 'vue'
import { quiet } from './motion'

const root = document.documentElement
const media = matchMedia('(prefers-color-scheme: dark)')
export const night = ref(root.dataset.theme === 'dark')
let manual = false
try { manual = /^(dark|light)$/.test(localStorage.getItem('atlas.theme') || '') } catch {}

// Intent can change before Chrome invokes the paint callback. Never drop a
// click or let a superseded callback overwrite a newer preference.
let desired = night.value
let revision = 0
let active: ViewTransition | undefined
let cleanup = 0

function paint() {
  night.value = desired
  root.dataset.theme = root.style.colorScheme = desired ? 'dark' : 'light'
  root.style.backgroundColor = desired ? '#141419' : '#F3F0EA'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.style.backgroundColor)
}

function apply(value: boolean) {
  if (value === desired && !quiet.value) return
  desired = value
  const id = ++revision
  active?.skipTransition()
  active = undefined
  clearTimeout(cleanup)
  const finish = () => {
    if (id !== revision) return
    active = undefined
    delete root.dataset.themeChanging
  }
  if (quiet.value || document.hidden || value === night.value) {
    finish()
    paint()
    return
  }

  // The two rendered palettes blend as a single layer. No navigation, new
  // component keys, media seeks or changes to canvas backing stores.
  const update = () => { if (id === revision) paint() }
  if (document.startViewTransition) {
    root.dataset.themeChanging = 'fade'
    try {
      active = document.startViewTransition(update)
      // Chrome can skip a capture when the tab is hidden during the switch.
      active.ready.catch(() => {})
      active.finished.then(finish, () => { update(); finish() })
      return
    } catch { /* use live CSS interpolation if capture is unavailable */ }
  }
  root.dataset.themeChanging = 'css'
  const ms = parseFloat(getComputedStyle(root).getPropertyValue('--theme-duration'))
  paint()
  cleanup = window.setTimeout(finish, ms + 100)
}

watch(quiet, reduced => { if (reduced) apply(desired) })
media.addEventListener('change', () => { if (!manual) apply(media.matches) })
window.addEventListener('storage', e => {
  if (e.key !== 'atlas.theme' && e.key !== null) return
  manual = e.newValue === 'light' || e.newValue === 'dark'
  apply(manual ? e.newValue === 'dark' : media.matches)
})

export function flip() {
  manual = true
  apply(!desired)
  try { localStorage.setItem('atlas.theme', desired ? 'dark' : 'light') } catch {}
}
