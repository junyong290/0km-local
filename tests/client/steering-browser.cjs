const fs = require('fs'),
  path = require('path'),
  { chromium } = require('playwright-core'),
  dir = path.resolve(process.argv[2] || 'tests/evidence/steering'),
  base = (process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18388') + '/#/rooms/',
  wait = (n) => new Promise((r) => setTimeout(r, n)),
  diff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)),
  report = [],
  frames = [];
fs.mkdirSync(dir, { recursive: true });
(async () => {
  let b = await chromium.launch({ channel: 'chrome', timeout: 120000 });
  try {
    let p = await b.newPage({ viewport: { width: 1100, height: 700 } });
    p.setDefaultTimeout(90000);
    p.on('pageerror', (e) => {
      console.error(e);
      process.exitCode = 1;
    });
    await p.route(/\/scene\.ts(?:\?|$)/, async (r) => {
      let v = await r.fetch();
      await r.fulfill({
        response: v,
        body: (await v.text()).replace(
          /renderer\.render\(scene, camera\)/,
          '(window.trace??=[]).push(window.t={time:performance.now(),x:visual.x,z:visual.z,y:facing,body:heading.body,cam:heading.yaw,eye:camera.position.toArray(),slug:layout.slug});renderer.render(scene,camera)',
        ),
      });
    });
    const open = async (s) => {
      await p.goto('about:blank');
      await p.goto(base + s + '?preview=1');
      await p.waitForFunction((s) => window.t?.slug === s, s);
      await wait(700);
    };
    await open('hangang-sunset');
    let c = await p.context().newCDPSession(p);
    if (process.argv[3]) {
      c.on('Page.screencastFrame', (e) => {
        c.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
        let f = 'f' + frames.length + '.jpg';
        fs.writeFile(path.join(dir, f), Buffer.from(e.data, 'base64'), (err) => {
          if (err) throw err;
        });
        frames.push([f, e.metadata.timestamp]);
      });
      await c.send('Page.startScreencast', { format: 'jpeg', quality: 81 });
    }
    let label = (t) =>
      p.evaluate((t) => {
        let e =
          document.querySelector('#label') ||
          document.body.appendChild(document.createElement('div'));
        e.id = 'label';
        e.style.cssText =
          'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:99999;background:#102f2ded;color:white;border-radius:24px;padding:9px 17px;font:600 16px Malgun Gothic;pointer-events:none';
        e.textContent = t;
      }, t);
    let k = p.keyboard,
      m = p.mouse,
      read = () => p.evaluate(() => window.t),
      press = async (key, ms) => {
        await k.down(key);
        await wait(ms);
        await k.up(key);
      },
      check = (n, ok, d) => {
        report.push({ n, ok, d });
        console.log(n, ok, d);
        if (!ok) process.exitCode = 1;
      },
      heading = (a, b) => Math.atan2(a.x - b.x, a.z - b.z),
      dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    await label('W 전진 → W + A 회전');
    // Drive a short arc in the entrance aisle. Browser-frame key timing keeps
    // recording and transport latency from extending the arc into a wall.
    await p.evaluate(() => {
      const start = window.t;
      let released,
        steering = false;
      const key = (type, k) =>
        document.body.dispatchEvent(
          new KeyboardEvent(type, { key: k, code: 'Key' + k.toUpperCase(), bubbles: true }),
        );
      function sample() {
        const t = window.t;
        if (!steering && Math.hypot(t.x - start.x, t.z - start.z) > 0.27) {
          steering = true;
          key('keydown', 'a');
        }
        if (!released && t.y - start.y > 1.02) {
          key('keyup', 'a');
          released = t;
          document.querySelector('#label').textContent = 'A를 놓고 W만 유지';
        }
        if (released && Math.hypot(t.x - released.x, t.z - released.z) > 0.93) {
          key('keyup', 'w');
          window.arc = [start, released, t];
          return;
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await k.down('w');
    await p.waitForFunction(() => window.arc);
    let [a, b1, z] = await p.evaluate(() => window.arc);
    await k.up('w');
    check(
      'A',
      Math.abs(diff(z.y, b1.y)) < 0.02 &&
        diff(z.y, a.y) > 0.35 &&
        Math.abs(diff(heading(b1, z), z.y)) < 0.06 &&
        dist(b1, z) > 0.4,
      [a.y, b1.y, z.y],
    );
    await wait(450);
    a = await read();
    await label('→ 제자리 회전 후 ↑ 전진');
    await require('./turn-input.cjs')(p, 'ArrowRight', 'trace');
    await wait(580);
    b1 = await read();
    await press('ArrowUp', 180);
    await wait(460);
    z = await read();
    check(
      'B',
      dist(a, b1) < 0.03 &&
        Math.abs(diff(b1.y - a.y, -Math.PI / 2)) < 0.35 &&
        dist(b1, z) > 0.12 &&
        Math.abs(diff(heading(b1, z), b1.y)) < 0.08,
      [b1.y - a.y, dist(a, b1)],
    );
    await open('hangang-sunset');
    await label('뒤를 보는 동안 W 전진');
    await m.move(185, 350);
    await m.down();
    await m.move(811, 350, { steps: 20 });
    await wait(400);
    a = await read();
    await press('w', 420);
    await wait(480);
    z = await read();
    check(
      'C',
      Math.abs(diff(a.cam, a.y)) > 2.9 && Math.abs(diff(heading(a, z), a.y)) < 0.08,
      dist(a, z),
    );
    await label('마우스 놓기 · 몸은 그대로');
    await p.evaluate(() =>
      document.addEventListener('pointerup', () => (window.up = performance.now()), {
        once: true,
        capture: true,
      }),
    );
    await m.up();
    await wait(850);
    b1 = await read();
    let ms = await p.evaluate(
      () =>
        window.trace.find((t) => t.time >= window.up && Math.cos(t.y - t.cam) > 0.999999)?.time -
        window.up,
    );
    check('D', dist(z, b1) < 0.02 && Math.abs(diff(z.y, b1.y)) < 0.001 && ms > 350 && ms < 650, ms);
    // Start the full rotation in the clear entrance aisle. The previous
    // route can finish against a table where sliding changes displacement.
    await open('hangang-sunset');
    b1 = await read();
    await label('입구에서 A 한 바퀴 회전 후 전진');
    await p.evaluate(() => (window.spin = window.trace.length));
    await require('./turn-input.cjs')(p, 'a', 'trace', 2 * Math.PI);
    await wait(550);
    a = await read();
    await press('w', 420);
    await wait(420);
    z = await read();
    check(
      'F',
      (await p.evaluate(() =>
        window.trace
          .slice(window.spin)
          .every(
            (t, i, r) =>
              !i || Math.atan2(Math.sin(t.y - r[i - 1].y), Math.cos(t.y - r[i - 1].y)) >= -1e-6,
          ),
      )) && Math.abs(diff(heading(a, z), a.y)) < 0.08,
      [a.y, b1.y, dist(a, z), diff(heading(a, z), a.y)],
    );

    if (process.argv[3]) await c.send('Page.stopScreencast');
    for (let s of ['hangang-sunset', 'gwangalli-ocean', 'eiffel-atelier', 'louvre-secret-study']) {
      await open(s);
      await p.evaluate(() => (window.trace = []));
      await label('벽을 따라 이동 · ' + s);
      await k.down('s');
      await press('d', 300);
      await press('a', 450);
      await wait(820);
      await k.up('s');
      await wait(520);
      await k.down('w');
      await press('a', 210);
      await press('d', 260);
      await wait(2700);
      await k.up('w');
      await wait(410);
      let rows = await p.evaluate((s) => window.trace.filter((t) => t.slug === s), s),
        l = require(path.resolve('client/public/models/' + s + '.json')),
        w = l.walkBounds;
      check(
        'E ' + s,
        rows.length > 20 &&
          rows.every(
            (t) =>
              [...l.colliders, ...(l.fixtureBounds ?? [])].every(
                (o) =>
                  Math.hypot(
                    Math.max(o.minX - t.x, 0, t.x - o.maxX),
                    Math.max(o.minZ - t.z, 0, t.z - o.maxZ),
                  ) >= 0.2599,
              ) &&
              t.x >= w.minX &&
              t.x <= w.maxX &&
              t.z >= w.minZ &&
              t.z <= w.maxZ &&
              t.eye[0] >= w.minX - 0.28 &&
              t.eye[0] <= w.maxX + 0.28 &&
              t.eye[2] >= w.minZ - 0.28 &&
              t.eye[2] <= w.maxZ + 0.28,
          ),
        rows.length,
      );
      await p.screenshot({ path: dir + '/' + s + '.jpg' });
    }
  } finally {
    fs.writeFileSync(dir + '/results.json', JSON.stringify(report, null, 2));
    fs.writeFileSync(dir + '/frames.json', JSON.stringify(frames));
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
