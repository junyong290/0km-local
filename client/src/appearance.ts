import { ref } from 'vue'
import { quiet } from './motion'

const root = document.documentElement
const media = matchMedia('(prefers-color-scheme: dark)')
export const night = ref(root.dataset.theme === 'dark')
let manual = false
try { manual = /^(dark|light)$/.test(localStorage.getItem('atlas.theme') || '') } catch {}

function apply(value: boolean) {
  night.value = value
  root.dataset.theme = root.style.colorScheme = value ? 'dark' : 'light'
  root.style.backgroundColor = value ? '#141419' : '#F3F0EA'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.style.backgroundColor)
}
media.addEventListener('change', () => { if (!manual) apply(media.matches) })
window.addEventListener('storage', e => {
  if (e.key !== 'atlas.theme' && e.key !== null) return
  manual = e.newValue === 'light' || e.newValue === 'dark'
  apply(manual ? e.newValue === 'dark' : media.matches)
})

let running = false
export async function flip(button: HTMLElement) {
  if (running) return
  const next = !night.value
  const change = () => {
    manual = true
    apply(next)
    try { localStorage.setItem('atlas.theme', next ? 'dark' : 'light') } catch {}
  }
  if (quiet.value) return change()
  // Don't snapshot the active player's WebGL, iframe or native fullscreen surface.
  if (!document.startViewTransition || document.fullscreenElement ||
      document.querySelector('#content canvas, #content iframe, .journey-studio, .is-flying')) {
    root.classList.add('soft-theme')
    change()
    setTimeout(() => root.classList.remove('soft-theme'), 360)
    return
  }
  running = true
  const rect = button.getBoundingClientRect()
  root.style.setProperty('--sun-x', rect.left + rect.width/2 + 'px')
  root.style.setProperty('--sun-y', rect.top + rect.height/2 + 'px')
  root.classList.add('sky-change')
  try {
    const transition = document.startViewTransition(change)
    await transition.finished
  } catch {
    if (night.value !== next) change()
  } finally {
    root.classList.remove('sky-change')
    running = false
  }
}
