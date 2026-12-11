const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');

const origin = process.env.ZERO_RECONNECT_ORIGIN || 'http://127.0.0.1:18390';
const out = path.resolve(__dirname, '../evidence/v52/controls');
const result = {
  origin,
  testApi: process.env.ZERO_RECONNECT_API || null,
  testDatabasePort: Number(process.env.ZERO_RECONNECT_DB_PORT) || null,
  startedAt: new Date().toISOString(),
  clockFixture: false,
  audioOutput: 'Chromium real-time silent Web Audio sink, post-limiter signal measured; physical speakers not measured',
  audio: [],
  ledger: [],
  errors: [],
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// Measure the real limited mix with a unity-gain analyser in the destination graph.
// The connected output keeps the probe rendering in Chromium. Count only looping ambience.
function audioProbe() {
  const Native = window.AudioContext;
  const trace = (window.ambientTrace = {
    contexts: [],
    starts: 0,
    ends: 0,
    analysers: [],
    targets: [],
  });
  window.AudioContext = class extends Native {
    constructor(...args) {
      super({ ...args[0], sinkId: { type: 'none' } });
      trace.contexts.push(this);
    }
    createBufferSource() {
      const node = super.createBufferSource();
      const start = node.start.bind(node);
      node.start = (...args) => {
        if (node.loop) {
          trace.starts++;
          node.addEventListener('ended', () => trace.ends++, { once: true });
        }
        return start(...args);
      };
      return node;
    }
    createGain() {
      const gain = super.createGain(),
        original = gain.gain.setTargetAtTime.bind(gain.gain);
      gain.gain.setTargetAtTime = (v, ...rest) => {
        trace.targets.push({ value: v, at: this.currentTime });
        return original(v, ...rest);
      };
      return gain;
    }
    createDynamicsCompressor() {
      const limiter = super.createDynamicsCompressor(),
        analyser = this.createAnalyser();
      const connect=limiter.connect.bind(limiter);
      limiter.connect=(destination)=>{
        connect(analyser);
        return analyser.connect(destination);
      };
      trace.analysers.push(analyser);
      return limiter;
    }
  };
}
async function sample(page, label) {
  const values = [];
  for (let i = 0; i < 8; i++) {
    values.push(
      await page.evaluate(() => {
        const t = window.ambientTrace,
          a = t.analysers[0],
          b = new Float32Array(2048);
        if (a) a.getFloatTimeDomainData(b);
        return {
          contexts: t.contexts.length,
          state: t.contexts[0]?.state,
          audioTime: t.contexts[0]?.currentTime,
          loops: t.starts - t.ends,
          starts: t.starts,
          ends: t.ends,
          rms: Math.sqrt(b.reduce((n, v) => n + v * v, 0) / b.length),
          peak: b.reduce((n, v) => Math.max(n, Math.abs(v)), 0),
          targets: t.targets.slice(-3),
        };
      }),
    );
    await delay(70);
  }
  const summary = {
    label,
    ...values.at(-1),
    medianRms: values.map((v) => v.rms).sort((a, b) => a - b)[4],
    maxPeak: Math.max(...values.map((v) => v.peak)),
  };
  result.audio.push(summary);
  return summary;
}
async function api(context, method, endpoint, data) {
  const headers = {};
  if (method !== 'GET') {
    headers['X-CSRF-TOKEN'] = (
      await (await context.request.get(origin + '/api/v1/auth/csrf')).json()
    ).token;
    headers['Idempotency-Key'] = crypto.randomUUID();
  }
  const response = await context.request.fetch(origin + '/api/v1' + endpoint, {
    method,
    headers,
    data,
  });
  assert.ok(response.ok(), method + ' ' + endpoint + ' HTTP ' + response.status());
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
function focusSummary(f) {
  return (
    f && {
      id: f.id,
      state: f.state,
      startedAt: f.startedAt || f.startedMs,
      version: f.version,
      focusedSeconds: f.focusedSeconds,
    }
  );
}
function ledger(label, userId) {
  assert.match(userId, /^[a-f0-9-]{36}$/i);
  assert.equal(Number(process.env.ZERO_RECONNECT_DB_PORT), 13386);
  const runtime = path.resolve(process.env.ZKM_V5_RUNTIME);
  const sqlUser = "f.user_id='" + userId + "'";
  const query = `SELECT @@datadir,
    (SELECT COUNT(*) FROM focus_session f WHERE ${sqlUser}),
    (SELECT COUNT(*) FROM focus_session f WHERE ${sqlUser} AND f.state='ENDED'),
    (SELECT COUNT(*) FROM focus_interval i JOIN focus_session f ON f.id=i.session_id WHERE ${sqlUser}),
    (SELECT COUNT(*) FROM focus_interval i JOIN focus_session f ON f.id=i.session_id WHERE ${sqlUser} AND i.end_ms IS NULL)`;
  const args = [
    '--no-defaults',
    '--protocol=TCP',
    '--host=127.0.0.1',
    '--port=13386',
    '--user=zkm_v5_app',
    '--batch',
    '--raw',
    '--skip-column-names',
    'zkm_v5_studio',
    '--execute',
    query,
  ];
  const mysqlPath=path.join(process.env.ZKM_V5_MYSQL_HOME,'bin/mysql.exe');
  const options={
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore','pipe','pipe'],
    env: {
      ...process.env,
      MYSQL_PWD: fs.readFileSync(path.join(runtime, 'app.pass'), 'utf8').trim(),
    },
  };
  let fields;
  for (let attempt=0;attempt<3;attempt++) {
    try {
      fields=execFileSync(mysqlPath,args,options).trim().split('\t');
      if (fields.length!==5) throw Error('Incomplete SQL result');
      break;
    } catch(error) {
      const reason=String(error.stderr||error.code||error.message).slice(0,160);
      (result.sqlRetries??=[]).push({label,attempt:attempt+1,reason});
      if (attempt===2) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,350);
    }
  }
  assert.equal(path.resolve(fields[0]).toLowerCase(), path.resolve(runtime, 'mysql').toLowerCase());
  const [sessions, ended, intervals, openIntervals] = fields.slice(1).map(Number);
  const row = {
    label,
    sessions,
    ended,
    intervals,
    openIntervals,
    resumptions: intervals - sessions,
  };
  result.ledger.push(row);
  return row;
}
async function main() {
  assert.ok(
    ['127.0.0.1', 'localhost'].includes(new URL(origin).hostname) &&
      !['18385', '18386'].includes(new URL(origin).port),
    'Use the isolated API',
  );
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(audioProbe);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => result.errors.push(e.message));
  const screen = (name) =>
    page.screenshot({ path: path.join(out, 'flight-room-' + name + '.png') });
  const seatReady = (mode) =>
    page.locator('[data-camera-mode="' + mode + '"]:not(:has(.boarding-status))').waitFor();
  let signedIn = false,
    userId;
  try {
    const seed = crypto.randomBytes(6).toString('hex');
    const me = await api(context, 'POST', '/auth/signup', {
      email: 'sound-route-' + seed + '@example.invalid',
      nickname: '소리' + seed,
      password: crypto.randomUUID(),
    });
    signedIn = true;
    userId = me.id;
    assert.equal(ledger('new-account', userId).sessions, 0);
    await page.goto(origin + '/#/flight');
    await page.locator('input[type=search]').fill('CDG');
    await page.getByRole('button', { name: /ICN → CDG/ }).click();
    await seatReady('exterior');
    await page.getByRole('button', { name: '객실 단면 보기' }).click();
    await seatReady('cutaway');
    await page.getByRole('button', { name: '좌석표', exact: true }).click();
    await page.getByRole('button', { name: '06C', exact: true }).click();
    await seatReady('seated');
    await page.getByRole('button', { name: /06C 좌석 확정/ }).click();
    await page.getByRole('button', { name: '탑승권 절취 · 출발', exact: true }).click();
    await page.waitForFunction(() => {
      const v = document.querySelector('.air-player video');
      return v?.readyState >= 2 && !v.paused && v.currentTime > 0.2;
    });
    const before = await api(context, 'GET', '/me/active-state');
    assert.ok(before.journey && before.focus);
    result.journey = { id: before.journey.id, state: before.journey.state };
    result.before = focusSummary(before.focus);
    ledger('after-boarding-before-sound', userId);
    await page.getByRole('button', { name: '개인 환경음', exact: true }).click();
    await page.getByRole('button', { name: '공간 추천', exact: true }).click();
    await page.getByRole('slider', { name: '전체 음량', exact: true }).fill('0.88');
    await page.getByRole('button', { name: '소리 켜기', exact: true }).click();
    await page.waitForFunction(() => window.ambientTrace.starts - window.ambientTrace.ends === 1);
    await page.waitForFunction(() => window.ambientTrace.contexts[0]?.currentTime > 0.25);
    const flight = await sample(page, 'flight');
    assert.equal(flight.contexts, 1);
    assert.ok(flight.medianRms > 0.0001);
    await screen('flight');
    const during = await api(context, 'GET', '/me/active-state');
    assert.equal(during.focus.id, before.focus.id);
    assert.equal(during.focus.version, before.focus.version);
    ledger('flight-sound-on', userId);
    await page.getByRole('link', { name: '공간 탐색', exact: true }).click();
    await page.locator('a[href$="/spaces/hangang-sunset"]').first().click();
    const between = await sample(page, 'space-detail');
    assert.equal(between.contexts, 1);
    assert.equal(between.loops, 0);
    await page.getByRole('button', { name: '공간 입장', exact: true }).click();
    await page.getByRole('button', { name: '전환하기', exact: true }).click();
    await page.getByText('공동 공부 공간', { exact: true }).waitFor();
    await page.locator('.room-loading').waitFor({ state: 'detached' });
    ledger('room-entered', userId);
    await page.getByRole('button', { name: '환경음 음량', exact: true }).click();
    await page.getByRole('button', { name: '전체 음소거', exact: true }).waitFor();
    await page.waitForFunction(() => window.ambientTrace.starts - window.ambientTrace.ends === 1);
    const restored = await sample(page, 'room-restored');
    assert.equal(restored.contexts, 1);
    assert.ok(restored.medianRms > 0.0001);
    const master = page.getByRole('slider', { name: '전체 음량', exact: true });
    assert.equal(await master.inputValue(), '0.88');
    await master.fill('0.12');
    await delay(230);
    const low = await sample(page, 'room-low-volume');
    assert.ok(low.medianRms > 0 && low.medianRms < restored.medianRms * 0.55);
    await page.getByRole('button', { name: '공간 추천', exact: true }).click();
    await master.fill('0.68');
    await page.waitForFunction(() => window.ambientTrace.starts - window.ambientTrace.ends === 2);
    const room = await sample(page, 'room-recommended');
    assert.equal(room.contexts, 1);
    assert.ok(room.maxPeak < 1 && room.medianRms > 0.0001);
    await screen('room');
    const after = await api(context, 'GET', '/me/active-state');
    result.after = focusSummary(after.focus);
    result.member = after.membership?.id;
    assert.equal(after.focus.id, before.focus.id);
    assert.equal(after.focus.startedAt, before.focus.startedAt);
    assert.equal(after.focus.version, before.focus.version);
    assert.equal(after.focus.state, 'FOCUS');
    assert.ok(after.focus.focusedSeconds >= before.focus.focusedSeconds);
    assert.ok(after.membership && !after.journey);
    const canonical = await api(context, 'GET', '/journeys/' + before.journey.id);
    result.journey.after = canonical.state;
    assert.equal(canonical.state, 'CANCELLED');
    await page.getByRole('button', { name: '전체 음소거', exact: true }).click();
    await delay(350);
    const muted = await sample(page, 'room-muted');
    assert.equal(muted.loops, 0);
    assert.ok(muted.medianRms < 0.00002);
    const final = await api(context, 'GET', '/me/active-state');
    result.afterMute = focusSummary(final.focus);
    assert.equal(final.focus.id, before.focus.id);
    ledger('room-volume-and-mute', userId);
    assert.ok(
      result.ledger
        .slice(1)
        .every(
          (x) =>
            x.sessions === 1 &&
            x.ended === 0 &&
            x.openIntervals === 1 &&
            x.resumptions === 0 &&
            x.intervals === 1,
        ),
    );
  } catch (e) {
    result.failure = String(e);
    result.screen = await page
      .locator('body')
      .innerText()
      .catch(() => null);
    process.exitCode = 1;
  } finally {
    try {
      if (signedIn) {
        let a = await api(context, 'GET', '/me/active-state');
        if (a.membership) {
          const m = a.membership;
          await api(context, 'POST', '/rooms/' + m.roomId + '/leave', {
            tabId: m.tabId,
            controllerVersion: m.controllerVersion,
            expectedVersion: m.version,
          });
        }
        if (a.journey)
          await api(context, 'POST', '/journeys/' + a.journey.id + '/cancel', {
            expectedVersion: a.journey.version,
          });
        a = await api(context, 'GET', '/me/active-state');
        if (a.focus)
          await api(context, 'POST', '/focus-sessions/' + a.focus.id + '/end', {
            expectedVersion: a.focus.version,
          });
        a = await api(context, 'GET', '/me/active-state');
        result.cleaned = !(a.membership || a.journey || a.focus);
        if (userId) {
          const closed = ledger('explicit-qa-cleanup', userId);
          if (result.before)
            assert.ok(
              closed.sessions === 1 &&
                closed.ended === 1 &&
                closed.intervals === 1 &&
                closed.openIntervals === 0,
            );
        }
      }
    } catch (e) {
      result.errors.push('cleanup ' + e.message);
    }
    await browser.close();
    if (result.errors.length || !result.cleaned) process.exitCode = 1;
    result.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(out, 'flight-room-audio.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
