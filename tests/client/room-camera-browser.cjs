// Read-only Chrome checks on Vite guest previews. Observe rendered transforms
// at the render boundary without adding a debug API to the shipped application.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18388';
const out = path.resolve(process.argv[2] || 'tests/evidence/room-camera');
fs.mkdirSync(out, { recursive: true });
const report = { errors: [], checks: [] };
const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const diff = (a, b) => Math.abs(angle(a - b));
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const check = (ok, label, details) => {
  report.checks.push({ label, ok, details });
  console.log(label, ok, details ?? '');
  assert.ok(ok, label);
};
const probe = `{
  const f = camera.getWorldDirection(camera.position.clone());
  const a = avatars.get(selfId);
  const at = performance.now();
  const sample = {at, yaw:Math.atan2(-f.x,-f.z), pitch:Math.asin(f.y),
    body:a?.model.rotation.y, facing, p:visual.toArray(), eye:camera.position.toArray(),
    seat:seated?.seatId, expected:seated?.camera, length:distance, slug:layout.slug};
  (window.samples??=[]).push(sample);
  window.latest=sample;
  renderer.render(scene,camera);
}`;
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 120000 });
  try {
    const p = await browser.newPage({
      viewport: { width: 1100, height: 700 },
      reducedMotion: 'no-preference',
    });
    p.setDefaultTimeout(90000);
    p.on('pageerror', (e) => report.errors.push(e.message));
    await p.addInitScript(() =>
      window.addEventListener('pointerup', () => (window.released = performance.now()), true),
    );
    await p.route(/\/scene\.ts(?:\?|$)/, async (route) => {
      const response = await route.fetch();
      // Observe the full frame, not the one-pixel material warm-up.
      const source = await response.text();
      const call = 'renderer.render(scene, camera)';
      const i = source.lastIndexOf(call);
      if (i < 0) throw Error('Room render call missing');
      const code = source.slice(0,i) + probe + source.slice(i+call.length);
      await route.fulfill({ response, body: code });
    });
    const wait = (ms) => p.waitForTimeout(ms),
      read = () => p.evaluate(() => window.latest);
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const shot = (name) => p.screenshot({ path: path.join(out, name + '.jpg'), quality: 87 });
    async function room(slug) {
      await p.goto(origin + '/#/rooms/' + slug + '?preview=1');
      await p.waitForFunction(
        (s) => window.latest?.slug === s && Number.isFinite(window.latest.body),
        slug,
      );
      await wait(600);
    }
    async function drag(dx, dy) {
      await p.mouse.move(dx > 400 ? 205 : 540, 330);
      await p.mouse.down();
      await p.mouse.move((dx > 400 ? 205 : 540) + dx, 330 + dy, { steps: 10 });
      await wait(240);
      return read();
    }
    async function release(label) {
      await p.mouse.up();
      await wait(740);
      const rows = await p.evaluate(() =>
        window.samples
          .filter((s) => s.at >= window.released)
          .map((s) => [
            s.at - window.released,
            Math.abs(Math.atan2(Math.sin(s.yaw - s.body), Math.cos(s.yaw - s.body))),
          ]),
      );
      const mid = rows.filter((r) => r[0] > 100 && r[0] < 420);
      const end = rows.find((r) => r[1] < 0.001);
      check(mid.some((r) => r[1] > 0.02) && end?.[0] >= 350 && end[0] < 640, label, {
        settledMs: end?.[0],
        intermediateFrames: mid.length,
      });
    }
    async function sit(id, label) {
      await btn('좌석 목록').click();
      await btn(id + ' 좌석').click();
      await wait(2350);
      const a = await read();
      check(a.seat === id && gap(a.eye, a.expected) < 0.001, label + ' eye', a.eye);
      const held = await drag(-158, 55);
      await p.mouse.up();
      await wait(900);
      const still = await read();
      check(
        angle(held.yaw - a.yaw) < -0.5 &&
          held.pitch > a.pitch &&
          diff(still.yaw, held.yaw) < 0.001 &&
          gap(still.eye, a.eye) < 0.001,
        label + ' seated hold',
      );
      await shot(label + '-seated');
      await btn('시점 나가기').click();
      await wait(1800);
      const stand = await read();
      check(
        !stand.seat && diff(stand.body, stand.yaw) < 0.01 && gap(stand.eye, a.eye) > 0.5,
        label + ' stand',
      );
      await shot(label + '-stand');
    }
    await room('hangang-sunset');
    const spawn = await read();
    check(spawn.length < 1.5, 'wall retracts boom', spawn.length);
    await shot('wall');
    await p.keyboard.down('w');
    await wait(1030);
    await p.keyboard.up('w');
    await wait(700);
    const forward = await read();
    check(
      gap(forward.p, spawn.p) > 1 && forward.length > spawn.length + 0.6,
      'W and clearance recovery',
      forward.length,
    );
    await require('./turn-input.cjs')(p, 'ArrowLeft', 'camera');
    await wait(490);
    const turn = await read();
    await wait(380);
    await wait(650);
    const stop = await read();
    check(
      diff(stop.body, forward.body + Math.PI / 2) < 0.35 &&
        diff(turn.body, stop.body) < 0.01 &&
        diff(stop.yaw, stop.body) < 0.01,
      'left steers continuously and release holds the new heading',
      [forward.body, turn.body, stop.body, stop.yaw],
    );
    await wait(400);
    check(gap((await read()).eye, stop.eye) < 0.002, 'idle stable');
    for (const [dx, dy, label] of [
      [-180, 64, 'left down'],
      [180, -64, 'right up'],
      [618, 0, 'behind'],
    ]) {
      const h = await drag(dx, dy);
      check(
        diff(h.yaw, stop.yaw + dx * 0.005) < 0.04 &&
          Math.abs(h.pitch - stop.pitch - dy * 0.004) < 0.04 &&
          diff(h.body, stop.body) < 0.001,
        label,
      );
      await shot(label.replace(' ', '-'));
      await release(label + ' return');
    }
    await p.keyboard.down('s');
    await wait(1000);
    const start = await read();
    const moving = await drag(-210, 20);
    await release('moving return');
    await p.keyboard.up('s');
    const finish = await read();
    check(
      diff(start.body, moving.body) < 0.01 &&
        diff(finish.body, moving.body) < 0.01 &&
        gap(finish.p, start.p) > 0.25 &&
        diff(moving.yaw, moving.body) > 0.9,
      'moving observation keeps heading',
    );
    await sit('seat_001', 'cafe');
    // Orbit down behind the chair toward the table, well inside the room.
    const desk = await drag(625, 225);
    await shot('table');
    check(desk.length < 2.5, 'table shortens the camera arm', desk.length);
    await release('table return');
    await btn('시선 설정').click();
    const slider = p.locator('.look-settings input[type=range]');
    await slider.fill('0.5');
    await btn('시선 설정 닫기').click();
    const half = await drag(160, 0);
    check(diff(half.yaw, half.body + 0.4) < 0.03, 'half sensitivity');
    await p.mouse.up();
    await wait(630);
    await btn('시선 설정').click();
    await slider.fill('1');
    await btn('시선 설정 닫기').click();
    await p.keyboard.press('e');
    await wait(1400);
    check((await read()).seat === 'seat_001', 'nearby keyboard seating');
    await p.keyboard.press('e');
    await wait(1500);
    await room('louvre-secret-study');
    await sit('seat_001', 'booth');
    const close = await drag(618, 0);
    await shot('partition');
    check(close.length < 1.25, 'closed partition retracts boom', close.length);
    await release('partition return');
    await sit('seat_028', 'squat');
    await p.keyboard.down('d');
    await wait(850);
    await p.keyboard.up('d');
    await wait(750);
    const resumed = await read();
    check(diff(resumed.yaw, resumed.body) < 0.01, 'follow after standing');
    assert.deepEqual(report.errors, []);
    report.pass = true;
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    report.errors.push(e.stack);
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.writeFileSync(path.join(out, 'browser.json'), JSON.stringify(report, null, 2)));
