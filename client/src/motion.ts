import { ref, computed } from 'vue'

// The footer preference also works in browsers that cannot persist settings.
const system = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = ref(system.matches)
export const still = ref(false)
try { still.value = localStorage.getItem('atlas.reduceMotion') === '1' } catch {}
export const quiet = computed(() => reduced.value || still.value)
function apply() { document.documentElement.toggleAttribute('data-still',quiet.value) }
system.addEventListener('change', () => { reduced.value=system.matches; apply() })
window.addEventListener('storage',e=>{
  if(e.key==='atlas.reduceMotion'){ still.value=e.newValue==='1'; apply() }
})
export function setStill(on:boolean){
  still.value=on
  try { localStorage.setItem('atlas.reduceMotion',on?'1':'0') } catch {}
  apply()
}
apply()
