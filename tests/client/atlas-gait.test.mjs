import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { AnimationMixer, Vector3 } from '../../client/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
const file = readFileSync(new URL('../../client/public/models/atlas-party.glb', import.meta.url));
const { scene, animations } = await new GLTFLoader().parseAsync(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
  '',
);
const mixer = new AnimationMixer(scene),
  walk = animations.find((a) => a.name === 'Walk');
mixer.clipAction(walk).play();
for (const phase of [0, 0.5]) {
  mixer.setTime(phase * walk.duration);
  scene.updateMatrixWorld(true);
  const z = (name) => scene.getObjectByName(name).getWorldPosition(new Vector3()).z;
  const feet = z('FootL') - z('FootR'),
    hands = z('HandL') - z('HandR');
  console.log({ phase, feet, hands });
  assert.ok(feet * hands < 0 && Math.abs(feet) > 0.3 && Math.abs(hands) > 0.15);
}
for (const name of [
  'Turn',
  'Study',
  'ToiletStudy',
  'SquatStudy',
  'StandUp',
  'Read',
  'Write',
  'Type',
])
  assert.ok(animations.some((a) => a.name === name));
mixer.stopAllAction();
mixer.clipAction(animations.find((a) => a.name === 'Write')).play();
mixer.update(0.25);
scene.updateMatrixWorld(true);
for (const side of ['L', 'R']) {
  const joint = (n) => scene.getObjectByName(n + side).getWorldPosition(new Vector3());
  assert.ok(joint('Arm').y > joint('Thigh').y + 0.23, 'shoulder above hip');
  assert.ok(joint('Hand').z < joint('Arm').z - 0.22, 'wrist reaches toward desk');
  assert.ok(Math.abs(joint('Foot').y - 0.09) < 0.03, 'ankle above floor');
}
