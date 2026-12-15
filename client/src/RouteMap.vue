<script setup lang="ts">
import { computed, ref, shallowRef, watch, watchEffect } from 'vue'
import { routeLand, paintLand } from './routeLand'
import { chartRoute, flightMarker, type RouteAtlasData } from './routeGeometry'
const props = defineProps<{
  route?: RouteAtlasData | null
  origin: string
  arrival: string
  progress: number
  expanded: boolean
  preview?: boolean
}>()
const emit = defineEmits<{ expand: [] }>()
const chart = computed(() => chartRoute(props.route))
const points = computed(() => chart.value.points)
const label = computed(() => chart.value.published ? '공표 항로 참고 모의 비행' : '대권 예상 경로')
const marker = computed(() =>
  points.value.length ? flightMarker(points.value, props.progress) : null,
)
const path = computed(() =>
  points.value.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(3) + ' ' + p.y.toFixed(3)).join(' '),
)
const zoom = ref(1),
  offset = ref({ x: 0, y: 0 }),
  svg = ref<SVGSVGElement>()
function reset() {
  zoom.value = 1
  offset.value = { x: 0, y: 0 }
}
watch(() => [props.origin, props.arrival, props.expanded], reset)
const bounds = computed(() => {
  const p = points.value
  if (!p.length) return { x: 0, y: 0, w: 360, h: 180 }
  const xs = p.map((v) => v.x),
    ys = p.map((v) => v.y),
    l = Math.min(...xs),
    r = Math.max(...xs),
    t = Math.min(...ys),
    b = Math.max(...ys)
  const w = Math.max(4, (r - l) * 1.3, (b - t) * 2.2 * 1.38) / zoom.value,
    h = w / 2.2
  return { x: (l + r - w) / 2 + offset.value.x, y: (t + b - h) / 2 + offset.value.y, w, h }
})
const vb = computed(() => {
  const { x, y, w, h } = bounds.value
  return [x, y, w, h].join(' ')
})
// Only rasterize world copies that intersect the actual chart. Include a
// margin for rounding at the date line. Re-evaluate when panning or zooming.
const visibleWorlds = computed(() => {
  if (!points.value.length) return []
  const { x, y, w, h } = bounds.value
  // The opaque regional inset completely covers the world on short routes.
  // Avoid rasterizing a highly magnified second coastline behind it. Keep
  // the world for panning across any edge and for wider international views.
  if (props.origin === 'GMP' && x >= 298 && x+w <= 316 && y >= 47 && y+h <= 61) return []
  return [-360, 0, 360, 720].filter(left => left < x+w+.01 && left+360 > x-.01)
})
// Keep the moving aircraft, labels and route as accessible SVG. Repaint the
// static land only when its viewport changes, including zoom and display DPR.
const surface = ref<HTMLCanvasElement>()
const land = shallowRef<Awaited<ReturnType<typeof routeLand>>>()
const fallback = ref(false)
const size = shallowRef({width:0,height:0})
watch(() => props.origin, (origin, _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  land.value = undefined
  fallback.value = false
  routeLand(origin === 'GMP').then(data => { if(current) land.value = data },
    () => { if(current) fallback.value = true })
}, {immediate:true})
watch(surface, (el, _, cleanup) => {
  if (!el) return
  const observer = new ResizeObserver(([entry]) => {
    size.value = {width:entry.contentRect.width,height:entry.contentRect.height}
  })
  try { observer.observe(el,{box:'device-pixel-content-box'}) }
  catch { observer.observe(el) }
  cleanup(() => observer.disconnect())
})
watchEffect(() => {
  const {width,height} = size.value
  if (!surface.value || !land.value || !width || !height) return
  try { paintLand(surface.value,width,height,bounds.value,visibleWorlds.value,land.value) }
  catch { fallback.value = true }
}, {flush:'post'})
let drag: { x: number; y: number; ox: number; oy: number; id: number } | undefined
function down(e: PointerEvent) {
  if (!props.expanded || !svg.value) return
  drag = { x: e.clientX, y: e.clientY, ox: offset.value.x, oy: offset.value.y, id: e.pointerId }
  svg.value.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId || !svg.value) return
  const scale = bounds.value.w / svg.value.getBoundingClientRect().width
  offset.value = {
    x: drag.ox - (e.clientX - drag.x) * scale,
    y: drag.oy - (e.clientY - drag.y) * scale,
  }
}
</script>
<template>
  <section class="route-chart" :class="{ 'route-expanded': expanded }" aria-label="전체 항로 지도" @pointerdown.stop @click.stop @wheel.stop>
    <header v-if="!preview">
      <strong>{{ origin }} <span>→</span> {{ arrival }}</strong
      ><button @click="emit('expand')" :aria-expanded="expanded">
        {{ expanded ? '축소' : '지도 확대' }}
      </button>
    </header>
    <div v-if="marker" class="chart-viewport">
    <canvas v-if="!fallback" ref="surface" aria-hidden="true" />
    <svg
      ref="svg"
      :viewBox="vb"
      role="img"
      :aria-label="origin + '에서 ' + arrival + '까지의 ' + label"
      @pointerdown.stop="down"
      @pointermove.stop="move"
      @pointerup="drag = undefined"
      @pointercancel="drag = undefined"
    >
      <template v-if="fallback">
      <image
        v-for="x in visibleWorlds"
        :key="x"
        href="/maps/world-land.svg"
        :x="x"
        width="360"
        height="180"
      />
      <!-- Natural Earth 1:10m, 118–136°E / 29–43°N. Cover the coarse coastline
           before painting the local land so old peninsulas do not show through. -->
      <g v-if="origin === 'GMP'" aria-hidden="true">
        <rect x="298" y="47" width="18" height="14" fill="#314d53" />
        <image href="/maps/korea-land.svg" x="298" y="47" width="18" height="14" />
      </g>
      </template>
      <path
        :d="path"
        fill="none"
        stroke="#f6df9c"
        stroke-width="1.8"
        vector-effect="non-scaling-stroke"
      />
      <circle
        v-for="p in [points[0], points[points.length - 1]]"
        :key="p.x + ',' + p.y"
        :cx="p.x"
        :cy="p.y"
        :r="bounds.w * 0.011"
        fill="#fff3cf"
      />
      <text v-for="(p,i) in [points[0],points[points.length-1]]" :key="'label'+i"
        :x="p.x+(origin==='GMP' ? bounds.w*.1 : 0)"
        :y="p.y+(origin==='GMP' ? 0 : (p.y<bounds.y+bounds.h/2?1:-1)*bounds.w*.064)" text-anchor="middle" dominant-baseline="central"
        :font-size="bounds.w*.044" fill="#fff" stroke="#1e373d" :stroke-width="bounds.w*.011"
        paint-order="stroke">{{ i ? arrival : origin }}</text>
      <g
        :data-progress="progress"
        :data-x="marker.x"
        :data-y="marker.y"
        :transform="
          'translate(' +
          marker.x +
          ' ' +
          marker.y +
          ') rotate(' +
          marker.heading +
          ') scale(' +
          bounds.w / 275 +
          ')'
        "
      >
        <path
          d="M9 0 2 -2 -3 -9 -5 -9 -3 -2 -8 -2 -10 -4 -11 -4 -10 0 -11 4 -10 4 -8 2 -3 2 -5 9 -3 9 2 2Z"
          stroke="#203536"
          stroke-width="1"
          fill="#fff7de"
        />
      </g>
    </svg>
    </div>
    <p v-else>공항 좌표를 확인할 수 없습니다</p>
    <footer v-if="!preview">
      <span>{{ label }} · {{ Math.floor(progress * 100) }}%</span><span>Natural Earth</span>
    </footer>
    <p v-if="expanded && chart.published"><a :href="route?.routePath?.sourceUrl" target="_blank" rel="noopener noreferrer">{{ route?.routePath?.name }}</a> 구간을 참고했습니다. 공항 연결부는 추정하며 실제 항적과 다를 수 있습니다.</p>
    <p v-else-if="expanded && marker">공항 좌표로 계산한 예상 경로입니다. 실제 항적과 다를 수 있습니다.</p>
    <div v-if="expanded" class="route-zoom">
      <button @click="zoom = Math.min(8, zoom * 1.5)" aria-label="지도 더 확대">＋</button
      ><button @click="zoom = Math.max(1, zoom / 1.5)" aria-label="지도 축소">−</button
      ><button @click="reset">전체 항로</button>
    </div>
  </section>
</template>
<style scoped>
.route-chart {
  color: #f6f5ed;
  background: rgba(20, 38, 41, 0.94);
  border: 1px solid #87a29b77;
  border-radius: 14px;
  overflow: hidden;
  width: clamp(156px, 18vw, 248px);
  box-shadow: 0 7px 26px #07171b44;
  font-variant-numeric: tabular-nums;
}
.route-chart header,
.route-chart footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 5px 10px;
}
.route-chart header {
  font-size: 13px;
}
.route-chart header span,
.route-chart footer {
  color: #c1ceca;
}
.route-chart button {
  background: transparent;
  border: none;
  color: inherit;
  font: inherit;
  min-height: 30px;
  cursor: pointer;
}
.chart-viewport { position:relative; background:#314d53 }
.chart-viewport canvas { position:absolute; inset:0; width:100%; height:100%; pointer-events:none }
.route-chart svg {
  position:relative;
  display: block;
  width: 100%;
  aspect-ratio: 2.2;
}
.route-chart footer {
  font-size: 10px;
  flex-wrap: wrap;
}
.route-chart a { color: #ffe1ac }
.route-chart p {
  padding: 0 10px;
  font-size: 12px;
}
.route-expanded {
  width: min(66vw, 610px);
}
.route-expanded svg {
  touch-action: none;
  cursor: grab;
}
.route-zoom {
  display: flex;
  justify-content: flex-end;
  padding: 0 8px;
}
.route-chart button:focus-visible {
  outline: 2px solid #efd09a;
}
@media (max-width: 600px) {
  .route-expanded {
    width: min(84vw, 430px);
  }
}
</style>
