// node --experimental-strip-types tests/client/cabin-draw-list.mjs
import assert from 'node:assert/strict'
import * as T from '../../client/node_modules/three/build/three.module.js'
import { batchCabinSeats } from '../../client/src/aircraftSeats.ts'

// Shared upholstery, separate picking nodes. The centre of the third seat
// falls outside the frustum, but its cushion crosses the right edge.
const root = new T.Group(), seats = new Map()
const geo = new T.BoxGeometry(1, 1, .5), mat = new T.MeshStandardMaterial()
for (const [id, x, z] of [['A', 0, -5], ['B', 0, -2], ['C', 3.2, -3], ['D', 0, 3]]) {
  const seat = new T.Mesh(geo, mat)
  seat.position.set(x, 0, z)
  seats.set(seat, id)
  root.add(seat)
}
root.updateMatrixWorld(true)
const list = batchCabinSeats(root, seats)
const camera = new T.PerspectiveCamera(90, 1, .01, 100)
const group = root.getObjectByName('CabinSeatInstances')
assert.equal(group.children.length, 1)
const batch = group.children[0]
list.overview(true)
list.prepare(camera)
assert.equal(batch.count, 3)
const first = new T.Matrix4()
batch.getMatrixAt(0, first)
assert.equal(first.elements[14], -2)
const version = batch.instanceMatrix.version
list.prepare(camera)
assert.equal(batch.instanceMatrix.version, version)
const tint = new T.Color()
list.tint('B', true)
list.prepare(camera)
batch.getColorAt(0, tint)
assert.ok(tint.r > 1)
assert.equal(batch.instanceMatrix.version, version, 'hover must not upload unchanged transforms')
list.tint('B', false)
list.prepare(camera)
batch.getColorAt(0, tint)
assert.equal(tint.r, 1)
camera.rotation.y = Math.PI
list.prepare(camera)
assert.equal(batch.count, 1)
batch.getMatrixAt(0, first)
assert.equal(first.elements[14], 3)
const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, 0, -1))
assert.equal(seats.get(ray.intersectObjects([...seats.keys()])[0].object), 'B')
assert.equal(list.pick(ray.ray), 'B')
assert.equal(list.pick(new T.Ray(new T.Vector3(50, 0, 0), ray.ray.direction)), '')
list.reserve(['D'])
list.prepare(camera)
batch.getColorAt(0, tint)
assert(tint.r < .5 && tint.b > tint.r)
list.reserve([])
list.prepare(camera)
batch.getColorAt(0, tint)
assert.equal(tint.r, 1)
console.log('Seat edges, ordering, stable buffers, hover tint, rear view and picking passed.')
