import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3, Raycaster, Group } from '../../client/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { cabinPassenger } from '../../client/src/cabinPassenger.ts';
import { dresser } from '../../client/src/wardrobe.ts';

const file = name => readFileSync(new URL('../../client/public/models/' + name, import.meta.url));
const {seats, aisle} = JSON.parse(file('aircraft-cabin-studio.json'));
const loader = new GLTFLoader();

// Keep real chair geometry and transforms, omitting image decoding in Node.
async function chairs() {
  const b = file('aircraft-cabin-studio.glb');
  const end = 20 + b.readUInt32LE(12);
  const doc = JSON.parse(b.subarray(20, end));
  delete doc.images;
  delete doc.textures;
  doc.materials = doc.materials.map(({ name }) => ({ name, doubleSided: true }));
  const json = Buffer.from(JSON.stringify(doc));
  assert.ok(json.length <= end - 20);
  b.fill(32, 20, end);
  json.copy(b, 20);
  const { scene } = await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength), '');
  scene.updateMatrixWorld(true);
  return scene;
}

test('local Atlas rig sits on all three seat types and clears the fixed camera', async () => {
  const cabin = await chairs();
  const b = file('atlas-party.glb');
  for (const kind of ['boy', 'girl', 'giraffe', 'sheep']) {
    const { scene, animations } = await loader.parseAsync(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '',
    );
    const pants = [];
    scene.getObjectByName('Wear_base').traverse(n => {
      if (n.material?.name === 'CrewPants') pants.push(n);
    });
    dresser(scene).apply({ kind, color: '21665b', hair: kind === 'girl' ? 'bob' : 'crop',
      audio: kind === 'boy' ? 'headset' : 'none' });
    assert.equal(scene.getObjectByName('Wear_wool').visible, kind === 'sheep');
    const actor = cabinPassenger(scene, animations);
    const host = new Group();
    host.add(actor.root);
    const v = new Vector3();
    for (const id of ['01A', '03A', '08A', '12F']) {
      const seat = seats.find(s => s.seatId === id);
      const eye = new Vector3(...seat.camera);
      const far = eye.clone().setY(5);
      actor.pose(seat, 0.08, far);
      host.updateMatrixWorld(true);
      const before = scene.getObjectByName('Hip').getWorldPosition(v).y;
      actor.pose(seat, 0.5, far);
      host.updateMatrixWorld(true);
      assert.ok(actor.root.visible);
      assert.ok(scene.getObjectByName('Hip').getWorldPosition(v).y < before - 0.015);
      const point = new Vector3(Infinity, Infinity, Infinity);
      for (const n of pants) {
        for (let i = 0; i < n.geometry.attributes.position.count; i++) {
          n.getVertexPosition(i, v).applyMatrix4(n.matrixWorld);
          if (Math.abs(v.x - eye.x) < 0.045 && Math.abs(v.z - seat.windowZ + 0.246) < 0.035 && v.y < point.y) point.copy(v);
        }
      }
      const ray = new Raycaster(new Vector3(point.x, 0.60, point.z), new Vector3(0,-1,0));
      const cushion = ray.intersectObject(cabin.getObjectByName(seat.seatNode), true)[0];
      assert.ok(cushion && Math.abs(cushion.point.y - point.y) < 0.004,
        id + ' pelvis ' + point.toArray() + ' cushion ' + cushion?.point.y);
      scene.traverseVisible(n => {
        if (!n.isSkinnedMesh) return;
        for (let i = 0; i < n.geometry.attributes.position.count; i++) {
          n.getVertexPosition(i, v).applyMatrix4(n.matrixWorld);
          assert.ok(Math.abs(v.x) < 2.32 + aisle.bankShift, id + ' wall clearance');
          assert.ok(v.z < seat.windowZ + 0.10, id + ' headrest clearance');
        }
      });
      actor.pose(seat, 0.8, eye.clone().setY(1.70));
      assert.equal(actor.root.visible, false);
      actor.pose(seat, 1, far);
      assert.equal(actor.root.visible, false);
      actor.pose(seat, 0.1, far);
      host.updateMatrixWorld(true);
      assert.ok(scene.getObjectByName('Hip').getWorldPosition(v).y > point.y + 0.10);
    }
    actor.dispose();
    assert.equal(host.children.length, 0);
  }
});
