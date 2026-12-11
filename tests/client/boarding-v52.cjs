const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const os = require('node:os'),
  { execFileSync } = require('node:child_process');
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18386';
const out = path.resolve(__dirname, '../evidence/v52/flight');
fs.mkdirSync(out, { recursive: true });
const runMode = process.argv[2] || 'guest',
  mobile = ['mobile', 'touch-trip'].includes(runMode),
  tablet = runMode === 'tablet',
  retry = runMode === 'retry',
  real = ['trip', 'retry', 'touch-trip'].includes(runMode);
const report = {
    runMode,
    origin,
    started: new Date().toISOString(),
    checks: [],
    network: [],
    errors: [],
  },
  pause = (ms) => new Promise((r) => setTimeout(r, ms));
const width = mobile ? 390 : tablet ? 768 : 1440,
  height = mobile ? 844 : tablet ? 1024 : 900;
const geometry = (file) => path.join(out, runMode + '-' + file + '.png');
let finishCapture;
async function capture(page, act) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-boarding-'));
  const frames = [],
    cdp = await page.context().newCDPSession(page);
  const receive = (event) => {
    void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
    const time = Math.round(1000 * (event.metadata.timestamp ?? Date.now() / 1000));
    if (frames.length && time <= frames.at(-1).t) return;
    const name = 'f' + String(frames.length).padStart(5, '0') + '.jpg';
    fs.writeFileSync(path.join(dir, name), Buffer.from(event.data, 'base64'));
    frames.push({ name, t: time });
  };
  cdp.on('Page.screencastFrame', receive);
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 72,
    maxWidth: 1100,
    maxHeight: 720,
    everyNthFrame: 2,
  });
  try {
    await act();
  } finally {
    await cdp.send('Page.stopScreencast');
    cdp.off('Page.screencastFrame', receive);
    await cdp.detach();
    finishCapture = () => {
      if (frames.length && !report.failure) {
        const list = path.join(dir, 'frames.ffconcat');
        fs.writeFileSync(
          list,
          'ffconcat version 1.0\n' +
            frames
              .map(
                (f, i) =>
                  'file ' +
                  f.name +
                  '\nduration ' +
                  ((frames[i + 1]?.t - f.t || 100) / 1000).toFixed(3),
              )
              .join('\n') +
            '\nfile ' +
            frames.at(-1).name +
            '\n',
        );
        const ff = process.env.ZERO_TEST_FFMPEG || 'ffmpeg',
          filename = 'boarding-continuous.webm';
        execFileSync(
          ff,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-y',
            '-threads',
            '1',
            '-filter_threads',
            '1',
            '-f',
            'concat',
            '-safe',
            '1',
            '-i',
            list,
            '-vf',
            'fps=12,scale=1100:-2',
            '-c:v',
            'libvpx',
            '-deadline',
            'realtime',
            '-cpu-used',
            '8',
            '-threads',
            '2',
            '-b:v',
            '1700k',
            path.join(out, filename),
          ],
          { windowsHide: true },
        );
        execFileSync(
          ff,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-threads',
            '1',
            '-i',
            path.join(out, filename),
            '-f',
            'null',
            '-',
          ],
          { windowsHide: true },
        );
        report.video = {
          filename,
          frames: frames.length,
          elapsedSeconds: (frames.at(-1).t - frames[0].t) / 1000,
          decoded: true,
        };
        fs.unlinkSync(list);
      }
      for (const f of frames) fs.unlinkSync(path.join(dir, f.name));
      fs.rmdirSync(dir);
    };
  }
}
const cameraProbe = `(window.__boardingProbe=(id)=>{
  const dir=camera.getWorldDirection(new THREE.Vector3()),target=root?.getObjectByName('Seat_'+id),r=renderer.domElement.getBoundingClientRect();
  const seatPoint=target?new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3()).project(camera):undefined;
  const authority=new THREE.Raycaster();authority.setFromCamera(new THREE.Vector2(),camera);
  const isVisible=o=>{while(o){if(!o.visible)return false;o=o.parent}return true};
  const hit=root?authority.intersectObject(root,true).find(h=>isVisible(h.object)):undefined;
  const shellVis=name=>root?.getObjectByName(name)?.visible;
  return {camera:camera.position.toArray(),quaternion:camera.quaternion.toArray(),forward:dir.toArray(),mode,selected:state.seat,seatCount:seats.size,root:root?.uuid,renderer:renderer.domElement.dataset.instance||(renderer.domElement.dataset.instance=crypto.randomUUID()),visibleHit:hit?.object.name,top:shellVis('Airframe_OpeningCrown'),ceiling:shellVis('CabinClosed_Ceiling'),rim:shellVis('Airframe_CutEdge'),paper:!!paper,triangles:renderer.info.render.triangles,draws:renderer.info.render.calls,gpu:{...renderer.info.memory},point:seatPoint?{x:r.left+(1+seatPoint.x)*r.width/2,y:r.top+(1-seatPoint.y)*r.height/2}:null};
},(window.__boardingFrames??=[]).push(performance.now()),renderer.render(scene,camera))`;
const diff = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));
async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
  });
  await ctx.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.height === 620 && [450, 1240].includes(this.canvas.width))
        (window.__printedPass ??= []).push(String(args[0]));
      return draw.apply(this, args);
    };
  });
  await ctx.route(/\/boardingScene\.ts(?:\?|$)/, async (route) => {
    const res = await route.fetch(),
      src = await res.text();
    const hook = /renderer\.render\(scene,\s*camera\)/;
    if (!hook.test(src)) throw Error('Missing browser camera observation point');
    await route.fulfill({ response: res, body: src.replace(hook, cameraProbe) });
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(45000);
  p.on('crash', () => report.errors.push('Chrome renderer process crashed'));
  let bookedRoute, issuedAt;
  p.on('response', async (res) => {
    if (
      res.request().method() === 'POST' &&
      /\/trip-drafts\/[^/]+\/ticket$/.test(new URL(res.url()).pathname) &&
      res.ok()
    ) {
      try {
        issuedAt = (await res.json()).ticketIssuedMs;
      } catch {}
    }
  });
  const attempts = [];
  if (retry)
    await p.route('**/api/v1/trip-drafts/*/board-and-start', async (route) => {
      const key = route.request().headers()['idempotency-key'];
      const res = await route.fetch(),
        body = await res.json();
      attempts.push({ key, id: body.id, status: res.status() });
      if (attempts.length === 1) await route.abort('connectionreset');
      else await route.fulfill({ response: res });
    });
  p.on('pageerror', (e) => report.errors.push(e.message));
  p.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if (
      path.endsWith('.glb') ||
      path.endsWith('.mp4') ||
      path.includes('/trip-drafts') ||
      path.includes('/journeys/')
    )
      report.network.push({ path, status: r.status(), method: r.request().method() });
  });
  const cdp = await ctx.newCDPSession(p),
    sample = (id = '') => p.evaluate((id) => window.__boardingProbe(id), id);
  const menu = p.getByRole('button', { name: '좌석표', exact: true });
  const settle = async (mode) => {
    await p.waitForFunction(
      (mode) =>
        window.__boardingProbe?.().mode === mode && !document.querySelector('.boarding-status'),
      mode,
      { timeout: 65000 },
    );
  };
  async function note(stage, withFrame = false) {
    const row = {
      stage,
      ...(await sample()),
      url: p.url(),
      canvases: await p.locator('canvas').count(),
    };
    report.checks.push(row);
    row.viewport = await p.evaluate(() => {
      const rect = (e) => {
        const r = e.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          right: r.right,
          bottom: r.bottom,
        };
      };
      return {
        width: innerWidth,
        height: innerHeight,
        canvas: rect(document.querySelector('.boarding-canvas canvas')),
        actions: [...document.querySelectorAll('.boarding-dock button')].map(rect),
      };
    });
    if (
      row.viewport.actions.some(
        (r) => r.right > row.viewport.width + 1 || r.bottom > row.viewport.height + 1,
      )
    )
      throw Error('Boarding control outside viewport');
    if (withFrame) {
      row.frames = await p.evaluate(async () => {
        const arr = [],
          start = performance.now();
        let last = start;
        await new Promise((done) =>
          requestAnimationFrame(function next(t) {
            if (t > last) arr.push(t - last);
            last = t;
            if (t - start >= 3500) done();
            else requestAnimationFrame(next);
          }),
        );
        const sorted = arr.toSorted((a, b) => a - b),
          gl = document.querySelector('.boarding-canvas canvas').getContext('webgl2'),
          ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
          frames: arr.length,
          elapsedMs: last - start,
          meanFps: (arr.length * 1000) / (last - start),
          p95Ms: sorted[Math.floor(0.95 * arr.length)],
          p99Ms: sorted[Math.floor(0.99 * arr.length)],
          longestMs: sorted.at(-1),
          over50: arr.filter((x) => x > 50).length,
          heapBytes: performance.memory?.usedJSHeapSize,
        };
      });
    }
    console.log(runMode, stage);
    await p.screenshot({ path: geometry(stage), timeout: 60000 });
    return row;
  }
  async function drag(dx, dy) {
    const r = await p.locator('.boarding-canvas canvas').boundingBox(),
      x = r.x + r.width * 0.48,
      y = r.y + r.height * 0.43;
    if (mobile) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, id: 1 }],
      });
      for (let i = 1; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + (dx * i) / 6, y: y + (dy * i) / 6, id: 1 }],
        });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + dx, y + dy, { steps: 8 });
      await p.mouse.up();
    }
    await pause(60);
  }
  async function choose3d(id) {
    const start = await sample(id);
    if (!start.point) throw Error('Missing actual GLB seat ' + id);
    const { x, y } = start.point;
    if (mobile) {
      await p.touchscreen.tap(x, y);
      await settle('seated');
    } else {
      await p.mouse.move(x, y);
      let found = await p
        .locator('.seat-pin')
        .textContent({ timeout: 1200 })
        .catch(() => '');
      for (const delta of [
        [0, -5],
        [4, -7],
        [-5, -8],
        [6, 4],
        [-7, 2],
      ]) {
        if (found === id) break;
        await p.mouse.move(x + delta[0], y + delta[1]);
        found = await p
          .locator('.seat-pin')
          .textContent({ timeout: 600 })
          .catch(() => '');
      }
      if (found !== id) throw Error('Projected seat ' + id + ' actually hovers ' + found);
      await p.mouse.down();
      await p.mouse.up();
      await settle('seated');
    }
    const landed = await sample();
    if (landed.selected !== id) throw Error('3D hit selected ' + landed.selected + ' not ' + id);
  }
  async function tear(withInterrupted = false) {
    const line = p.locator('.tear-track');
    const rect = await line.boundingBox();
    if (!rect || rect.width < 44) throw Error('Missing accessible tear target');
    const x = rect.x + rect.width / 2,
      start = rect.y + 22,
      end = rect.y + rect.height - 22;
    const pointer = async (type, y) => {
      if (mobile) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touch' + { down: 'Start', move: 'Move', up: 'End', cancel: 'Cancel' }[type],
          touchPoints: ['down', 'move'].includes(type) ? [{ x, y, id: 2 }] : [],
        });
      } else if (type === 'down') {
        await p.mouse.move(x, y);
        await p.mouse.down();
      } else if (type === 'move') await p.mouse.move(x, y);
      else await p.mouse.up();
    };
    await pointer('down', end);
    await pointer('up', end);
    if ((await p.locator('.tear-count').innerText()).trim() !== '0 / 32')
      throw Error('Endpoint-only completed tear');
    await pointer('down', start);
    for (let i = 1; i <= 32; i++) {
      const y = start + ((end - start) * i) / 32;
      await pointer('move', y);
      if (i === 16 && withInterrupted) {
        await pointer(mobile ? 'cancel' : 'up', y);
        await pause(120);
        await p.screenshot({ path: geometry('half-torn') });
        await pointer('down', y);
      }
    }
    await pointer('up', end);
  }
  let testJourney;
  try {
    await p.goto(origin + '/#/flight');
    if (real) {
      const login = await p.evaluate(async (seed) => {
        const c = await (await fetch('/api/v1/auth/csrf')).json();
        const r = await fetch('/api/v1/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': c.token },
          body: JSON.stringify({
            email: 'cinema-' + seed + '@example.invalid',
            password: crypto.randomUUID(),
            nickname: '승객' + seed,
          }),
        });
        return r.status;
      }, Date.now().toString(36));
      if (login !== 200) throw Error('Test account signup ' + login);
      await p.reload();
    }
    const run = async () => {
      if (real) {
        const routes = await p.evaluate(async () => await (await fetch('/api/v1/routes')).json());
        const dest = retry
          ? 'CDG'
          : ['LAX', 'SFO', 'HNL', 'SEA', 'JFK', 'YVR'].find((code) =>
              routes.some((r) => r.arrivalAirport === code),
            ) || 'CDG';
        bookedRoute = routes.find((r) => r.arrivalAirport === dest);
        if (!bookedRoute) throw Error('Verified route unavailable');
        await p.locator('input[type=number]').first().fill(String(bookedRoute.durationMinutes));
        await p.locator('input[type=search]').fill(dest);
        await p
          .getByRole('button', { name: new RegExp('ICN → ' + dest) })
          .first()
          .click();
      } else await p.getByRole('button', { name: /항공기 미리보기|기체·좌석 미리보기/ }).click();
      await settle('exterior');
      const exterior = await note('exterior', !real);
      await p.evaluate(() => (window.__boardingFrames = []));
      await p.getByRole('button', { name: '객실 단면 보기' }).click();
      await settle('cutaway');
      const cut = await note('cutaway', !real);
      if (
        exterior.root !== cut.root ||
        exterior.renderer !== cut.renderer ||
        cut.seatCount !== 72 ||
        cut.top !== false ||
        cut.rim !== true
      )
        throw Error('Integrated opening mismatch');
      report.openFrames = await p.evaluate(() => window.__boardingFrames.splice(0));
      await choose3d(mobile ? '06C' : '05A');
      const seated = await note('seated', !real);
      report.approachFrames = await p.evaluate(() => window.__boardingFrames.splice(0));
      if (!seated.ceiling || seated.root !== cut.root) throw Error('Invalid seated 3D shell');
      if (!real) {
        const dirs = {};
        for (const [name, x, y] of [
          ['left', -61, 0],
          ['right', 61, 0],
          ['down', 0, 55],
          ['up', 0, -55],
        ]) {
          await p.getByRole('button', { name: '시선 정면으로' }).click();
          const base = await sample();
          await drag(x, y);
          const next = await sample();
          const horizontal = base.forward[0] * next.forward[2] - base.forward[2] * next.forward[0],
            vertical = next.forward[1] - base.forward[1];
          if (
            diff(next.camera, base.camera) > 0.001 ||
            (name === 'left' && horizontal <= 0.04) ||
            (name === 'right' && horizontal >= -0.04) ||
            (name === 'down' && vertical <= 0.04) ||
            (name === 'up' && vertical >= -0.04)
          )
            throw Error('Incorrect inverse look ' + name + ' ' + horizontal + ' ' + vertical);
          dirs[name] = { horizontal, vertical, hit: next.visibleHit, forward: next.forward };
        }
        report.directions = dirs;
        await p.getByRole('button', { name: '시선 정면으로' }).click();
        const before = await sample();
        await p.getByRole('button', { name: '전체화면', exact: true }).click();
        await pause(150);
        const full = await sample();
        if (
          diff(before.camera, full.camera) > 0.001 ||
          diff(before.quaternion, full.quaternion) > 0.001
        )
          throw Error('Fullscreen moved eye');
        await p.getByRole('button', { name: /전체화면 종료|몰입 모드 종료/ }).click();
        await p.getByRole('button', { name: '객실 전체 보기' }).click();
        await settle('cutaway');
        await menu.click();
        if ((await p.locator('.plane-seats button').count()) !== 72)
          throw Error('Keyboard map missing seats');
        await p.getByRole('button', { name: '12F', exact: true }).focus();
        await p.keyboard.press('Enter');
        await menu.click();
        await p.getByRole('button', { name: '03A', exact: true }).click();
        await settle('seated');
        if ((await sample()).selected !== '03A') throw Error('Old seat transition won');
      }
      const atSeat = await sample();
      await p.getByRole('button', { name: /좌석 확정/ }).click();
      await p.locator('.tear-track').waitFor();
      const ticket = await note('ticket', !real);
      if (
        !ticket.paper ||
        ticket.canvases !== 1 ||
        ticket.renderer !== exterior.renderer ||
        diff(ticket.camera, atSeat.camera) > 0.001 ||
        diff(ticket.quaternion, atSeat.quaternion) > 0.001
      )
        throw Error('Ticket reset camera or renderer');
      if (real) {
        const print = await p.evaluate(() => window.__printedPass ?? []);
        const stamp = (ms, tz) =>
          new Intl.DateTimeFormat('ko-KR', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: tz,
          }).format(ms);
        const a = bookedRoute.originAirportInfo,
          b = bookedRoute.arrivalAirportInfo;
        if (!issuedAt || !a?.timeZone || !b?.timeZone)
          throw Error('Missing authoritative ticket timestamp or airport zone');
        const departure = stamp(issuedAt, a.timeZone),
          arrival = stamp(issuedAt + bookedRoute.representativeDurationSeconds * 1000, b.timeZone);
        report.printed = {
          departure,
          arrival,
          origin: a.iata,
          destination: b.iata,
          fromZone: a.timeZone,
          toZone: b.timeZone,
          serverIssuedMs: issuedAt,
          representativeSeconds: bookedRoute.representativeDurationSeconds,
          printedDeparture: print.includes(departure),
          printedArrival: print.includes(arrival),
          printedFlight: print.includes(bookedRoute.flightNumber),
          printedSeat: print.includes(ticket.selected),
        };
        if (
          !report.printed.printedDeparture ||
          !report.printed.printedArrival ||
          !report.printed.printedSeat ||
          !report.printed.printedFlight
        )
          throw Error(
            'Printed pass differs from issued journey data: ' + JSON.stringify(report.printed),
          );
        // Release Playwright Fetch interception before the decoder makes its HTTP range requests.
        // The loaded Three scene retains the camera observation hook. The retry test owns a page route.
        await ctx.unrouteAll({ behavior: 'wait' });
      }
      if (retry) {
        await p.getByRole('button', { name: /탑승권 절취 · 출발/ }).focus();
        await p.keyboard.press('Enter');
        await p.getByRole('alert').waitFor();
        await note('approved-response-lost');
        if (!attempts[0]?.id || attempts[0].status !== 200)
          throw Error('Server did not approve first attempt');
        await p.getByRole('button', { name: /출발 다시 시도/ }).click();
      } else await tear(!real || mobile);
      if (!real) {
        await p.getByRole('button', { name: '절취 완료', exact: true }).waitFor();
        await note('torn');
        return;
      }
      const media = async () =>
        p.evaluate(() =>
          Array.from(document.querySelectorAll('video'), (v) => ({
            src: v.currentSrc,
            ready: v.readyState,
            network: v.networkState,
            time: v.currentTime,
            error: v.error?.code,
            paused: v.paused,
          })),
        );
      for (let n = 0; n < 10; n++) {
        if ((await media()).some((v) => v.time > 0.1 && !v.error)) break;
        const action = p
          .getByRole('button', { name: /직접 재생|다시 시도|버퍼링 중 · 다시 불러오기/ })
          .first();
        if ((n === 2 || n === 6) && (await action.isVisible())) await action.click();
        await pause(1200);
      }
      report.media = await media();
      if (!report.media.some((v) => v.time > 0.1 && !v.error))
        throw Error('No decoded flight video ' + JSON.stringify(report.media));
      const session = await p.evaluate(
        async () => await (await fetch('/api/v1/me/active-state')).json(),
      );
      testJourney = session.journey;
      report.journey = {
        id: session.journey?.id,
        focusId: session.focus?.id,
        seat: session.journey?.seatId,
        durationMs: session.journey?.routeDurationMs,
      };
      if (!session.journey || !session.focus) throw Error('Server journey or focus missing');
      if (retry) {
        report.retry = {
          attempts: attempts.length,
          sameKey: attempts[0].key === attempts[1]?.key,
          sameJourney: attempts.every((a) => a.id === session.journey.id),
        };
        if (!report.retry.sameKey || !report.retry.sameJourney)
          throw Error('Retried boarding duplicated journey');
      }
      await pause(1800);
      await p.screenshot({ path: geometry('airborne') });
    };
    if (runMode === 'trip') await capture(p, run);
    else await run();
  } catch (e) {
    report.failure = String(e);
    report.screen = await p
      .locator('body')
      .innerText()
      .catch(() => null);
    report.overlay = await p
      .evaluate(
        () =>
          document.querySelector('vite-error-overlay')?.shadowRoot?.querySelector('.message-body')
            ?.textContent,
      )
      .catch(() => null);
    process.exitCode = 1;
  } finally {
    if (real) {
      report.cleanup = await p
        .evaluate(async () => {
          const c = await (await fetch('/api/v1/auth/csrf')).json(),
            st = await (await fetch('/api/v1/me/active-state')).json();
          const act = async (url, v) => {
            const r = await fetch('/api/v1' + url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-CSRF-TOKEN': c.token,
                'Idempotency-Key': crypto.randomUUID(),
              },
              body: JSON.stringify({ expectedVersion: v }),
            });
            return r.status;
          };
          const out = {};
          if (st.journey)
            out.cancel = await act('/journeys/' + st.journey.id + '/cancel', st.journey.version);
          if (st.focus)
            out.end = await act('/focus-sessions/' + st.focus.id + '/end', st.focus.version);
          return out;
        })
        .catch(() => null);
    }
    await browser.close();
    if (finishCapture)
      try {
        finishCapture();
      } catch (e) {
        report.failure = 'Recording ' + String(e);
        process.exitCode = 1;
      }
    report.finished = new Date().toISOString();
    fs.writeFileSync(path.join(out, runMode + '.json'), JSON.stringify(report, null, 2));
    console.log(
      JSON.stringify({
        runMode,
        stages: report.checks.map((k) => k.stage),
        failure: report.failure,
        errors: report.errors,
        video: report.video,
        cleanup: report.cleanup,
      }),
    );
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
