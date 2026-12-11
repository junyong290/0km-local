import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { distanceModels } from '../../client/src/avatarDistance.ts';
import { slide, clearPoint, findWalk } from '../../client/src/walk.ts';

test('all 120 seat approaches remain reachable with built-in furniture enabled', () => {
  for (const slug of [
    'hangang-sunset',
    'gwangalli-ocean',
    'eiffel-atelier',
    'louvre-secret-study',
  ]) {
    const layout = JSON.parse(
      readFileSync(new URL('../../client/public/models/' + slug + '.json', import.meta.url)),
    );
    layout.colliders.push(...layout.fixtureBounds);
    assert.equal(layout.seats.length, 30);
    for (const seat of layout.seats) {
      assert.ok(findWalk(layout.spawn, seat.interact, layout).length, slug + ' ' + seat.seatId);
    }
  }
});

test('thin barriers stop a long step but let the capsule slide along them', () => {
  const layout = {
    walkBounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 },
    colliders: [{ minX: 0, maxX: 0.01, minZ: -4, maxZ: 4 }],
  };
  const [x, , z] = slide([-2, 0, 0], 5, 2, layout);
  assert.ok(x <= -0.26 && x > -0.31 && Math.abs(z - 2) < 1e-5);
  assert.ok(clearPoint(x, z, layout));
});

test('distant actors share reduced indices and restore exact near geometry', async () => {
  const file = readFileSync(new URL('../../client/public/models/atlas-party.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    '',
  );
  const models = distanceModels(),
    update = models.bind(scene),
    parts = [];
  scene.traverse((n) => {
    if (n.isSkinnedMesh) parts.push(n);
  });
  const originals = parts.map((n) => n.geometry);
  const count = () => parts.reduce((n, m) => n + m.geometry.index.count / 3, 0);
  const near = count();
  update(225);
  const far = count();
  console.log({ near, far });
  assert.ok(far > 0 && far < near);
  const low = parts.map((n) => n.geometry);
  update(144);
  parts.forEach((n, i) => assert.equal(n.geometry, low[i]));
  update(0);
  parts.forEach((n, i) => assert.equal(n.geometry, originals[i]));
  update(225);
  parts.forEach((n, i) => assert.equal(n.geometry, low[i]));
  models.dispose();
});
