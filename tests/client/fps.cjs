const { chromium } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const phase = process.env.ZERO_FPS_PHASE;
const quality = process.env.ZERO_FPS_QUALITY || 'default';
if(!['default','low'].includes(quality)) throw Error('Unknown room quality');
if (phase && !['before','after'].includes(phase)) throw Error('Invalid evidence phase');
const out = path.resolve(__dirname, process.env.ZKM_LOAD_RELEASE==='v52' ? '../evidence/v52/load' : phase ? '../evidence/v51/camera' : '../evidence/client'),
  origin = process.env.ZERO_LOAD_ORIGIN || 'http://127.0.0.1:18388',
  slug = process.env.ZERO_FPS_SLUG || 'hangang-sunset';
if (!/^[a-z0-9-]+$/.test(slug)) throw Error('Invalid space slug');
const baseName = (phase ? phase+'-' : '') + (slug === 'hangang-sunset' ? 'fps-30' : 'fps-30-' + slug) + (quality==='low'?'-low':'');
const reportName = fs.existsSync(path.join(out,baseName+'.json')) ? baseName+'-'+Date.now() : baseName;
fs.mkdirSync(out, {recursive:true});
(async () => {
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    ...(process.env.ZERO_BROWSER_PATH ? { executablePath: process.env.ZERO_BROWSER_PATH } : {}),
    headless: true,
    args:
      process.env.ZERO_SOFTWARE_GPU === '1'
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : [],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(70000);
  const sequence = process.env.ZERO_FPS_SEQUENCE==='1';
  const audioContexts = new Map();
  const cdp = await page.context().newCDPSession(page);
  if(sequence) {
    await page.addInitScript(()=>{
      const connect=AudioNode.prototype.connect, masters=new WeakSet(), probes=[];
      AudioNode.prototype.connect=function(...args){
        const result=connect.apply(this,args);
        if(args[0]===this.context.destination&&!masters.has(this)){
          masters.add(this);
          const probe=this.context.createAnalyser();
          probe.fftSize=2048;
          connect.call(this,probe);
          probes.push(probe);
        }
        return result;
      };
      window.__roomOutputRms=()=>probes.map(probe=>{
        const samples=new Float32Array(probe.fftSize);
        probe.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
      });
    });
    cdp.on('WebAudio.contextCreated',({context})=>audioContexts.set(context.contextId,context));
    cdp.on('WebAudio.contextChanged',({context})=>audioContexts.set(context.contextId,context));
    await cdp.send('WebAudio.enable');
  }
  if(quality==='low') await page.addInitScript(()=>localStorage.setItem('0km:room:quality','low'));
  const result = {
    startedAt: new Date().toISOString(),
    browser: browser.version(),
    viewport: [1280, 720],
    dpr: 1,
    quality,
    origin,
    slug,
    errors: [],
  };
  page.on('pageerror', (e) => result.errors.push(e.message));
  try {
    await page.goto(origin + '/api/v1/health', {waitUntil:'domcontentloaded'});
    const status = await page.evaluate(async () => await (await fetch('/api/v1/health')).json());
    result.server = status;
    const code = await page.evaluate(
      async ({ pw, suffix }) => {
        const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).token;
        return (
          await fetch('/api/v1/auth/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
            body: JSON.stringify({
              email: 'fps-' + suffix + '@example.invalid',
              password: pw,
              nickname: 'FPS' + suffix,
            }),
          })
        ).status;
      },
      { pw: crypto.randomBytes(18).toString('hex'), suffix: Date.now().toString(36) },
    );
    if (code !== 200) throw Error('signup ' + code);
    await page.goto(origin + '/#/spaces/' + slug, {waitUntil:'domcontentloaded'});
    const room = await page.evaluate(
      async (slug) => (await (await fetch('/api/v1/spaces')).json()).find((r) => r.slug === slug),
      slug,
    );

    await page.getByRole('button', { name: '공간 입장', exact: true }).click();
    await page.getByText('공동 공부 공간', { exact: true }).waitFor();
    await page.waitForSelector('.viewport canvas');
    await page.waitForFunction(() => !document.querySelector('.room-loading'), null, {
      timeout: 90000,
    });
    console.log('BROWSER_JOINED_READY', slug);
    const deadline = Date.now() + 420000;
    while (Date.now() < deadline) {
      const occupied = await page.evaluate(
        async (id) => (await (await fetch('/api/v1/rooms/' + id + '/summary')).json()).occupancy,
        room.roomId,
      );
      if (occupied === 30) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    result.occupancyStart = await page.evaluate(
      async (id) => (await (await fetch('/api/v1/rooms/' + id + '/summary')).json()).occupancy,
      room.roomId,
    );
    if (result.occupancyStart !== 30) throw Error('Thirty participants required at start');
    await page.waitForFunction(
      () => /30\s*\/\s*30/.test(document.querySelector('.hud-tr')?.innerText ?? ''),
      null,
      { timeout: 30000 },
    );
    result.rosterDisplay = (await page.locator('.hud-tr').innerText()).trim();
    if (process.env.ZERO_FPS_CAPTURE_GATE) {
      const gate = process.env.ZERO_FPS_CAPTURE_GATE;
      const limit = Date.now() + 180000;
      while (!fs.existsSync(gate) && Date.now() < limit) await page.waitForTimeout(500);
      if (!fs.existsSync(gate)) throw Error('No confirmation that the concurrent build finished');
    }
    const sampleFrames = () => page.evaluate(async () => {
      const c = document.querySelector('.viewport canvas'),
        gl = c.getContext('webgl2'),
        dbg = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
        begin = performance.now(),
        frames = [];
      let previous = begin;
      await new Promise((resolve) => {
        const sample = (now) => {
          if (now > previous) frames.push(now - previous);
          previous = now;
          if (now - begin >= 15000) resolve();
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      const elapsed = previous - begin,
        sorted = frames.toSorted((a, b) => a - b);
      return {
        renderer,
        heap: performance.memory ? { usedBytes: performance.memory.usedJSHeapSize, totalBytes: performance.memory.totalJSHeapSize } : null,
        frames: frames.length,
        elapsedMs: elapsed,
        meanFps: (1000 * frames.length) / elapsed,
        medianFrameMs: sorted[Math.floor(sorted.length * 0.5)],
        p95FrameMs: sorted[Math.floor(sorted.length * 0.95)],
        p99FrameMs: sorted[Math.floor(sorted.length * 0.99)],
        over50Ms: frames.filter(ms=>ms>50).length, over100Ms:frames.filter(ms=>ms>100).length,
        longestFrameMs: sorted.at(-1),
        visibility: document.visibilityState,
      };
    });
    result.measurement = await sampleFrames();
    if (phase === 'after' && process.env.ZKM_LOAD_RELEASE === 'v52') {
      const roomSource = path.resolve(__dirname, '../../client/src/Room.vue');
      result.roomSourceSha256 = crypto.createHash('sha256').update(fs.readFileSync(roomSource)).digest('hex');
      result.servedRoomModuleSha256 = await page.evaluate(async () => {
        const response = await fetch('/src/Room.vue');
        if (!response.ok) throw Error('Room module unavailable');
        const moduleBytes = await response.arrayBuffer();
        const hash = await crypto.subtle.digest('SHA-256', moduleBytes);
        return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
      });
    }
    result.modelHashes=await page.evaluate(async names=>Object.fromEntries(await Promise.all(names.map(async name=>{
      const res=await fetch('/models/'+name+'.glb');
      if(!res.ok)throw Error('Model hash source missing');
      const bytes=await res.arrayBuffer();
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      return [name,Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')];
    }))),[slug,'avatar-base']);

    if(sequence) {
      const occupancy=()=>page.evaluate(async id=>(await (await fetch('/api/v1/rooms/'+id+'/summary')).json()).occupancy,room.roomId);
      const mixer=page.locator('.sound-mix');
      const panel=page.getByRole('button',{name:'환경음 음량'});
      const shadows=page.getByRole('button',{name:'그림자 품질'});
      const profile=async (name,measurement) => {
        const n=await occupancy();
        if(n!==30)throw Error('Room occupancy changed during '+name);
        const contexts=[];
        for(const context of audioContexts.values()){
          const sample=await cdp.send('WebAudio.getRealtimeData',{contextId:context.contextId}).catch(()=>null);
          contexts.push({state:context.contextState,sampleRate:context.sampleRate,realtime:sample?.realtimeData??null});
        }
        const outputRms=await page.evaluate(()=>window.__roomOutputRms());
        if(name==='high-recommended-sound-on'&&!outputRms.some(value=>value>0.000001))throw Error('No measured output waveform with recommended audio');
        return {name,at:new Date().toISOString(),occupancy:n,shadowEnabled:(await shadows.getAttribute('aria-pressed'))==='true',measurement,contexts,outputRms};
      };
      result.profiles=[await profile('high-sound-off',result.measurement)];
      result.audioDevice=await page.evaluate(async()=>{const devices=await navigator.mediaDevices.enumerateDevices();return {headless:true,audioOutputsEnumerated:devices.filter(d=>d.kind==='audiooutput').length,physicalSpeakerAudited:false}});
      await page.screenshot({path:path.join(out,reportName+'-high.png')});
      await panel.click();
      await mixer.getByText('환경음 꺼짐',{exact:true}).waitFor();
      await mixer.getByRole('button',{name:'공간 추천'}).click();
      result.recommendedTracks=await mixer.locator('input[type=checkbox]:checked').evaluateAll(inputs=>inputs.map(i=>i.parentElement.innerText.trim()));
      await mixer.getByRole('button',{name:'소리 켜기'}).click();
      await mixer.getByText('환경음 켜짐',{exact:true}).waitFor();
      await page.getByRole('button',{name:'패널 닫기'}).click();
      await page.waitForTimeout(1700);
      result.profiles.push(await profile('high-recommended-sound-on',await sampleFrames()));
      await panel.click();
      await mixer.getByRole('button',{name:'전체 음소거'}).click();
      await mixer.getByText('환경음 꺼짐',{exact:true}).waitFor();
      await page.getByRole('button',{name:'패널 닫기'}).click();
      await shadows.click();
      if(await shadows.getAttribute('aria-pressed')!=='false')throw Error('Low graphics did not apply');
      await page.waitForTimeout(1700);
      result.profiles.push(await profile('low-sound-off',await sampleFrames()));
    }
    result.occupancyEnd = await page.evaluate(
      async (id) => (await (await fetch('/api/v1/rooms/' + id + '/summary')).json()).occupancy,
      room.roomId,
    );
    if (result.occupancyEnd !== 30) throw Error('Thirty participants required at end');
    await page.screenshot({ path: path.join(out, reportName + '.png') });
    await page.getByRole('button', { name: '공간 나가기' }).click();
    console.log(JSON.stringify(result));
  } catch (e) {
    result.failure = String(e);
    result.screen = await page
      .locator('body')
      .innerText()
      .catch(() => null);
    process.exitCode = 1;
  } finally {
    result.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(out, reportName + '.json'), JSON.stringify(result, null, 2));
    await browser.close();
    console.log(JSON.stringify(result));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
