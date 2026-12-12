<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { flip, night } from './appearance'
import { quiet } from './motion'

const disc = ref<HTMLCanvasElement>()
const dots = (mask:string[]) => mask.flatMap((row,y) =>
  [...row].flatMap((v,x) => v === '*' ? [[x*2.35+2.6,y*2.35+2.6]] : []))
const sun = dots(['....*....','.*.....*.','...***...','..*****..','*.*****.*','..*****..','...***...','.*.....*.','....*....'])
const moon = dots(['...**....','..**...*.','.**...***','***....*.','***......','****....*','.*****.**','..******.','...****..'])
let raf = 0
function paint(t:number) {
  const ctx = disc.value?.getContext('2d')
  if (!ctx) return
  const a=night.value?sun:moon, b=night.value?moon:sun
  const burst = Math.sin(Math.PI*t)
  ctx.setTransform(3,0,0,3,0,0)
  ctx.clearRect(0,0,24,24)
  ctx.fillStyle = (t>.45) === night.value ? '#f6f6ff' : '#393339'
  for (let i=0; i<Math.max(a.length,b.length); i++) {
    const [x,y]=a[i%a.length], [u,v]=b[i%b.length]
    const opacity=i>=a.length?t:i>=b.length?1-t:1
    ctx.globalAlpha=opacity*(1-burst*.26)
    ctx.beginPath()
    ctx.arc(x+(u-x)*t+burst*5*Math.sin(i*37),y+(v-y)*t+burst*5*Math.cos(i*19),.97-burst*.32,0,Math.PI*2)
    ctx.fill()
  }
}
watch([night,quiet], () => {
  cancelAnimationFrame(raf)
  if (quiet.value) return paint(1)
  const start=performance.now()
  function frame(now:number) {
    const p=Math.max(0, Math.min(1,(now-start)/540))
    paint(p*p*(3-2*p))
    if(p<1) raf=requestAnimationFrame(frame)
  }
  raf=requestAnimationFrame(frame)
})
onMounted(()=>paint(1))
onBeforeUnmount(()=>cancelAnimationFrame(raf))
</script>
<template>
  <button type="button" class="theme-switch" role="switch" aria-label="다크 모드" :aria-checked="night"
    :title="night?'라이트 모드로 전환':'다크 모드로 전환'" @click="flip($event.currentTarget as HTMLElement)">
    <span aria-hidden="true"><i><canvas ref="disc" width="72" height="72"/></i></span>
  </button>
</template>
