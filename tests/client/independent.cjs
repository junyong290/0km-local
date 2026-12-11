// Only the disposable verification instance accepts synthetic registrations here.
const { chromium } = require('playwright-core')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const output = path.resolve(__dirname, '../../server/.runtime/check/evidence/browser')
const origin = 'http://127.0.0.1:18390'
async function run() {
  fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({
    channel: process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    executablePath: process.env.ZERO_BROWSER_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}})
    page.setDefaultTimeout(60000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => {
      if (/team\.html|localhost:8080|127\.0\.0\.1:8080/.test(req.url())) errors.push('unexpected dependency')
    })
    const button = name => page.getByRole('button',{name,exact:true})
    const go = async route => { await page.goto(origin+'/#/'+route,{timeout:90000}) }
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready)
      await page.waitForFunction(() => !document.querySelector('.page-reveal-enter-active'))
      await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'})
    }
    await go('')
    await page.getByText('여행 시작하기',{exact:true}).first().waitFor()
    await page.waitForFunction(() => Array.from(document.querySelectorAll('video')).some(v=>v.currentTime>0))
    assert.equal(await page.getByText(/여행 데스크|커리어 라운지/).count(),0)
    await shot('home')
    await go('explore')
    await page.locator('main h3').filter({hasText:/한강 노을/}).first().waitFor()
    await page.locator('main img').first().evaluate(img=>img.decode())
    await shot('spaces')
    await go('flight')
    await page.locator('#departure-board').waitFor()
    await page.locator('.destination-board button').first().waitFor()
    await shot('flight')
    await page.setViewportSize({width:390,height:844})
    await go('auth')
    await button('아이디 찾기').waitFor()
    await shot('login-mobile')
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await button('회원가입').click()
    const tag=randomUUID().slice(0,12), password=randomUUID()
    await page.locator('input[autocomplete=nickname]').fill('QA'+tag)
    await page.locator('input[type=email]').fill(tag+'@example.test')
    await page.locator('input[type=password]').first().fill(password)
    await page.locator('input[type=password]').last().fill(password)
    await button('가입하기').click()
    await button('저장했어요').waitFor()
    assert.equal((await page.locator('output.recovery-code').innerText()).length,39)
    await button('저장했어요').click()
    await page.waitForURL(origin+'/#/avatar-studio')
    await page.getByRole('heading',{name:'아바타 스튜디오'}).waitFor()
    await go('mypage')
    await page.getByText('계정 복구 코드 발급').waitFor()
    await button('로그아웃').click()
    await page.waitForFunction(()=>!document.body.innerText.includes('로그아웃'))
    assert.deepEqual(errors,[])
    console.log('PASS home video, spaces, flight, mobile login, signup, recovery issuance, profile, logout')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
