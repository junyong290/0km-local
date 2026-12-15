// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium } = require('playwright-core')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const dir = 'work/keepsake/', base = 'http://127.0.0.1:18390'
const login = base + '/#/auth?next=/mypage'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const button = (p, name) => p.getByRole('button', {name, exact:true})
const shot = (p,name) => p.screenshot({path:dir+'login-'+name+'.png',fullPage:false})
const desktop = { viewport:{width:1360,height:840}, deviceScaleFactor:1, locale:'ko-KR',colorScheme:'light' }
fs.mkdirSync(dir, {recursive:true})

// Record only blank forms. No member data, error details or cookies go into the clip.
async function movie(p) {
  const frames = []
  const c = await p.context().newCDPSession(p)
  c.on('Page.screencastFrame', e => {
    c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
    frames.push({ t:e.metadata.timestamp, jpg:Buffer.from(e.data,'base64') })
  })
  await p.goto(login)
  await p.locator('.access-shell').waitFor()
  await p.evaluate(async () => { await document.fonts.ready; await new Promise(r=>requestAnimationFrame(r)) })
  await p.addInitScript(()=>{
    const observer = new MutationObserver(() => {
      if(document.querySelector('.access-shell.opening')) {
        window.openedAt=Date.now()/1000
        observer.disconnect()
      }
    })
    observer.observe(document,{childList:true,subtree:true})
  })
  await c.send('Page.startScreencast',{format:'jpeg',quality:88,everyNthFrame:1})
  await p.reload()
  await p.waitForFunction(()=>window.openedAt)
  const start = await p.evaluate(()=>window.openedAt)
  await p.locator('.access-shell:not(.opening)').waitFor()
  await wait(380)
  await button(p,'회원가입').click()
  await wait(1240)
  await button(p,'이미 계정이 있으신가요? 로그인').click()
  await wait(1150)
  const end = await p.evaluate(()=>Date.now()/1000)
  await c.send('Page.stopScreencast')
  await c.detach()
  const stills = frames.filter(f=>f.t>=start)
  console.log('Chrome screencast frames',stills.length,'duration',Math.round((end-start)*1000))
  assert(stills.length>10)
  const output = []
  for(let tick=start, i=0;tick<end;tick+=1/30) {
    while(i+1<stills.length && stills[i+1].t<=tick) i++
    output.push(stills[i].jpg)
  }
  for(const [idx, offset] of [.065,.31,.58,.75,1.16].entries()) {
    fs.writeFileSync(dir+'login-stage-'+idx+'.jpg',output[Math.round(offset*30)])
  }
  encode(output,'login.mp4')
}

// Sample the live CSS timeline separately from the real-time recording. The
// screencast can skip entire stages on laptops doing a build at the same time.
async function timeline(p) {
  const c = await p.context().newCDPSession(p)
  const output=[]
  const shell=p.locator('.access-shell')
  const freeze=async t=>{
    const state=await shell.evaluate((el,ms)=>{
      for(const anim of el.getAnimations({subtree:true})) {
        const entering=anim.effect.target.matches('.access-exchange-enter-active')
        anim.pause()
        anim.currentTime=entering?Math.max(0,ms-180):ms
      }
      const form=el.querySelector('form')
      return [form.className,getComputedStyle(form).opacity, getComputedStyle(form).visibility]
    },t)
    if(output.length>=57 && t>0 && t<360) console.log('State',Math.round(t),...state)
    const {data}=await c.send('Page.captureScreenshot',{format:'jpeg',quality:90})
    output.push(Buffer.from(data,'base64'))
  }
  const hold=n=>{ for(let i=0;i<n;i++)output.push(output.at(-1)) }
  await p.goto(login)
  await shell.waitFor()
  const initial=Date.now()
  await p.clock.install({time:initial})
  await p.clock.pauseAt(initial+20000)
  await p.reload()
  await p.clock.runFor(250)
  await shell.waitFor()
  await p.evaluate(async ()=>{
    const sky=new Image()
    sky.src='/media/cabin-sky.jpg'
    await Promise.all([sky.decode(),document.fonts.ready])
  })
  await c.send('Animation.enable')
  await c.send('Animation.setPlaybackRate',{playbackRate:0})
  for(let i=0;i<=44;i++)await freeze(i*1000/30)
  hold(12)
  for(const [idx, offset] of [1,9,17,21,31].entries()) {
    fs.writeFileSync(dir+'login-timeline-'+idx+'.jpg',output[offset])
  }
  console.log('Sampled glass, pane and form reveal')
  await p.clock.runFor(1600)
  for(const signup of [true,false]) {
    await p.locator('.recovery-links .link-button').evaluate(el=>el.click())
    await p.clock.runFor(35)
    for(let i=0;i<5;i++)await freeze(i*1000/30)
    await p.clock.runFor(185)
    assert.equal(await p.locator('form.first').count(),signup?1:0)
    for(let i=5;i<24;i++)await freeze(i*1000/30)
    await shell.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>a.finish()))
    await p.clock.runFor(840)
    await freeze(820)
    hold(14)
    console.log('Sampled',signup?'signup':'login')
  }
  await c.detach()
  encode(output,'login-timeline.mp4')
}

function encode(output,file) {
  const encoder = process.env.FFMPEG || dir+'media/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe'
  const result = spawnSync(encoder,['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30',
    '-i','pipe:0','-c:v','libx264','-threads','2','-preset','veryfast','-crf','16','-pix_fmt','yuv420p',
    '-movflags','faststart', dir+file], {windowsHide:true,input:Buffer.concat(output)})
  if(result.error) throw result.error
  assert.equal(result.status,0,result.stderr.toString().slice(-120))
}

async function specs(p) {
  const shell = p.locator('.access-shell')
  const theme = p.locator('.topbar .theme-switch')
  const idle = () => p.locator('.access-shell:not(.opening)').waitFor()
  const check = async (tag, signup) => {
    await idle()
    const data = await shell.evaluate(el=>{
      const {height, width} = el.getBoundingClientRect()
      const brand = getComputedStyle(el.querySelector('.kakao')).backgroundColor
      const left = el.querySelector('aside').getBoundingClientRect().left
      const form = el.querySelector('form').getBoundingClientRect().left
      return {height,width,left,form,brand,scroll:document.documentElement.scrollWidth-window.innerWidth}
    })
    assert.equal(data.brand,'rgb(254, 229, 0)')
    assert.equal(data.scroll,0)
    assert.equal(await shell.locator('form').count(),1)
    assert.equal(await shell.locator('input[type=password]').count(), signup?2:1)
    if(p.viewportSize().width>780) assert.equal(data.form < data.left, signup)
    console.log(tag, data.width+'x'+data.height)
    return data.height
  }
  await p.goto(login)
  const size = await check('login',false)
  await shot(p,'desktop')
  await button(p,'회원가입').click()
  await wait(900)
  assert.equal(await check('signup',true),size)
  await shot(p,'signup')
  await theme.click()
  await wait(560)
  assert.equal(await check('signup-dark',true),size)
  await shot(p,'dark-signup')
  await button(p,'이미 계정이 있으신가요? 로그인').click()
  await wait(920)
  assert.equal(await check('login-dark',false),size)
  await shot(p,'dark')
  await p.reload()
  await p.locator('.access-shell.opening').waitFor()
  await p.keyboard.press('Tab')
  assert.equal(await p.locator('.opening').count(),0)
  await p.reload()
  await p.locator('.access-shell.opening').waitFor()
  await p.mouse.click(20,200)
  assert.equal(await p.locator('.opening').count(),0)
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.reload()
  await idle()
  assert.equal(await shell.evaluate(el=>el.getAnimations({subtree:true}).length),0)
  await button(p,'회원가입').focus()
  await p.keyboard.press('Enter')
  await p.waitForFunction(()=>document.activeElement?.autocomplete==='nickname')
  assert.equal(await shell.evaluate(el=>el.getAnimations({subtree:true}).length),0)
  await button(p,'이미 계정이 있으신가요? 로그인').click()
  await p.emulateMedia({reducedMotion:'no-preference'})
  for(let i=0;i<4;i++) {
    await p.locator('form:not([inert]) .link-button').click()
    await p.locator('form:not([inert]) input[type=email]').waitFor()
  }
  await wait(850)
  await check('switches',false)
  await button(p,'비밀번호 찾기').click()
  await p.getByRole('heading',{name:'비밀번호 재설정'}).waitFor()
  await button(p,'로그인으로 돌아가기').click()
  await button(p,'아이디 찾기').click()
  await button(p,'아이디 확인').waitFor()
  await button(p,'로그인으로 돌아가기').click()
  if(await p.locator('button.kakao').isDisabled()) {
    await p.getByText(/카카오 로그인을 준비 중/).waitFor()
    console.log('Kakao disabled state on Check server')
  }
  await p.goto(base+'/#/auth?oauth=cancel')
  await p.reload()
  await p.getByRole('alert').filter({hasText:'취소'}).waitFor()
  assert.equal(await p.locator('.access-confirm').count(),0)
}

async function small(p) {
  await p.goto(login)
  await p.locator('.access-shell:not(.opening)').waitFor()
  await shot(p,'mobile')
  await button(p,'회원가입').tap()
  await wait(550)
  await p.screenshot({path:dir+'login-mobile-signup.png',fullPage:true})
  await p.locator('input[autocomplete=nickname]').fill('여행자')
  await p.locator('input[type=email]').fill('demo@example.test')
  await p.locator('input[type=password]').first().fill('mismatch')
  await p.locator('input[type=password]').last().fill('2nd-mismatch')
  await button(p,'가입하기').tap()
  await p.getByRole('alert').filter({hasText:'일치하지 않습니다'}).waitFor()
  await p.screenshot({path:dir+'login-mobile-error.png',fullPage:true})
  await p.locator('.topbar .theme-switch').tap()
  await wait(470)
  await p.screenshot({path:dir+'login-mobile-light.png',fullPage:true})
  await p.setViewportSize({width:320,height:480})
  await p.locator('input[type=password]').last().focus()
  await button(p,'가입하기').scrollIntoViewIfNeeded()
  assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth))
  await button(p,'이미 계정이 있으신가요? 로그인').tap()
  await wait(550)
  assert.equal(await p.locator('form input[type=password]').count(),1)
  console.log('Mobile touch, narrow screen, scroll')
}

async function account(p) {
  const email = randomUUID()+'@example.test', password=randomUUID()
  const code = p.locator('output.recovery-code')
  const success = p.locator('.access-confirm')
  const passwordField = p.locator('input[autocomplete=current-password]')
  await p.goto(login)
  await button(p,'회원가입').click()
  await p.locator('input[autocomplete=nickname]').fill('여행'+randomUUID().slice(0,7))
  await p.locator('input[type=email]').fill(email)
  await p.locator('input[type=password]').first().fill(password)
  await p.locator('input[type=password]').last().fill(password)
  await button(p,'가입하기').click()
  await code.waitFor()
  assert.equal((await code.innerText()).length,39)
  await button(p,'저장했어요').click()
  await p.waitForURL(base+'/#/mypage')
  await button(p,'로그아웃').click()
  await button(p,'로그아웃').waitFor({state:'detached'})
  assert.equal((await p.request.get(base+'/api/v1/me')).status(),401)
  await p.goto(login)
  await p.locator('input[type=email]').fill(email)
  await passwordField.fill('QA-invalid')
  await button(p,'비밀번호 표시').click()
  assert.equal(await passwordField.getAttribute('type'),'text')
  await button(p,'비밀번호 숨기기').click()
  await passwordField.press('Enter')
  await p.getByRole('alert').waitFor()
  assert.equal(await success.count(),0)
  await passwordField.fill(password)
  await p.locator('.check input').check()
  let requests=0
  p.on('request',req=>{if(req.url()===base+'/api/v1/auth/login') requests++})
  await p.evaluate(()=>{
    const form = document.querySelector('.access form')
    // An immediate repeat from another input source, within the same UI task.
    form.addEventListener('submit',()=>{
      form.requestSubmit()
      queueMicrotask(()=>{ window.locked = form.querySelector('button.btn.dark').disabled })
    }, {once:true})
    const observer = new MutationObserver(()=>{
      if(document.querySelector('.access-confirm')) {
        window.confirmed = true
        observer.disconnect()
      }
    })
    observer.observe(document.body,{childList:true,subtree:true})
  })
  const response = p.waitForResponse(r=>r.url()===base+'/api/v1/auth/login')
  await passwordField.press('Enter')
  assert.equal((await response).status(),200)
  await p.waitForURL(base+'/#/mypage')
  assert(await p.evaluate(()=>window.locked && window.confirmed))
  assert.equal(requests,1)
  const remembered=(await p.context().cookies()).find(c=>c.name.startsWith('ZKM_DEVICE_'))
  assert(remembered && remembered.httpOnly && remembered.expires>Date.now()/1000+86400)
  await p.reload()
  await button(p,'로그아웃').click()
  await button(p,'로그아웃').waitFor({state:'detached'})
  assert.equal((await p.request.get(base+'/api/v1/me')).status(),401)
  console.log('Signup, recovery, login failure, retry, success check, Enter, remember, redirect, logout')
}

async function run() {
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try {
    const errors = []
    const stage = process.argv[2] || 'checks'
    for(const fn of [specs,small,account,movie,timeline]) {
      if(stage==='checks' ? [movie,timeline].includes(fn) : stage!=='all' && stage!==fn.name) continue
      const p = await browser.newPage(fn===small ? {...desktop, viewport:{width:390,height:844},
        colorScheme:'dark',isMobile:true,hasTouch:true} : desktop)
      p.on('pageerror',e=>errors.push(e.name))
      if (fn===specs || fn===small) {
        p.on('request',r=>{if(/hand_landmarker|mediapipe|vision_wasm/i.test(r.url()))errors.push('tracking assets')})
        await p.addInitScript(()=>{
          navigator.mediaDevices.getUserMedia = async () => {
            sessionStorage.setItem('mediaRequested','1')
            throw new Error('Unexpected media request')
          }
        })
      }
      p.setDefaultTimeout(15000)
      await fn(p)
      assert(!await p.evaluate(()=>sessionStorage.getItem('mediaRequested')))
      await p.close()
    }
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
run().catch(err=>{console.error(err.stack.replace(/[a-f0-9-]{30,}/gi,'…'));process.exitCode=1})
