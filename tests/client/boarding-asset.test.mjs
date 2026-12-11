import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { updatePaperNormals } from '../../client/src/paperNormals.ts'

test('shipping boarding pass retains Three normals throughout Curl', async () => {
  const file = new URL('../../client/public/models/boarding-pass.glb', import.meta.url)
  // This numerical check only needs mesh attributes. Skip browser-only image decoding.
  const loader = new GLTFLoader().register(parser => ({
    name: 'geometryOnly',
    beforeRoot() {
      for (const mesh of parser.json.meshes)
        for (const primitive of mesh.primitives) delete primitive.material
    },
  }))
  const gltf = await loader.parseAsync(Uint8Array.from(await readFile(file)).buffer, '')
  for (const name of ['Ticket_Main', 'Ticket_Stub']) {
    const mesh = gltf.scene.getObjectByName(name)
    const original = mesh.geometry
    const morph = original.morphAttributes.position[mesh.morphTargetDictionary.Curl]
    for (const fraction of [0, .25, .5, .92, 1]) {
      const g = original.clone()
      const p = g.attributes.position
      for (let i = 0; i < p.array.length; i++) {
        p.array[i] += fraction * (morph.array[i] - (g.morphTargetsRelative ? 0 : p.array[i]))
      }
      const reference = g.clone()
      reference.computeVertexNormals()
      updatePaperNormals(g)
      assert(g.attributes.normal.array.every((v,i) =>
        Math.abs(v-reference.attributes.normal.array[i]) < 1e-6), name+' at '+fraction)
    }
  }
})
