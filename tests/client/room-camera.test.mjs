// node --experimental-strip-types --test tests/client/room-camera.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoxGeometry,
  Group,
  Mesh,
  Vector3,
} from '../../client/node_modules/three/build/three.module.js';
import { RoomHeading, TravelFrame, shortest, restingPitch } from '../../client/src/roomHeading.ts';
import { roomCollision } from '../../client/src/roomCollision.ts';

const close = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('turning changes forward permanently, reverse and idle preserve yaw', () => {
  for (const fps of [20, 30, 60, 144]) {
    const motor = new TravelFrame();
    let yaw = 0;
    for (let i = 0; i < 5 * fps; i++) yaw = motor.advance(yaw, 1, 0, 1 / fps).yaw;
    close(shortest(yaw), 0);
    yaw = motor.advance(yaw, 1, 0, 0.625).yaw;
    close(yaw, Math.PI / 2);
    const forward = motor.advance(yaw, 0, 1, 0.4);
    close(forward.dz, 0);
    assert.ok(forward.dx < -0.99);
    const reverse = motor.advance(yaw, 0, -1, 0.4);
    close(reverse.yaw, yaw);
    assert.ok(reverse.dx > 0.99);
  }
});

test('identical turns across the seam and half-second returns at different frame rates', () => {
  const traces = [20, 30, 60, 120, 144].map((fps) => {
    const h = new RoomHeading();
    h.reset(Math.PI - 0.2);
    const step = (seconds, target) => {
      for (let i = 0; i < Math.round(fps * seconds); i++) h.advance(target, 1 / fps, false);
    };
    step(0.5, -Math.PI + 0.2);
    assert.ok(h.yaw > Math.PI && h.yaw < Math.PI + 0.2);
    const turn = h.yaw;
    h.hold();
    h.drag(610, -70);
    step(1, 1);
    const held = h.yaw;
    assert.ok(Math.abs(shortest(h.body - held)) > 0.7);
    h.release();
    step(0.5, 1);
    close(h.pitch, restingPitch);
    close(shortest(h.yaw - 1), 0, 0.001);
    return [turn, held, h.yaw, h.body];
  });
  for (const row of traces) row.forEach((x, i) => close(x, traces[0][i]));
});

test('swept near plane catches thin walls, furniture edges, ceilings and moving doors', () => {
  const model = new Group();
  const box = (x, y, z, w, h, d) => {
    const m = new Mesh(new BoxGeometry(w, h, d));
    m.position.set(x, y, z);
    model.add(m);
    return m;
  };
  const door = box(0, 1, 1, 2, 2, 0.01);
  box(0, 3, 0, 5, 0.01, 5);
  box(1.1, 1, -0.17, 0.4, 0.6, 0.16);
  box(0, 1, -0.5, 1, 1, 0.1).visible = false;
  const clip = roomCollision(model, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 });
  const cast = (x, y, z) => {
    model.updateMatrixWorld();
    return clip(new Vector3(0, 1, 0), new Vector3(x, y, z), 0.12, 3.15);
  };
  close(cast(0, 0, 1), 0.863, 0.002);
  door.rotation.y = Math.PI / 2;
  door.position.x = -1;
  assert.ok(cast(0, 0, 1) > 3);
  close(cast(0, 1, 0), 1.863, 0.002);
  assert.ok(cast(1, 0, 0) < 0.9);
  assert.ok(cast(0, 0, -1) > 3);
});
