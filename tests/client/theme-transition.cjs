// Start-Studio.ps1 -Check -ServeOnly, then node tests/client/theme-transition.cjs desktop|mobile [route ...]
// Optional THEME_RECORD=1 emits timestamped Chrome screencast frames for each route.
const { chromium } = require('playwright-core')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const base = 'http://127.0.0.1:18390'
const mobile = process.argv[2] === 'mobile'
const recording = process.env.THEME_RECORD === '1'
const out = 'work/theme/' + (mobile ? 'mobile' : 'desktop') + '/'
const routes = process.argv.length > 3 ? process.argv.slice(3) :
  ['login','signup','flight','explore','community','journal','mypage','mate','avatar-studio','home']
const wait = ms => new Promise(r => setTimeout(r,ms))
const switcher = '.topbar .theme-switch'
fs.mkdirSync(out,{recursive:true})

async function signUp(p) {
  const api = base + '/api/v1/auth/'
  const token = (await (await p.request.get(api+'csrf')).json()).token
  const res = await p.request.post(api+'signup', {
    headers:{'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID()},
    data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:'여행자'+randomUUID().slice(0,4)}
  })
  assert(res.ok(),'isolated QA account '+res.status())
}

async function visit(p, route) {
  const guest = ['login','signup'].includes(route)
  const slug = guest ? 'auth' : route === 'home' ? '' : route
  await p.goto(base+'/#/'+slug,{waitUntil:'domcontentloaded'})
  if(guest) {
    await p.locator('.form-card').waitFor()
    if(route === 'signup') await p.getByRole('button',{name:'회원가입',exact:true}).click()
    assert.equal(await p.locator('.form-card h1').innerText(),route === 'login' ? '로그인' : '회원가입')
  } else if(route === 'home') {
    await p.locator('.landing-hero').waitFor()
    await p.locator('.overture').waitFor({state:'detached'})
    await p.waitForTimeout(800)
    await p.evaluate(()=>scrollTo(0,innerHeight*.6))
  } else if(route === 'mypage') {
    await p.locator('.account-grid').waitFor()
  } else {
    await p.locator('.hero-page .hero').first().waitFor()
    if(route === 'mate') {
      await p.frameLocator('.mail-stage iframe').locator('#hodu-faithful').waitFor()
      await p.locator('.mail-stage').evaluate(e=>e.scrollIntoView({block:'center'}))
    }
    if(route === 'avatar-studio') {
      await p.locator('.crew .item').filter({hasText:'기린'}).first().click()
      await p.locator('.sets button').last().click()
      await p.locator('.orbit canvas').waitFor()
      await p.locator('.portrait [role=status]').waitFor({state:'hidden'})
      await p.locator('.lens').getByText('측면',{exact:true}).click()
      await p.locator('.studio').evaluate(e=>e.scrollIntoView({block:'center'}))
    }
  }
  await p.locator(switcher).waitFor()
  await p.evaluate(()=>document.fonts.ready.then(()=>{}))
  await wait(850)
}

// Keep frame timestamps from Chrome. Neither speed up nor synthesize intermediate colours.
async function record(p, route) {
  const dir = out + route + '/'
  fs.mkdirSync(dir,{recursive:true})
  const cdp = await p.context().newCDPSession(p), frames = []
  cdp.on('Page.screencastFrame', f=>{
    cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
    if(!frames.length || frames.at(-1).t < f.metadata.timestamp)frames.push({t:f.metadata.timestamp, data:f.data})
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:86,everyNthFrame:1})
  await wait(360)
  return async () => {
    await cdp.send('Page.stopScreencast')
    await cdp.detach()
    assert(frames.length>2)
    const list = frames.map(({data,t},i)=>{
      fs.writeFileSync(dir+i+'.jpg',Buffer.from(data,'base64'))
      return 'file '+i+'.jpg\nduration '+Math.max(.001,(frames[i+1]?.t??t+.38)-t)
    })
    fs.writeFileSync(dir+'times.txt',list.join('\n')+'\nfile '+(frames.length-1)+'.jpg\n')
    console.log(route,'frames',frames.length)
  }
}

// Capture an actual pointer click before Vue handles it, then sample paints.
function arm(selector) {
  const btn = document.querySelector(selector)
  const root = document.documentElement
  const hero = document.querySelector('.hero-page .hero')
  const canvas = document.querySelector('.orbit canvas')
  const demo = document.querySelector('.mail-stage iframe')?.contentDocument
  const video = [...document.querySelectorAll('video')].find(v=>!v.paused)
  const modelCount = () => performance.getEntriesByType('resource').filter(e=>/\.glb(\?|$)/.test(e.name)).length
  const controls = () => [...document.querySelectorAll('.fitting [aria-pressed=true]')].map(e=>[e.textContent,e.title])
  const selected = JSON.stringify(controls()), models = modelCount()
  const position = () => [scrollX,scrollY,...(hero ? ['x','y','width','height'].map(k=>hero.getBoundingClientRect()[k]) : [])]
  const initial = position()
  window.measureTheme = new Promise(resolve => btn.addEventListener('click',()=>{
    const start = performance.now(), samples = [], events = [], media = []
    const onMedia = e=>media.push(e.type)
    const motion = {}
    const onTransition = e=>{
      if(e.animationName !== 'atlas-palette')return
      if(e.type==='animationstart') {
        const style=getComputedStyle(root,'::view-transition-old(root)')
        motion.ui=[parseFloat(style.animationDuration)*1000+' '+style.animationTimingFunction]
        motion.layer=e.pseudoElement
      }
      events.push([e.type,e.elapsedTime])
    }
    const signals=['animationstart','animationend','animationcancel']
    for(const name of signals)document.addEventListener(name,onTransition)
    for(const name of ['pause','emptied','loadstart'])video?.addEventListener(name,onMedia)
    const frame = () => {
      const ms = performance.now()-start
      const bg = getComputedStyle(document.body).backgroundColor
      samples.push([Math.round(ms),bg,position()])
      if(ms<710 || (ms<5100 && (events.length<2 || root.hasAttribute('data-theme-changing'))))return requestAnimationFrame(frame)
      for(const name of signals)document.removeEventListener(name,onTransition)
      for(const name of ['pause','emptied','loadstart'])video?.removeEventListener(name,onMedia)
      resolve({theme:root.dataset.theme,saved:localStorage.getItem('atlas.theme'),samples,events,
        stable:samples.every(s=>s[2].every((n,i)=>Math.abs(n-initial[i])<1)),
        avatar:canvas ? canvas===document.querySelector('.orbit canvas') && models===modelCount()
          && JSON.stringify(controls())===selected : null,
        demo:demo ? demo===document.querySelector('.mail-stage iframe')?.contentDocument && demo.documentElement.dataset.theme===root.dataset.theme : null,
        video:video ? video.isConnected && !video.paused && !media.length : null,
        motion})
    }
    requestAnimationFrame(frame)
  },{once:true,capture:true}))
}

async function checkRoute(p, route) {
  await visit(p,route)
  const stop = recording && await record(p,route)
  const toggle = p.locator(switcher)
  for(const theme of ['dark','light']) {
    if(route==='avatar-studio') {
      assert.equal(await p.locator('.lens [aria-pressed=true]').innerText(),'측면')
      assert.match(await p.locator('.crew [aria-pressed=true]').textContent(),/기린/)
    }
    await p.evaluate(arm,switcher)
    await (mobile ? toggle.tap() : toggle.click())
    const m = await p.evaluate(()=>window.measureTheme)
    fs.writeFileSync(out+route+'-'+theme+'.json',JSON.stringify(m))
    console.log(route,theme,m.samples.length,new Set(m.samples.map(s=>s[1])).size,
      JSON.stringify([m.events,m.stable,m.avatar,m.video,m.demo,m.motion]))
    assert.equal(m.theme,theme)
    assert.equal(m.saved,theme)
    assert.equal(m.samples.at(-1)[1],theme==='dark'?'rgb(20, 20, 25)':'rgb(243, 240, 234)')
    assert.deepEqual(m.events,[['animationstart',0],['animationend',.28]])
    assert(m.stable && m.avatar!==false && m.demo!==false && m.video!==false)
    assert.deepEqual(m.motion.ui,['280 ease'])
    assert.equal(m.motion.layer,'::view-transition-old(root)')
    await wait(300)
  }
  if(stop)await stop()
}

async function edgeCases(p) {
  const toggle = p.locator(switcher)
  await p.goto(base+'/#/explore')
  await p.locator('.hero-page .hero').first().waitFor()
  await p.evaluate(async sel=>{
    for(let n=0;n<7;n++) {
      document.querySelector(sel).click()
      await new Promise(r=>setTimeout(r,45))
    }
  },switcher)
  await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-theme-changing'))
  const mode = ()=>p.locator('html').getAttribute('data-theme')
  assert.equal(await mode(),'dark')
  assert.equal(await p.locator('[data-theme-changing]').count(),0)
  await p.goto(base+'/#/community')
  await p.locator('.hero-page .hero').first().waitFor()
  assert.equal(await mode(),'dark')
  await p.reload()
  await toggle.waitFor()
  assert.equal(await mode(),'dark')
  async function still(theme) {
    await p.locator('html[data-still]').waitFor()
    await p.evaluate(()=>{window.moving=[]; document.addEventListener('transitionrun',e=>{
      if(e.target===document.body || e.target.closest('.theme-switch,.topbar')) window.moving.push(e.target.tagName+' '+e.propertyName)
    })})
    await toggle.click()
    await wait(380)
    assert.equal(await mode(),theme)
    assert.equal(await p.locator('html[data-theme-changing]').count(),0)
    assert.deepEqual(await p.evaluate(()=>window.moving),[])
  }
  await p.emulateMedia({reducedMotion:'reduce'})
  await still('light')
  await p.emulateMedia({reducedMotion:'no-preference'})
  await p.evaluate(()=>localStorage.setItem('atlas.reduceMotion','1'))
  await p.reload()
  await still('dark')
  console.log('PASS rapid switches, navigation, reload and both reduced motion preferences')
}

;(async()=>{
  const browser = await chromium.launch({channel:'chrome'})
  const errors = []
  try {
    const viewport = mobile ? {width:390,height:844} : {width:1160,height:760}
    console.log('Chrome',browser.version(),viewport)
    const page = async()=>{
      const p = await browser.newPage({viewport,deviceScaleFactor:1,locale:'ko-KR',
        colorScheme:'light',isMobile:mobile,hasTouch:mobile})
      p.setDefaultTimeout(35000)
      p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
      return p
    }
    for(const guest of [true,false]){
      const group = routes.filter(r=>['login','signup'].includes(r)===guest)
      if(!group.length) continue
      const p = await page()
      if(!guest) await signUp(p)
      for(const route of group) await checkRoute(p,route)
      if(group.includes('explore'))await edgeCases(p)
      await p.close()
    }
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
})().catch(e=>{console.error(e.stack);process.exitCode=1})
