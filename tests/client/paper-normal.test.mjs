import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaneGeometry } from '../../client/node_modules/three/build/three.module.js'
import { updatePaperNormals } from '../../client/src/paperNormals.ts'
for (const indexed of [true, false])
  test('paper normals match Three, indexed=' + indexed, () => {
    const grid = new PlaneGeometry(3.2, 1.25, 48, 32)
    const g = indexed ? grid : grid.toNonIndexed(),
      p = g.attributes.position
    for (const t of [0, 0.1, 0.5, 0.92, 1]) {
      for (let i = 0; i < p.count; i++)
        p.setZ(i, 0.04 * Math.sin(p.getX(i) * 5 + t) * Math.max(0, p.getY(i) + t))
      const reference = g.clone()
      reference.computeVertexNormals()
      updatePaperNormals(g)
      const expected = reference.attributes.normal.array
      assert(g.attributes.normal.array.every((v, i) => Math.abs(v - expected[i]) < 1e-6))
    }
  })
