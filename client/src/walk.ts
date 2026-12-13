import type { Layout, Vec3 } from './types'
export const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2])
// On these level floors an upright capsule against vertical solids projects
// to a disc. walkBounds already describe allowed centre positions.
export function clearPoint(x: number, z: number, l: Layout) {
  const b = l.walkBounds
  return (
    x >= b.minX &&
    x <= b.maxX &&
    z >= b.minZ &&
    z <= b.maxZ &&
    !l.colliders.some(
      (c) => Math.max(c.minX-x,0,x-c.maxX)**2 + Math.max(c.minZ-z,0,z-c.maxZ)**2 < 0.26**2,
    )
  )
}
export function slide(from:Vec3, dx:number,dz:number,l:Layout):Vec3 {
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/0.045));
  let [x,y,z]=from;
  for(let i=0;i<steps;i++){
    if(clearPoint(x+dx/steps,z,l))x+=dx/steps;
    if(clearPoint(x,z+dz/steps,l))z+=dz/steps;
  }
  return [x,y,z];
}
export function passable(a: Vec3, b: Vec3, l: Layout) {
  const steps = Math.max(1, Math.ceil(distance(a, b) / 0.13))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    if (!clearPoint(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, l)) return false
  }
  return true
}
// A* on the exported walkable footprint. Every segment, including the last, is collision checked.
export function findWalk(from: Vec3, to: Vec3, l: Layout): Vec3[] {
  if (passable(from, to, l)) return [to]
  const unit = 0.38,
    point = (x: number, z: number): Vec3 => [from[0] + x * unit, from[1], from[2] + z * unit],
    key = (x: number, z: number) => x + ',' + z
  type Step = { x: number; z: number; g: number; score: number; prev?: Step }
  const first: Step = { x: 0, z: 0, g: 0, score: distance(from, to) }
  const open: Step[] = [first],
    cost = new Map([[key(0, 0), 0]])
  for (let n = 0; open.length && n < 16000; n++) {
    let k = 0
    for (let i = 1; i < open.length; i++) if (open[i].score < open[k].score) k = i
    const cur = open.splice(k, 1)[0],
      p = point(cur.x, cur.z)
    if (cur.g !== cost.get(key(cur.x, cur.z))) continue
    if (distance(p, to) <= unit * 1.6 && passable(p, to, l)) {
      const result: Vec3[] = [to]
      let node: Step | undefined = cur
      while (node?.prev) {
        result.unshift(point(node.x, node.z))
        node = node.prev
      }
      return result
    }
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const x = cur.x + dx,
        z = cur.z + dz,
        q = point(x, z),
        g = cur.g + Math.hypot(dx, dz) * unit,
        id = key(x, z)
      if (g >= (cost.get(id) ?? Infinity) || !passable(p, q, l)) continue
      cost.set(id, g)
      open.push({ x, z, g, score: g + distance(q, to), prev: cur })
    }
  }
  return []
}

// Keep the server's centre capsule and existing seat paths authoritative. Give
// bulkier figures more easing room when manually approaching a vertical face.
// Only the inward component slows. Tangent movement and escape stay free, even
// when a saved position or doorway is inside the extra margin.
export function walkingInput(p:Vec3, dx:number, dz:number, layout:Layout, stride:number, girth:number):[number, number] {
  const rate = Math.max(.73, Math.min(1, Math.sqrt(stride / 1.045)))
  let x=dx*rate, z=dz*rate
  if (!x && !z) return [0, 0]
  for (const c of layout.colliders) {
    const nx=p[0]-Math.max(c.minX, Math.min(p[0], c.maxX))
    const nz=p[2]-Math.max(c.minZ, Math.min(p[2], c.maxZ))
    const sq=nx*nx+nz*nz
    if (!sq || sq>=girth*girth) continue
    const inward=x*nx+z*nz
    if(inward>=0) continue
    const near=Math.min(1,(girth-Math.sqrt(sq))/(girth-.26))
    const slow=.88*near*near*(3-2*near)*inward/sq
    x-=nx*slow
    z-=nz*slow
  }
  return [x,z]
}
