import type { BufferGeometry } from 'three'

// Same area-weighted normals as Three. The ticket has packed float attributes,
// so avoid repeated BufferAttribute access and temporary vector operations.
export function updatePaperNormals(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position'),
    normal = geometry.getAttribute('normal')
  if (
    !normal ||
    'isInterleavedBufferAttribute' in position ||
    'isInterleavedBufferAttribute' in normal ||
    position.itemSize !== 3 ||
    normal.itemSize !== 3 ||
    !(position.array instanceof Float32Array) ||
    !(normal.array instanceof Float32Array)
  ) {
    geometry.computeVertexNormals()
    return
  }
  const p = position.array,
    n = normal.array,
    index = geometry.index?.array
  const count = index?.length ?? position.count
  n.fill(0)
  for (let i = 0; i < count; i += 3) {
    const a = 3 * (index ? index[i] : i),
      b = 3 * (index ? index[i + 1] : i + 1),
      c = 3 * (index ? index[i + 2] : i + 2)
    const ux = p[c] - p[b],
      uy = p[c + 1] - p[b + 1],
      uz = p[c + 2] - p[b + 2]
    const vx = p[a] - p[b],
      vy = p[a + 1] - p[b + 1],
      vz = p[a + 2] - p[b + 2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    n[a] += x
    n[a + 1] += y
    n[a + 2] += z
    n[b] += x
    n[b + 1] += y
    n[b + 2] += z
    n[c] += x
    n[c + 1] += y
    n[c + 2] += z
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i],
      y = n[i + 1],
      z = n[i + 2]
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    n[i] = x * scale
    n[i + 1] = y * scale
    n[i + 2] = z * scale
  }
  normal.needsUpdate = true
}
