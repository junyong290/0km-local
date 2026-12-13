const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const origin = process.env.ZERO_RECONNECT_ORIGIN || 'http://127.0.0.1:18390';
const out = path.resolve('work/service/reconnect');
const report = {
  origin,
  testApi: process.env.ZERO_RECONNECT_API || null,
  testDatabasePort: Number(process.env.ZERO_RECONNECT_DB_PORT) || null,
  accountsCreated: 0,
  startedAt: new Date().toISOString(),
  cleanup: [],
  errors: [],
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const delta = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Chrome forwards both sockets to the real server. Only A's additional key repeats
// are held during the single-input check. B's socket, server data and animation run normally.
function socketProbe() {
  const trace = (window.roomTrace = {
    batches: [],
    seats: [],
    sent: [],
    held: 0,
    isolateFirst: false,
    subject: '',
    poses: [],
    snapshots: [],
  });
  const now = () => performance.timeOrigin + performance.now();
  const original = window.WebSocket;
  function body(frame) {
    if (typeof frame !== 'string') return null;
    const split = frame.replaceAll('\r\n', '\n').trimStart().split('\n\n');
    if (split.length < 2) return null;
    try {
      return JSON.parse(split.slice(1).join('\n\n').split('\0')[0]);
    } catch {
      return null;
    }
  }
  class MeasuredSocket extends original {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (e) => {
        const evt = body(e.data);
        const changed = evt?.payload?.member;
        if (evt?.type === 'SEAT_CHANGED' && changed?.userId === trace.subject) {
          trace.seats.push({
            at: now(),
            seat: changed.seatId ?? null,
            member: changed.membershipId,
            movementVersion: changed.movementVersion,
            seatVersion: changed.seatVersion,
          });
        }
        if (evt?.type !== 'MOVEMENT_BATCH' || !trace.subject) return;
        // Observe the compact wire format before socket.ts normalises it.
        const rows = evt.payload?.members ?? evt.payload?.rows1?.map(
          ([userId,membershipId,position,seq,movementVersion]) =>
            ({userId,membershipId,position,seq,movementVersion}),
        );
        const row = rows?.find((m) => m.userId === trace.subject);
        if (row) {
          trace.batches.push({
            at: now(),
            seq: row.seq,
            version: row.movementVersion,
            position: row.position,
            member: row.membershipId,
          });
          if (trace.batches.length > 500) trace.batches.shift();
        }
      });
    }
    send(frame) {
      if (typeof frame === 'string' && frame.includes('destination:/app/rooms/move\n')) {
        const command = body(frame);
        if (trace.isolateFirst && trace.sent.length) {
          trace.held++;
          return;
        }
        trace.sent.push({ at: now(), seq: command.seq, dx: command.dx, dz: command.dz });
      }
      return super.send(frame);
    }
  }
  window.WebSocket = MeasuredSocket;
  new PerformanceObserver((list) => {
    for (const item of list.getEntries())
      if (/\/snapshot(?:\?|$)/.test(item.name)) {
        trace.snapshots.push(performance.timeOrigin + item.responseEnd);
      }
  }).observe({ entryTypes: ['resource'] });
}

async function account(browser, observer) {
  const context = await browser.newContext({
    viewport: { width: 1080, height: 760 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(socketProbe);
  if (observer) {
    // Measure the position of the actual rendered avatar after Three processes the room update.
    await context.route(/\/src\/scene\.ts(?:\?|$)/, async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      // The first render can be a single-pixel shader warm-up. Observe the visible frame.
      const render = [...source.matchAll(/renderer\.render\(\s*scene\s*,\s*camera\s*\)/g)].at(-1);
      assert.ok(render, 'Expected room Three renderer');
      const probe = `{
        renderer.render(scene, camera);
        const t = window.roomTrace, a = avatars.get(t.subject);
        if (a) {
          const p = a.model.position.toArray(), prev = t.poses.at(-1);
          const mode=a.mode, seat=a.seatId||null;
          if (!prev || prev.mode!==mode || prev.seat!==seat || p.some((v,i) => Math.abs(v-prev.position[i])>0.00001)) {
            t.poses.push({at:performance.timeOrigin+performance.now(),position:p,seat,mode});
            if (t.poses.length>500) t.poses.shift();
          }
        }
      }`;
      await route.fulfill({ response, body: source.slice(0, render.index) + probe + source.slice(render.index + render[0].length) });
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(50000);
  page.on('pageerror', (e) => report.errors.push(String(e)));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const suffix = crypto.randomBytes(7).toString('hex');
  const id = await page.evaluate(
    async (creds) => {
      const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token;
      const r = await fetch('/api/v1/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
        body: JSON.stringify(creds),
      });
      if (!r.ok) throw Error('New QA account HTTP ' + r.status);
      return (await r.json()).id;
    },
    {
      email: 'reconnect-' + suffix + '@example.invalid',
      nickname: '연결' + suffix,
      password: crypto.randomBytes(18).toString('hex'),
    },
  );
  return { context, page, id };
}

async function active(page) {
  return page.evaluate(async () => {
    const { membership } = await (await fetch('/api/v1/me/active-state')).json();
    return (
      membership && {
        id: membership.id,
        roomId: membership.roomId,
        controller: membership.controllerVersion,
        position: membership.position,
      }
    );
  });
}
async function join(person, flat) {
  const page = person.page;
  await page.goto('about:blank');
  await page.goto(origin + '/#/spaces/hangang-sunset', { waitUntil: 'domcontentloaded' });
  await page
    .getByRole('button', { name: flat ? '평면도로 입장' : '공간 입장', exact: true })
    .click();
  await ready(page);
}
async function ready(page) {
  await page.getByText('공동 공부 공간', { exact: true }).waitFor();
  await page.locator('.room-loading').waitFor({ state: 'detached' });
}
async function leave(person) {
  const page = person.page;
  if (await active(page)) {
    const button = page.getByRole('button', { name: '공간 나가기', exact: true });
    await button.click();
    await page.waitForFunction(
      async () => !(await (await fetch('/api/v1/me/active-state')).json()).membership,
    );
  }
  return (await active(page)) === null;
}
async function run() {
  assert.ok(
    ['127.0.0.1', 'localhost'].includes(new URL(origin).hostname) &&
      !['18385', '18386'].includes(new URL(origin).port),
    'Use an isolated test instance',
  );
  assert.equal(origin, 'http://127.0.0.1:18390', 'Check DB only');
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  const accounts = [];
  try {
    const actor = await account(browser, false);
    accounts.push(actor);
    report.accountsCreated++;
    const peer = await account(browser, true);
    accounts.push(peer);
    report.accountsCreated++;
    assert.notEqual(actor.id, peer.id);
    await join(actor, true);
    await join(peer, false);
    await peer.page.evaluate((id) => {
      window.roomTrace.subject = id;
    }, actor.id);
    await peer.page.waitForFunction(
      () => window.roomTrace.poses.length, // Idle peers need not send movement until W.
    );
    await actor.page.bringToFront();
    await actor.page.keyboard.down('w');
    await sleep(620);
    await actor.page.keyboard.up('w');
    await peer.page.bringToFront();
    // Release sends its stop packet on the next 100 ms tick.
    await actor.page.waitForFunction(() => {
      const sent = window.roomTrace.sent, last = sent.at(-1);
      return sent.some(s => s.dx || s.dz) && last.dx===0 && last.dz===0;
    });
    const oldSeq = await actor.page.evaluate(() => window.roomTrace.sent.at(-1)?.seq);
    assert.ok(oldSeq >= 5, 'Old connection must advance beyond seq=1');
    await peer.page.waitForFunction(
      (n) => window.roomTrace.batches.some((b) => b.seq === n),
      oldSeq,
    );
    await sleep(450);
    const old = await peer.page.evaluate(
      (n) => window.roomTrace.batches.filter((b) => b.seq === n).at(-1),
      oldSeq,
    );
    report.original = {
      actor: await active(actor.page),
      peer: await active(peer.page),
      batch: old,
    };
    // Start just after B's regular eight-second poll, leaving a clean socket-only observation window.
    await peer.page.waitForResponse(
      (r) => /\/rooms\/[^/]+\/snapshot(?:\?|$)/.test(r.url()) && r.ok(),
      { timeout: 20000 },
    );
    await actor.page.reload({ waitUntil: 'domcontentloaded' });
    await ready(actor.page);
    const membership = await active(actor.page);
    assert.equal(membership.id, report.original.actor.id);
    assert.equal(membership.controller, report.original.actor.controller);
    await peer.page.bringToFront();
    // Let the foreground observer finish interpolating the previous input.
    await sleep(450);
    const baseline = await peer.page.evaluate(() => window.roomTrace.poses.at(-1));
    assert.ok(
      delta(baseline.position, old.position) < 0.04,
      'B must have settled at pre-reconnect position',
    );
    // The current client announces its yaw once at rest on a new socket.
    const greeting = await actor.page.evaluate(() => {
      const t = window.roomTrace;
      t.isolateFirst = true;
      return t.sent.splice(0);
    });
    assert.ok(greeting.every(s=>!s.dx&&!s.dz));
    // Keyboard input is delivered to A's real page without obscuring B's foreground renderer.
    // D changes yaw in place. W translates the avatar in the current controller.
    await actor.page.keyboard.down('w');
    await actor.page.waitForFunction(() => window.roomTrace.sent.length === 1);
    const first = await actor.page.evaluate(() => window.roomTrace.sent[0]);
    assert.ok(first.seq < oldSeq && (first.dx || first.dz), 'First fresh movement must reset sequence and change position');
    await peer.page.waitForFunction(
      ({ at, position, v, seq }) =>
        window.roomTrace.batches.some(
          (b) =>
            b.at >= at &&
            b.seq === seq &&
            b.version > v &&
            Math.hypot(b.position[0] - position[0], b.position[2] - position[2]) > 0.03,
        ),
      { at: first.at, seq:first.seq, position: baseline.position, v: old.version },
      { timeout: 4500 },
    );
    await peer.page.waitForFunction(
      ({ at, position, seq }) => {
        const distance = (p) => Math.hypot(p[0] - position[0], p[2] - position[2]);
        const first = window.roomTrace.batches.find(
          (b) => b.at >= at && b.seq === seq && distance(b.position) > 0.03,
        );
        return (
          first &&
          window.roomTrace.poses.some((p) => p.at >= first.at && distance(p.position) > 0.02)
        );
      },
      { at: first.at, seq:first.seq, position: baseline.position },
      { timeout: 4500 },
    );
    const result = await peer.page.evaluate(
      ({ first, baseline }) => {
        const dist = (p) => Math.hypot(p[0] - baseline.position[0], p[2] - baseline.position[2]);
        const recv = window.roomTrace.batches.find(
          (b) => b.at >= first.at && b.seq === first.seq && dist(b.position) > 0.03,
        );
        const rendered = window.roomTrace.poses.find(
          (p) => p.at >= recv.at && dist(p.position) > 0.02,
        );
        return {
          recv,
          rendered,
          snapshotCompletions: window.roomTrace.snapshots.filter(
            (t) => t >= first.at && t <= rendered.at,
          ),
        };
      },
      { first, baseline },
    );
    await actor.page.keyboard.up('w');
    report.reconnected = {
      membership,
      baseline,
      firstInput: first,
      peerBatch: result.recv,
      peerRendered: result.rendered,
      snapshotCompletions: result.snapshotCompletions,
      receiveMs: result.recv.at - first.at,
      renderMs: result.rendered.at - first.at,
      heldRepeats: await actor.page.evaluate(() => window.roomTrace.held),
    };
    assert.equal(result.recv.member, membership.id);
    assert.ok(result.recv.version > old.version);
    assert.equal(
      result.snapshotCompletions.length,
      0,
      'The result must precede HTTP snapshot refresh',
    );
    assert.ok(report.reconnected.renderMs < 2000, 'B should render without a polling delay');
    await sleep(550);
    const samples = await peer.page.evaluate(({at,seq}) => {
      const positions = [];
      for (const b of window.roomTrace.batches.filter((b) => b.at >= at && b.seq === seq)) {
        const previous = positions.at(-1);
        if (!previous || b.position.some((x, i) => x !== previous.position[i])) positions.push(b);
      }
      return positions;
    }, first);
    for (let i = 1; i < samples.length; i++)
      assert.ok(
        samples[i].version > samples[i - 1].version,
        'Different positions for the same input must have increasing revisions',
      );
    report.reconnected.distinctPositionsForFirstInput = samples;
    await peer.page.screenshot({ path: path.join(out, 'reconnected-first-move.png') });
    await actor.page.evaluate(() => {
      window.roomTrace.isolateFirst = false;
    });
    const seat = await actor.page.evaluate(async () => {
      const m = (await (await fetch('/api/v1/me/active-state')).json()).membership;
      const layout = await (await fetch('/models/hangang-sunset.json')).json();
      return layout.seats.toSorted(
        (a, b) =>
          Math.hypot(a.interact[0] - m.position[0], a.interact[2] - m.position[2]) -
          Math.hypot(b.interact[0] - m.position[0], b.interact[2] - m.position[2]),
      )[0].seatId;
    });
    await actor.page.bringToFront();
    await actor.page.getByRole('button', { name: '좌석 목록', exact: true }).click();
    await actor.page.getByRole('button', { name: seat + ' 좌석', exact: true }).click();
    await peer.page.bringToFront();
    await peer.page.waitForFunction(
      (id) =>
        window.roomTrace.seats.some((e) => e.seat === id) &&
        window.roomTrace.poses.some((p) => p.seat === id && p.mode === 'Study'),
      seat,
      { timeout: 100000 },
    );
    const sit = await peer.page.evaluate((id) => {
      const event = window.roomTrace.seats.find((e) => e.seat === id);
      return { event, rig: window.roomTrace.poses.find((p) => p.at >= event.at && p.seat === id) };
    }, seat);
    await actor.page.getByRole('button', { name: '일어나기', exact: true }).click();
    await peer.page.bringToFront();
    await peer.page.waitForFunction(
      (at) => {
        const release = window.roomTrace.seats.find((e) => e.at > at && e.seat === null);
        return (
          release &&
          window.roomTrace.poses.some(
            (p) => p.at >= release.at && p.seat === null && p.mode === 'Idle',
          )
        );
      },
      sit.event.at,
      { timeout: 20000 },
    );
    const stand = await peer.page.evaluate((at) => {
      const event = window.roomTrace.seats.find((e) => e.at > at && e.seat === null);
      return {
        event,
        rig: window.roomTrace.poses.find((p) => p.at >= event.at && p.seat === null),
      };
    }, sit.event.at);
    const owners = await peer.page.evaluate(
      async ({ roomId, seat }) =>
        (await (await fetch('/api/v1/rooms/' + roomId + '/snapshot')).json()).members.filter(
          (m) => m.seatId === seat,
        ).length,
      { roomId: membership.roomId, seat },
    );
    assert.equal(owners, 0);
    assert.equal(sit.event.member, membership.id);
    assert.equal(stand.event.member, membership.id);
    assert.ok(
      sit.event.movementVersion > result.recv.version &&
        stand.event.movementVersion > sit.event.movementVersion,
    );
    assert.ok(stand.event.seatVersion > sit.event.seatVersion);
    assert.ok(sit.rig && stand.rig);
    report.chair = {
      seat,
      sit,
      stand,
      ownersAfterRelease: owners,
      peerSitFrameMs: sit.rig.at - sit.event.at,
      peerStandFrameMs: stand.rig.at - stand.event.at,
    };
  } catch (e) {
    report.failure = String(e);
    report.at = e.stack?.split('\n').find((line) => line.includes('room-reconnect-v52.cjs'))?.match(/cjs:(\d+)/)?.[1];
    process.exitCode = 1;
  } finally {
    for (const person of accounts) {
      try {
        report.cleanup.push(await leave(person));
      } catch (e) {
        report.errors.push('cleanup: ' + e.message);
      }
    }
    await browser.close();
    if (report.errors.length || report.cleanup.some((v) => !v)) process.exitCode = 1;
    report.finishedAt = new Date().toISOString();
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(
      path.join(out, 'reconnected-first-move.json'),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
