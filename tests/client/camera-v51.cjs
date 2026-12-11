const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(__dirname, '../evidence/v51/camera');
fs.mkdirSync(out, { recursive: true });
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
const phase = process.env.ZERO_CAMERA_BASELINE === '1' ? 'before' : 'after';
const exteriorOnly = process.env.ZERO_EXTERIOR_ONLY === '1';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { phase, startedAt: new Date().toISOString(), checks: [], rooms: [], errors: [] };
async function capture(c, page, name, run, prefix = phase) {
  const os = require('node:os'),
    { execFileSync } = require('node:child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zerokm-camera-')),
    frames = [];
  let running = true;
  const take = async () => {
    while (running) {
      const file = 'frame-' + String(frames.length).padStart(5, '0') + '.jpg';
      await page.screenshot({ path: path.join(tmp, file), type: 'jpeg', quality: 60 });
      frames.push({ file, at: Date.now() });
      await wait(90);
    }
  };
  const shots = take();
  try {
    await run();
  } finally {
    running = false;
    await shots;
    if (frames.length < 2) throw Error('Recording has too few composited frames');
    const entries = frames.flatMap((f, i) => [
      'file ' + f.file,
      'duration ' + ((frames[i + 1]?.at - f.at || 120) / 1000).toFixed(3),
    ]);
    const list = path.join(tmp, 'frames.ffconcat');
    fs.writeFileSync(
      list,
      'ffconcat version 1.0\n' + entries.join('\n') + '\nfile ' + frames.at(-1).file + '\n',
    );
    const file = path.join(out, prefix + '-' + name + '.webm');
    try {
      execFileSync(
        process.env.ZERO_TEST_FFMPEG || 'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-f',
          'concat',
          '-safe',
          '1',
          '-i',
          list,
          '-vf',
          'fps=10,scale=960:600:force_original_aspect_ratio=decrease,pad=960:600:(ow-iw)/2:(oh-ih)/2',
          '-c:v',
          'libvpx',
          '-b:v',
          '1100k',
          '-deadline',
          'realtime',
          '-cpu-used',
          '8',
          '-threads',
          '1',
          file,
        ],
        { windowsHide: true },
      );
      execFileSync(
        process.env.ZERO_TEST_FFMPEG || 'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'null', '-'],
        { windowsHide: true },
      );
      (results.recordings ??= []).push({
        file: path.basename(file),
        captureFrames: frames.length,
        bytes: fs.statSync(file).size,
        measuredSeconds: (frames.at(-1).at - frames[0].at) / 1000,
        decoded: true,
      });
    } finally {
      for (const f of frames) fs.unlinkSync(path.join(tmp, f.file));
      fs.unlinkSync(list);
      fs.rmdirSync(tmp);
    }
  }
}
async function main() {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const c = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  // A browser-test-only observer reads the same Three camera that is about to render.
  // Data collection is absent from the shipped application.
  await c.route(/\/(ModelView\.vue|scene\.ts)(\?|$)/, async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const interior = route.request().url().includes('ModelView.vue')
      ? "scene.getObjectByName('CabinClosed_Ceiling')?.visible??null"
      : 'null';
    if (exteriorOnly && phase === 'after') {
      body = body.replace(
        /eye\.set\(1\.28,\s*-0\.36,\s*-1\.02\)/,
        '(window.__frontInspection ? eye.set(0, 0.04, -1) : eye.set(1.28, -0.36, -1.02))',
      );
    }
    body = body.replaceAll(
      'renderer.render(scene, camera)',
      '(window.__cameraPose = {position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),stamp:performance.now(),interiorVisible:' +
        interior +
        '}, renderer.render(scene, camera))',
    );
    await route.fulfill({ response, body });
  });
  const p = await c.newPage();
  let exteriorResponse;
  if (exteriorOnly) {
    p.on('response', (response) => {
      if (new URL(response.url()).pathname === '/models/aircraft-exterior.glb')
        exteriorResponse = response;
    });
  }
  p.setDefaultTimeout(50000);
  p.on('pageerror', (e) => results.errors.push(e.message));
  async function pose() {
    const result = await p.evaluate(() => window.__cameraPose);
    if (!result) throw Error('No Three camera pose recorded');
    return result;
  }
  async function sample(action) {
    await wait(750);
    const v = {
      action,
      seat: await p
        .locator('.plane-seats button.selected')
        .textContent()
        .catch(() => null),
      pose: await pose(),
    };
    results.checks.push(v);
    return v;
  }
  try {
    await p.goto(origin + '/#/flight');
    await p.getByRole('button', { name: /기체·좌석 미리보기/ }).click();
    if (exteriorOnly) {
      await p.waitForFunction(
        () =>
          document.querySelector('.model-frame[data-model="aircraft-exterior"] canvas') &&
          !document.querySelector('.model-frame small') &&
          window.__cameraPose,
      );
      if (!exteriorResponse?.ok())
        throw Error('The exterior GLB was not delivered to this browser');
      const bytes = await exteriorResponse.body();
      const deliveredSha256 = require('node:crypto')
        .createHash('sha256')
        .update(bytes)
        .digest('hex');
      const manifest = await (
        await p.request.get(origin + '/models/aircraft-exterior.json')
      ).json();
      if (deliveredSha256 !== manifest.sha256)
        throw Error('Exterior GLB does not match the served manifest');
      results.checks.push({
        action: 'exterior-1440',
        glb: {
          status: exteriorResponse.status(),
          bytes: bytes.length,
          sha256: deliveredSha256,
          manifestSha256: manifest.sha256,
        },
        pose: await pose(),
        viewport: p.viewportSize(),
        frame: await p.locator('.model-frame').boundingBox(),
      });
      const png = await p.screenshot({ path: path.join(out, phase + '-exterior.png') });
      if (phase === 'after') {
        fs.writeFileSync(path.join(out, 'after-exterior-reference.png'), png);
        await p.evaluate(() => {
          window.__frontInspection = true;
        });
        await p.setViewportSize({ width: 1100, height: 800 });
        await p.waitForFunction(() => Math.abs(window.__cameraPose?.position[0]) < 0.04);
        await p.setViewportSize({ width: 1440, height: 900 });
        await p.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        results.checks.push({
          action: 'inspection-only-front-1440',
          pose: await pose(),
          viewport: p.viewportSize(),
        });
        await p.screenshot({ path: path.join(out, 'after-exterior-front.png') });
        if (process.env.ZERO_EXTERIOR_VIDEO === '1') {
          await p.evaluate(() => {
            window.__frontInspection = false;
          });
          await p.setViewportSize({ width: 1100, height: 800 });
          await p.waitForFunction(() => window.__cameraPose?.position[0] > 1);
          await p.setViewportSize({ width: 1440, height: 900 });
          await capture(
            c,
            p,
            'exterior',
            async () => {
              await wait(1100);
              await p.getByRole('button', { name: '객실 단면 보기' }).click();
              await p.waitForFunction(
                () =>
                  document.querySelector('.model-frame[data-model="aircraft-cabin"] canvas') &&
                  !document.querySelector('.model-frame small'),
              );
              await wait(750);
              await p.getByRole('button', { name: '06C', exact: true }).click();
              await p.getByRole('button', { name: '시선 정면으로', exact: true }).waitFor();
              await wait(1500);
              const final = await pose();
              if (!final.interiorVisible) throw Error('Missing seated interior');
              results.checks.push({ action: 'final-exterior-to-06C', pose: final });
            },
            'final',
          );
        }
      }
      return;
    }
    await p.getByRole('button', { name: '객실 단면 보기' }).click();
    await p.locator('.model-frame canvas').waitFor();
    if (phase === 'before')
      await p.waitForFunction(() => !document.querySelector('.model-frame small'));
    await capture(c, p, 'cabin', async () => {
      await p.getByRole('button', { name: '06C', exact: true }).click();
      if (phase === 'after')
        await p
          .getByRole('button', { name: '시선 정면으로', exact: true })
          .waitFor({ timeout: 90000 });
      await sample('seat-06C');
      await p.screenshot({ path: path.join(out, phase + '-06C.png') });
      const r = await p.locator('.model-frame canvas').boundingBox(),
        point = (x, y) => [r.x + r.width * x, r.y + r.height * y];
      for (const [x, y] of [
        [0.5, 0.55],
        [0.2, 0.65],
        [0.75, 0.7],
      ]) {
        await p.mouse.click(...point(x, y));
        await sample('click ' + x + ',' + y);
      }
      await p.mouse.dblclick(...point(0.6, 0.65));
      await sample('double click');
      await p.mouse.move(...point(0.35, 0.52));
      await p.mouse.down();
      await p.mouse.move(...point(0.64, 0.58), { steps: 9 });
      await p.mouse.up();
      await sample('look drag');
      await p.mouse.wheel(0, 180);
      await sample('wheel');
      if (phase === 'after') {
        const original = results.checks[0].pose;
        if (
          results.checks.some(
            (c) =>
              c.seat !== '06C' ||
              Math.hypot(...c.pose.position.map((v, i) => v - original.position[i])) > 0.00001,
          )
        )
          throw Error('Seated camera or seat changed on incidental input');
        const turned = results.checks.find((r) => r.action === 'look drag').pose.quaternion;
        if (Math.hypot(...turned.map((v, i) => v - original.quaternion[i])) < 0.05)
          throw Error('Drag did not rotate camera');
        await p.getByRole('button', { name: '시선 정면으로', exact: true }).click();
        const reset = await sample('reset');
        if (
          Math.hypot(...reset.pose.quaternion.map((v, i) => v - original.quaternion[i])) > 0.00001
        )
          throw Error('Neutral direction changed');
        for (const label of ['전체화면', '전체화면 종료']) {
          await p.getByRole('button', { name: label, exact: true }).click();
          await sample(label);
        }
      }
      await p.getByRole('button', { name: '객실 전체 보기' }).click();
      if (phase === 'after') {
        await wait(650);
        if ((await pose()).interiorVisible !== false)
          throw Error('Interior shell blocks cabin overview');
      }
      await p.getByRole('button', { name: '12F', exact: true }).click();
      await sample('seat-12F');
      if (phase === 'after') await p.screenshot({ path: path.join(out, 'after-12F.png') });
      await p.setViewportSize({ width: 1200, height: 800 });
      await sample('resize');
      if (phase === 'after') {
        for (const id of ['01A', '01D', '12F', '03A'])
          await p.getByRole('button', { name: id, exact: true }).click({ force: true });
        const last = await sample('rapid seat picks, final 03A');
        if (last.pose.interiorVisible !== true) throw Error('Seated interior ceiling missing');
        await p.screenshot({ path: path.join(out, 'after-03A.png') });
        const expected = await p.evaluate(
          async () =>
            (await (await fetch('/models/aircraft-cabin.json')).json()).seats.find(
              (s) => s.seatId === '03A',
            ).camera,
        );
        if (
          last.seat !== '03A' ||
          Math.hypot(...expected.map((v, i) => v - last.pose.position[i])) > 0.00001
        )
          throw Error('Stale transition changed final seat');
      }
    });
    if (phase === 'after') {
      const cdp = await c.newCDPSession(p);
      await p.setViewportSize({ width: 390, height: 844 });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 });
      await p.locator('.model-frame canvas').scrollIntoViewIfNeeded();
      const r = await p.locator('.model-frame canvas').boundingBox(),
        x = r.x + r.width * 0.38,
        y = r.y + r.height * 0.41;
      const initial = await pose();
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, id: 1 }],
      });
      for (let i = 1; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + i * 10, y: y + i * 3, id: 1 }],
        });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await wait(200);
      const turned = await pose();
      await p.mouse.move(x + 80, y + 60);
      await wait(300);
      const released = await pose();
      const diff = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
      if (
        diff(initial.position, turned.position) > 0.00001 ||
        diff(initial.quaternion, turned.quaternion) < 0.05 ||
        diff(turned.quaternion, released.quaternion) > 0.00001
      )
        throw Error('Touch cancel did not preserve seated look');
      await p.screenshot({ path: path.join(out, 'after-mobile-seat.png') });
      results.touch = { device: 'Chrome touch emulation 390x844', initial, turned, released };
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await cdp.detach();
    }
    await p.setViewportSize({ width: 1440, height: 900 });
    const slugs = ['hangang-sunset', 'gwangalli-ocean', 'eiffel-atelier', 'louvre-secret-study'];
    for (const slug of process.env.ZERO_CABIN_ONLY === '1' ? [] : slugs) {
      await p.goto(origin + '/#/rooms/' + slug + '?preview=1');
      await p.reload();
      await p.locator('.viewport canvas').waitFor();
      await p.waitForFunction(() => !document.querySelector('.room-loading'));
      const testRoom = async () => {
        const row = { slug, standing: await pose() };
        await p.keyboard.down('w');
        await wait(600);
        await p.keyboard.up('w');
        await wait(400);
        row.walk = await pose();
        const r = await p.locator('.viewport canvas').boundingBox();
        const drag = async () => {
          await p.mouse.move(r.x + r.width * 0.4, r.y + r.height * 0.45);
          await p.mouse.down();
          await p.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.48, { steps: 10 });
          await p.mouse.up();
          await wait(500);
        };
        await drag();
        row.standingDrag = await pose();
        await p.getByRole('button', { name: '좌석 목록' }).click();
        await p.getByRole('button', { name: 'seat_001 좌석' }).click();
        await wait(1700);
        row.seated = await pose();
        await drag();
        row.seatedDrag = await pose();
        if (phase === 'after') {
          if (
            Math.hypot(...row.seated.position.map((v, i) => v - row.seatedDrag.position[i])) > 0.001
          )
            throw Error('Café eye moved while seated');
          if (
            Math.hypot(...row.seated.quaternion.map((v, i) => v - row.seatedDrag.quaternion[i])) <
            0.06
          )
            throw Error('Café drag did not rotate view');
        }
        await p.screenshot({ path: path.join(out, phase + '-' + slug + '-seat.png') });
        await p.getByRole('button', { name: '시점 나가기' }).click();
        await wait(650);
        row.stood = await pose();
        results.rooms.push(row);
      };
      if (slug === slugs[0]) await capture(c, p, 'cafe', testRoom);
      else await testRoom();
    }
  } catch (e) {
    results.failure = String(e);
    results.overlay = await p
      .evaluate(
        () =>
          document.querySelector('vite-error-overlay')?.shadowRoot?.querySelector('.message-body')
            ?.textContent || null,
      )
      .catch(() => null);
    results.screen = await p
      .locator('body')
      .innerText()
      .catch(() => null);
    process.exitCode = 1;
  } finally {
    results.finishedAt = new Date().toISOString();
    fs.writeFileSync(
      path.join(
        out,
        phase +
          (exteriorOnly
            ? '-exterior-camera.json'
            : process.env.ZERO_CABIN_ONLY === '1'
              ? '-cabin-camera.json'
              : '-camera.json'),
      ),
      JSON.stringify(results, null, 2),
    );
    console.log(JSON.stringify(results));
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
