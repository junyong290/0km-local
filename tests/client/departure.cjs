// Real Chrome, isolated MySQL only. Every delivered screencast frame retains its timestamp.
const { chromium } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  { randomUUID } = require('crypto'),
  assert = require('assert/strict')
const base = 'http://127.0.0.1:18390',
  api = base + '/api/v1/auth/',
  out = path.resolve(process.env.DEPARTURE_OUT || '../departure-review'),
  mode = process.argv[2] || 'after'
async function main() {
  const dir = out + '/take-' + Date.now()
  fs.mkdirSync(dir, { recursive: true })
  const paired = process.env.DEPARTURE_PAIR
  const b = await chromium.launch({
    channel: 'chrome', headless:process.env.SHOW_CHROME!=='1', timeout: 120000,
    args:paired ? ['--host-resolver-rules=MAP 127.0.0.1:18390 127.0.0.1:18391'] : [],
  })
  const ctx = await b.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    hasTouch: true,
  })
  const p = await ctx.newPage(),
    wait = (t) => p.waitForTimeout(t),
    frames = []
  p.setDefaultTimeout(100000)
  try {
    console.log('opened', mode)
    const csrf = await (await ctx.request.get(api + 'csrf')).json()
    const r = await ctx.request.post(api + 'signup', {
      headers: { Origin: base, 'X-CSRF-TOKEN': csrf.token, 'Idempotency-Key': randomUUID() },
      data: {
        email: randomUUID() + '@test.invalid',
        password: randomUUID(),
        nickname: '여행자' + randomUUID().slice(0, 4),
      },
    })
    assert.equal(r.status(), 200)

    p.on('pageerror', (e) => console.log('pageerror', e.message))
    const btn = (name) => p.getByRole('button', { name, exact: true }),
      c = await ctx.newCDPSession(p)
    let posts = 0
    p.on('request', (r) => {
      if (r.url().endsWith('board-and-start')) posts++
    })
    await p.addInitScript(() => {
      window.log = { frames: [], plays: [], long: [], full: [] }
      document.addEventListener('animationend', e=>{
        if(e.target.matches('.boarding-handoff')) log.fade=performance.now()
      },true)
      log.slow=[]
      if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'))
        new PerformanceObserver(list=>{
          for(const f of list.getEntries())if(f.startTime>=log.start)
            log.slow.push([f.startTime-log.up,f.duration,f.renderStart-f.startTime,
              f.scripts.filter(s=>s.duration>10).map(s=>[s.sourceURL.split('/').pop(),s.sourceFunctionName,s.duration])])
        }).observe({type:'long-animation-frame'})
      function frame(t) {
        if (log.start && !log.end) log.frames.push(t)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      new PerformanceObserver((l) =>
        log.long.push(
          ...l
            .getEntries()
            .filter((x) => x.startTime >= log.start)
            .map((x) => Math.round(x.duration)),
        ),
      ).observe({ type: 'longtask' })
      document.addEventListener('fullscreenchange', () => log.full.push(!!document.fullscreenElement))
      document.addEventListener(
        'playing',
        (e) => {
          if (e.target.tagName !== 'VIDEO') return
          log.plays.push(performance.now())
          e.target.requestVideoFrameCallback(() => (log.first ??= performance.now()))
        },
        true,
      )
      document.addEventListener(
        'pointerup',
        (e) => {
          if (e.target.closest?.('.tear-track')) log.up = performance.now()
        },
        true,
      )
    })
    await p.addInitScript((mode) => {
      const start = AudioBufferSourceNode.prototype.start,
        connect = AudioNode.prototype.connect
      log.sounds = []
      log.gains = []
      log.requests = []
      log.playReady = []
      const nativePlay = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        if (this.closest('.flight-film'))
          log.playReady.push([this.readyState, performance.now() - log.up])
        return nativePlay.call(this)
      }
      log.tasks = []
      new PerformanceObserver((l) =>
        log.tasks.push(...l.getEntries().map((x) => [x.startTime, x.duration])),
      ).observe({ type: 'longtask' })
      const ramp = AudioParam.prototype.setTargetAtTime
      AudioParam.prototype.setTargetAtTime = function (v, t, d) {
        if (d === 0.22 || d === 0.23 || d === 0.24) log.gains.push([v, t, d])
        return ramp.apply(this, arguments)
      }
      AudioBufferSourceNode.prototype.start = function (t) {
        if (this.buffer?.duration < 0.25) log.rip = [Date.now() / 1000, this.context.currentTime]
        log.sounds.push([this.buffer?.duration, this.loop, t, this.context.currentTime])
        return start.apply(this, arguments)
      }
      AudioNode.prototype.connect = function (to) {
        if (to === this.context.destination && (mode === 'record' || mode === 'chime') && !window.rec) {
          const dest = this.context.createMediaStreamDestination()
          connect.call(this, dest)
          window.rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus' })
          window.data = new Promise(
            (resolve) =>
              (rec.ondataavailable = async (e) => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result)
                reader.readAsDataURL(e.data)
              }),
          )
          const run = () => {
            if (this.context.state === 'running' && !log.audio) {
              log.audio = Date.now() / 1000
              log.zero = this.context.currentTime
              rec.start()
            }
          }
          this.context.addEventListener('statechange', run)
          run()
        }
        return connect.apply(this, arguments)
      }
      const full = Element.prototype.requestFullscreen
      Element.prototype.requestFullscreen = function () {
        log.requests.push(navigator.userActivation.isActive)
        return mode === 'deny' ? Promise.reject(Error('policy')) : full.call(this)
      }
      if (mode === 'touch') Object.defineProperty(document, 'fullscreenEnabled', { value: false })
      if (mode === 'deny') {
        const resume = AudioContext.prototype.resume,
          play = HTMLMediaElement.prototype.play
        AudioContext.prototype.resume = function () {
          return window.allow
            ? resume.call(this)
            : this.suspend().then(() => {
                throw Error('policy')
              })
        }
        HTMLMediaElement.prototype.play = function () {
          return this.closest('.flight-film') && !window.allow
            ? Promise.reject(Error('policy'))
            : play.call(this)
        }
      }
    }, mode)
    if (mode === 'touch') await p.setViewportSize({ width: 412, height: 860 })
    let boardingRequest
    p.on('request', (r) => {
      if (r.url().endsWith('board-and-start')) boardingRequest = r
    })
    let boarded
    p.on('response', async (r) => {
      if (r.url().endsWith('board-and-start') && r.ok()) boarded = await r.json().catch(() => null)
    })
    if (mode === 'lost')
      await p.addInitScript(() => {
        const fetchReal = window.fetch.bind(window)
        window.fetch = async (...args) => {
          const response = await fetchReal(...args)
          if (response.ok && response.url.endsWith('/board-and-start')) {
            await response.arrayBuffer()
            throw new TypeError('Simulated lost response after server commit')
          }
          return response
        }
      })
    if (mode === 'retry') await p.route('**/board-and-start', (r) => r.abort('failed'), { times: 1 })
    const checkChime = mode==='chime' ? await require('./flight-chime.cjs').observe(p,out) : null
    const pageResponse=await p.goto(base + '/#/flight')
    if(paired)assert.equal(pageResponse.headers()['x-departure-version'],paired)
    await p.locator('.destination-board button').first().click()
    const cutaway = p.locator('[data-camera=cutaway]')
    await cutaway.waitFor({ timeout: 20000 }).catch(async () => {
      if (await btn('객실 단면 보기').isVisible()) await btn('객실 단면 보기').click()
      await cutaway.waitFor()
    })
    await p.locator('[data-class=First]').click()
    await p.locator('[data-zone=First][data-arrived=true]').waitFor()
    await btn('좌석표').click()
    await btn('01A').click()
    await p.locator('[data-camera=seated]').waitFor()
    if (mode === 'record' || mode === 'chime') {
      c.on('Page.screencastFrame', (e) => {
        c.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {})
        const name = frames.length + '.jpg'
        fs.writeFileSync(dir + '/' + name, Buffer.from(e.data, 'base64'))
        frames.push({ name, time: e.metadata.timestamp })
      })
      await c.send('Page.startScreencast', { format: 'jpeg', quality: 89, everyNthFrame:mode==='chime'?2:1 })
      await wait(700)
    }
    await btn('01A 좌석 확정').click()
    await p.locator('[data-ticket-ready=true]').waitFor()
    await wait(1000)
    if (mode === 'warm') {
      await btn('좌석으로').click()
      await btn('01A 좌석 확정').click()
      await p.locator('[data-ticket-ready=true]').waitFor()
      await wait(850)
    }
    const tr = p.locator('.tear-track')
    let box = await tr.boundingBox()
    const pt = (f, dx = 0) => [box.x + box.width / 2 + dx, box.y + 22 + (box.height - 44) * f]
    async function stroke(a, z, dx = 0, n = 45) {
      await p.mouse.move(...pt(a))
      await p.mouse.down()
      await p.mouse.move(...pt(z, dx), { steps: n })
      await p.mouse.up()
    }
    console.log(mode, box, b.version())
    if (mode === 'repro') {
      await stroke(0, 0.925)
      await wait(400)
      console.log('92.5%', await p.locator('.tear-count').textContent(), posts)
      await p.screenshot({ path: out + '/stuck.png' })
      return
    }
    const touch = (type, ...pts) =>
      c.send('Input.dispatchTouchEvent', {
        type: 'touch' + type,
        touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
      })
    if (mode === 'record') {
      await stroke(0, 0.53, 20, 38)
      await wait(550)
      await p.screenshot({ path: out + '/partial.png' })
    }
    if (mode === 'touch') {
      await touch('Start', pt(0))
      await touch('Move', pt(0.31))
      await touch('Cancel')
      await touch('Start', pt(0.26))
      await touch('Start', pt(0.26), pt(0.35, 19))
      await touch('End')
      await p.setViewportSize({ width: 860, height: 412 })
      await wait(800)
      await p.setViewportSize({ width: 412, height: 860 })
      await wait(900)
      box = await tr.boundingBox()
      assert.equal(posts, 0)
    }
    if (mode === 'long') {
      await stroke(0, 0.42)
      await p.mouse.move(...pt(0.4))
      await p.mouse.down()
      await p.evaluate(() => window.dispatchEvent(new Event('blur')))
      await p.mouse.move(...pt(1))
      await p.mouse.up()
      assert.equal(posts, 0)
    }
    if (mode === 'trace') {
      await c.send('Tracing.start',{categories:'devtools.timeline,blink,gpu,cc,blink.user_timing,toplevel',transferMode:'ReturnAsStream'})
    }
    if (mode === 'profile') {
      await c.send('Profiler.enable')
      await c.send('Profiler.setSamplingInterval', { interval: 2000 })
      await c.send('Profiler.start')
    }
    await p.evaluate(() => {
      log.start = performance.now()
      delete log.first
      log.plays = []
    })
    if (mode === 'record') await stroke(0.49, 0.93, 29, 44)
    else if (mode === 'touch') {
      await touch('Start', pt(0.23))
      await touch('Move', pt(0.58, 14))
      await touch('Move', pt(0.97, 22))
      await touch('End')
    } else if (mode === 'long') {
      await p.mouse.move(...pt(0.4))
      await p.mouse.down()
      await wait(5500)
      await p.mouse.move(...pt(0.925, 27), { steps: 65 })
      await p.mouse.up()
    } else if (mode === 'deny' || mode === 'retry') {
      await btn('탑승권 절취 · 출발').press('Enter')
      if (mode === 'retry') {
        await p.locator('.boarding-error').waitFor()
        await stroke(0, 0.95, 0, 1)
      } else {
        await btn('직접 재생').waitFor({ timeout: 18000 })
        await p.evaluate(() => {
          window.allow = true
          log.up = performance.now()
        })
        await btn('직접 재생').click()
      }
    } else if (mode === 'lost') await stroke(0, 1.18, 25, 1)
    else await stroke(0, 1, 0, 54)
    await p.waitForFunction(() => log.first && document.querySelector('video:not([hidden])'), null, {
      timeout: 16000,
    })
    await wait(800)
    const result = await p.evaluate(() => {
      log.end = performance.now()
      let d = log.frames
        .slice(1)
        .map((x, i) => x - log.frames[i])
        .sort((a, b) => a - b)
      return {
        ua: navigator.userAgent,
        dpr:devicePixelRatio,
        viewport:[innerWidth,innerHeight],
        screenMode:navigator.userAgent.includes('Headless')?'headless':'window',
        fade:log.fade-log.up,slow:log.slow,
        network:performance.getEntriesByType('resource').filter(r=>r.name.endsWith('board-and-start'))
          .map(r=>({sent:r.requestStart-log.up,ttfb:r.responseStart-r.requestStart,
            end:r.responseEnd-log.up,server:r.serverTiming.map(t=>[t.name,t.duration])})),
        decoded:[...document.querySelectorAll('.flight-film video')].map(v=>{
          const q=v.getVideoPlaybackQuality()
          return {frames:q.totalVideoFrames,dropped:q.droppedVideoFrames}
        }),
        intervals:log.frames.map(t=>+(t-log.up).toFixed(3)),
        resolution:[...document.querySelectorAll('video')].map(v=>[v.videoWidth,v.videoHeight,v.playbackRate]),
        p95: d[Math.floor(d.length * 0.95)],
        max: d.at(-1),
        over50: d.filter((x) => x > 50).length,
        first: log.first - log.up,
        long: log.long,
        timeline: log.tasks.filter(([t]) => t >= log.start).map(([t, d]) => [Math.round(t - log.up), d]),
        playReady: log.playReady,
        api: performance
          .getEntriesByType('resource')
          .filter((r) => r.name.endsWith('board-and-start'))
          .map((r) => [Math.round(r.startTime - log.up), Math.round(r.duration)]),
        dragMax: Math.max(...log.frames.slice(1).map((t, i) => (t <= log.up ? t - log.frames[i] : 0))),
        plays: log.plays.length,
        full: log.full,
        video: [...document.querySelectorAll('video')].map((x) => [
          x.videoWidth,
          x.currentTime,
          x.muted,
        ]),
      }
    })
    if(mode==='trace'){
      const done=new Promise(resolve=>c.once('Tracing.tracingComplete',resolve))
      await c.send('Tracing.end')
      const {stream}=await done
      let raw=''
      for(;;){
        const {data,eof}=await c.send('IO.read',{handle:stream})
        raw+=data
        if(eof)break
      }
      await c.send('IO.close',{handle:stream})
      const events=JSON.parse(raw).traceEvents
      const main=events.find(e=>e.name==='EventDispatch'&&e.args.data?.type==='pointerup')
      const spans=events.filter(e=>e.tid===main.tid && e.pid===main.pid && e.dur>4000)
        .map(e=>[Math.round((e.ts-main.ts)/1000),Math.round(e.dur/1000),e.name,e.args?.data?.type])
      fs.writeFileSync(out+'/spans.json',JSON.stringify(spans))
      const threads=new Map(events.filter(e=>e.name==='thread_name').map(e=>[e.tid,e.args.name]))
      fs.writeFileSync(out+'/slow.json',JSON.stringify(events.filter(e=>e.ts>main.ts && e.dur>45000)
        .map(e=>[Math.round((e.ts-main.ts)/1000),Math.round(e.dur/1000),threads.get(e.tid),e.name])))
    }
    if (mode === 'profile') {
      const { profile } = await c.send('Profiler.stop')
      const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
      const parent = new Map()
      for (const n of profile.nodes) for (const child of n.children || []) parent.set(child, n.id)
      const stacks = {}
      profile.samples.forEach((id, i) => {
        const frames = []
        while (id) {
          const { functionName, url } = nodes.get(id).callFrame
          frames.push((functionName || 'anonymous') + ' ' + url.split('?')[0].split('/').pop())
          id = parent.get(id)
        }
        const label = frames.slice(0, 6).join(' ← ')
        stacks[label] = (stacks[label] || 0) + Math.round(profile.timeDeltas[i] / 1000)
      })
      fs.writeFileSync(
        out + '/cpu.json',
        JSON.stringify(
          Object.entries(stacks)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 40),
          null,
          2,
        ),
      )
    }
    console.log(result, posts)
    fs.writeFileSync(out + '/' + mode + '.json', JSON.stringify({ ...result, posts }, null, 2))
    await p.screenshot({ path: out + '/' + mode + '.png' })
    const state = () =>
      p.evaluate(() => ({
        requests: log.requests,
        sounds: log.sounds,
        gains: log.gains,
        box: document.querySelector('.air-player').getBoundingClientRect().toJSON(),
        full: log.full,
      }))
    console.log('player', await state())
    if(checkChime){
      try {
        await checkChime(btn)
      } finally {
        await c.send('Page.stopScreencast')
        // JPEG encoding can finish out of order. Keep presentation timestamps,
        // rounding absolute positions once so reordered frames cannot extend the movie.
        fs.writeFileSync(dir+'/timestamps.json',JSON.stringify(frames))
        frames.sort((a,b)=>a.time-b.time)
        const ticks=new Map(frames.map(f=>[Math.round((f.time-frames[0].time)*1000),f.name]))
        const ordered=[...ticks]
        fs.writeFileSync(dir+'/frames.txt',ordered.map(([ms,name],i)=>
          "file '"+name+"'\noption framerate 1000\nduration "+(((ordered[i+1]?.[0]??ms+50)-ms)/1000)).join('\n'))
      }
      // Align the single continuous mix with the screencast, even if the
      // context was suspended between recorder creation and the first sound.
      const proof=JSON.parse(fs.readFileSync(out+'/proof.json','utf8'))
      const {origin,rip}=await p.evaluate(()=>({origin:performance.timeOrigin,rip:log.rip}))
      const frameOrigin=frames[0].time
      const offsets=[rip[0]-(rip[1]-proof.zero)-frameOrigin,
        ...proof.bells.map(b=>(origin+b.at)/1000-(b.audio-proof.zero)-frameOrigin)]
      const offset=[...offsets].sort((a,b)=>a-b)[1]
      fs.writeFileSync(dir+'/alignment.json',JSON.stringify({offset,offsets,frameOrigin,origin},null,2))
      assert(Math.max(...offsets)-Math.min(...offsets)<.15,'audio clock drift')
      fs.writeFileSync(dir+'/offset.txt',String(offset))
      return
    }
    if (mode === 'lost') {
      const current = await (await ctx.request.get(base + '/api/v1/me/active-state')).json()
      assert(current.focus && current.journey)
      assert.equal(boarded?.id, current.journey.id)
      assert.equal((await state()).sounds.filter(([d])=>Math.abs(d-3.144)<.002).length,1)
      console.log('PASS recovered committed journey after lost response')
    }
    if (mode === 'before') return
    assert.equal(posts, mode === 'retry' ? 2 : 1)
    if (mode === 'deny') {
      await btn('소리 켜기').first().click({ timeout: 10000 })
      await p.waitForFunction(() => log.sounds.some((s) => s[1]), null, { timeout: 6000 })
      await wait(500)
    }
    if (mode === 'record') {
      await wait(2600)
      await btn('개인 환경음').click()
      await wait(1600)
      await p.screenshot({ path: out + '/mix.png' })
      await btn('개인 환경음').click()
      await wait(11500)
      await c.send('Page.stopScreencast')
      const audio = await p.evaluate(async () => {
        rec.stop()
        return {
          url: await data,
          start: log.rip[0] - (log.rip[1] - log.zero),
          rip: log.rip,
          zero: log.zero,
        }
      })
      fs.writeFileSync(dir + '/sound.webm', Buffer.from(audio.url.split(',')[1], 'base64'))
      fs.writeFileSync(
        dir + '/sync.json',
        JSON.stringify({
          rip: audio.rip,
          zero: audio.zero,
          start: frames[0].time,
          end: frames.at(-1).time,
        }),
      )
      fs.writeFileSync(dir + '/delay.txt', String(Math.round((audio.start - frames[0].time) * 1000)))
      fs.writeFileSync(
        dir + '/frames.txt',
        frames
          .map(
            ({ name, time }, i) =>
              "file '" +
              name +
              "'\noption framerate 1000\nduration " +
              Math.max(0.001, (frames[i + 1]?.time ?? time + 0.05) - time),
          )
          .join('\n'),
      )
      fs.writeFileSync(out + '/take.txt', dir)
    }
    if (mode === 'touch') {
      await p.setViewportSize({ width: 860, height: 412 })
      await wait(900)
      await p.screenshot({ path: out + '/landscape.png' })
    }
    if (mode === 'final') {
      const start = await p.locator('.flight-film video').evaluate((v) => v.currentTime)
      assert.equal(result.plays, 1)
      assert.deepEqual(result.full, [true])
      assert.equal(result.video[0][0], 1280)
      assert.equal(result.video[0][2], true)
      await p.keyboard.press('Escape')
      await wait(300)
      const fallback = await p.evaluate(() => !!document.fullscreenElement)
      console.log('Escape required document.exitFullscreen fallback', fallback)
      if (fallback) await p.evaluate(() => document.exitFullscreen())
      await wait(350)
      await btn('전체화면').click()
      await btn('전체화면 종료').click()
      const current = await p.locator('.flight-film video').evaluate((v) => v.currentTime)
      assert(current > start)
      const actual = await state()
      assert.equal(actual.box.width, 1366)
      assert.equal(actual.box.height, 768)
      assert.equal(actual.sounds.filter(([d]) => Math.abs(d-3.144)<.002).length, 1)
      assert.equal(posts, 1)
      await p.screenshot({ path: out + '/window.png' })
      console.log('PASS fullscreen exit, manual re-entry, playback advanced, no repeated chime')
    }
    if (mode === 'after' || mode === 'record') {
      if (await p.evaluate(() => !!document.fullscreenElement))
        await p.evaluate(() => document.exitFullscreen())
      await wait(420)
      assert.equal(await p.evaluate(() => !!document.fullscreenElement), false)
      if (boarded) {
        const stateBefore = await (await ctx.request.get(base + '/api/v1/me/active-state')).json()
        assert.equal(stateBefore.journey.id, boarded.id)
        assert(stateBefore.focus)
      }
    }
    if (mode === 'verify') {
      const active = async () => await (await ctx.request.get(base + '/api/v1/me/active-state')).json()
      const a = await active()
      assert(a.focus && a.journey)
      const h = await boardingRequest.allHeaders()
      for (const key of [h['idempotency-key'], randomUUID()]) {
        const replay = await ctx.request.post(boardingRequest.url(), {
          headers: { Origin: base, 'X-CSRF-TOKEN': h['x-csrf-token'], 'Idempotency-Key': key },
          data: boardingRequest.postDataJSON(),
        })
        assert(replay.ok())
        assert.equal((await replay.json()).id, a.journey.id)
      }
      const b = await active()
      assert.equal(a.focus.id, b.focus.id)
      assert.equal(a.journey.id, b.journey.id)
      await btn('영상 일시정지').click()
      await btn('영상 재생').click()
      await btn('내 좌석 · 기내').click()
      await p.locator('.air-player .boarding-viewport').waitFor()
      await p.locator('.air-switch').click()
      await btn('개인 환경음').click()
      await p.getByLabel('전체 음량', { exact: true }).fill('0.31')
      await btn('전체 음소거').click()
      const launches = (await state()).sounds.filter(([d]) => Math.abs(d-3.144)<.002).length
      assert.equal(launches, 0)
      await p.reload()
      await p.locator('.air-player').waitFor()
      await btn('개인 환경음').click()
      assert.equal(await p.getByLabel('전체 음량', { exact: true }).inputValue(), '0.31')
      await btn('소리 켜기').first().waitFor()
      assert.equal((await state()).sounds.length, 0)
      assert.equal((await active()).focus.id, a.focus.id)
      console.log('PASS same and fresh keys, one journey and focus, pause, cabin, mute, 31%, reload')
    }
    const details = await state()
    console.log(details)
    fs.writeFileSync(out + '/' + mode + '-detail.json', JSON.stringify(details, null, 2))
    if(mode==='quality'){
      const chart=p.locator('.air-atlas .route-chart')
      const land=chart.locator('canvas')
      await p.waitForFunction(()=>document.querySelector('.air-atlas canvas')?.width>0)
      const pixels=()=>land.evaluate(el=>{
        const data=el.getContext('2d').getImageData(0,0,el.width,el.height).data
        return new Set(data.filter((_,i)=>i%4===0)).size
      })
      assert(await pixels()>1)
      await btn('지도 확대').click()
      const vb=await chart.locator('svg').getAttribute('viewBox')
      await btn('지도 더 확대').click()
      assert.notEqual(await chart.locator('svg').getAttribute('viewBox'),vb)
      await btn('전체 항로').click()
      await btn('축소').click()
      await btn('영상 설정').click()
      const video=p.locator('.flight-film video')
      const before=await video.evaluate(v=>v.currentTime)
      await p.getByLabel('화질',{exact:true}).selectOption('original')
      await p.waitForFunction(t=>{
        const v=document.querySelector('.flight-film video')
        return v.videoWidth>=3840 && !v.paused && v.currentTime>t+.5
      },before,{timeout:35000})
      const original=await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.currentTime,v.playbackRate])
      await p.screenshot({path:out+'/original.png'})
      assert.equal((await state()).sounds.filter(([d])=>Math.abs(d-3.144)<.002).length,1)
      assert.equal(posts,1)
      fs.writeFileSync(out+'/original.json',JSON.stringify({before,original}))
      console.log('PASS original resolution, advancing clock, no repeated chime',original)
    }
  } catch (e) {
    console.log(
      (
        await p
          .locator('body')
          .innerText({ timeout: 2000 })
          .catch(() => '')
      ).slice(-500),
    )
    throw e
  } finally {
    await ctx.close()
    await b.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
