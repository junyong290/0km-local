// Both reviewed Natural Earth files contain one even-odd path in chart units.
// Keep the geometry, not a full-world bitmap magnified to the local route.
type Land = { path: Path2D; fill: string }
const sources = new Map<string, Promise<Land>>()
function land(name: string) {
  let pending = sources.get(name)
  if (!pending) {
    pending = fetch('/maps/' + name + '-land.svg').then(async response => {
      if (!response.ok) throw Error('Missing coastline')
      const doc = new DOMParser().parseFromString(await response.text(), 'image/svg+xml')
      const shape = doc.querySelector('path')
      const d = shape?.getAttribute('d')
      if (!d) throw Error('Invalid coastline')
      return { path: new Path2D(d), fill: shape?.getAttribute('fill') || '#73928c' }
    }).catch(error => { sources.delete(name); throw error })
    sources.set(name, pending)
  }
  return pending
}

export function routeLand(regional: boolean) {
  return Promise.all([land('world'), regional ? land('korea') : undefined] as const)
}

export function paintLand(canvas: HTMLCanvasElement, width: number, height: number,
  bounds: { x: number; y: number; w: number; h: number }, worlds: number[],
  [world, korea]: Awaited<ReturnType<typeof routeLand>>) {
  // CPU scan conversion avoids compiling a GPU path shader for thousands of
  // off-screen edges. Only the visible, device-resolution surface is uploaded.
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw Error('No chart canvas')
  const w = Math.max(1, Math.round(width * devicePixelRatio))
  const h = Math.max(1, Math.round(height * devicePixelRatio))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  ctx.resetTransform()
  ctx.fillStyle = '#314d53'
  ctx.fillRect(0, 0, w, h)
  const scale = Math.min(width / bounds.w, height / bounds.h)
  const sx = scale * w / width, sy = scale * h / height
  ctx.setTransform(sx, 0, 0, sy, w/2 - (bounds.x + bounds.w/2)*sx, h/2 - (bounds.y + bounds.h/2)*sy)
  ctx.fillStyle = world.fill
  for (const x of worlds) {
    ctx.save()
    ctx.translate(x, 0)
    ctx.fill(world.path, 'evenodd')
    ctx.restore()
  }
  if (korea) {
    ctx.translate(298, 47)
    ctx.fillStyle = '#314d53'
    ctx.fillRect(0, 0, 18, 14)
    ctx.fillStyle = korea.fill
    ctx.fill(korea.path, 'evenodd')
  }
}
