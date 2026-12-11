// Read-only Chrome checks. Run from the repo with ZERO_TEST_ORIGIN set.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const origin = process.env.ZERO_TEST_ORIGIN || 'http://127.0.0.1:18388'
const out = process.env.ATLAS_EVIDENCE
if (out) fs.mkdirSync(out,{recursive:true})
async function main() {
  const browser = await chromium.launch({channel:'chrome',timeout:120000})
  const report = {browser:browser.version(), widths:[], errors:[], mutations:[]}
  const shot = async(p,name)=>{if(out) await p.screenshot({path:out+'/'+name+'.png'})}
  try {
    for (const width of [1360,390,320,820]) {
      const page = await browser.newPage({viewport:{width,height:850},deviceScaleFactor:1,isMobile:width<800,hasTouch:width<800})
      page.on('pageerror',e=>report.errors.push(e.message))
      page.on('request',r=>{if(r.method()!=='GET' && r.url().includes('/api/')) report.mutations.push(r.method()+' '+new URL(r.url()).pathname)})
      await page.goto(origin+'/#/',{waitUntil:'domcontentloaded'})
      await page.locator('.landing-hero').waitFor()
      await page.waitForFunction(()=>document.querySelector('.landing-film')?.currentTime>0)
      await page.waitForFunction(()=>!document.querySelector('.opening-mark'))
      const scan = ()=>page.evaluate(()=>({
        height:document.querySelector('.topinner').clientHeight,
        overflow:document.documentElement.scrollWidth>innerWidth,
        y:scrollY, anchor:Math.round(document.querySelector('.flight-chapter').getBoundingClientRect().top+scrollY)
      }))
      const top=await scan()
      assert(!top.overflow)
      assert(Math.abs(top.height-(width>800?80:68))<=1, JSON.stringify(top))
      await shot(page,'home-'+width)
      await page.locator('.flight-frame').evaluate(e=>e.scrollIntoView({block:'center'}))
      await page.waitForFunction(()=>document.querySelector('.landing-film').paused && document.querySelector('.flight-frame video').currentTime>0)
      await page.waitForTimeout(550)
      const down=await scan()
      assert(!down.overflow)
      assert(Math.abs(down.height-(width>800?60:56))<=1, JSON.stringify(down))
      assert.equal(top.anchor,down.anchor)
      await shot(page,'chapter-'+width)
      await page.locator('.together').evaluate(e=>e.scrollIntoView({block:'start'}))
      await page.waitForTimeout(660)
      await shot(page,'together-'+width)
      await page.evaluate(()=>scrollTo(0,document.body.scrollHeight))
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('video')).every(v=>v.paused))
      await page.evaluate(()=>scrollTo(0,0))
      await page.waitForTimeout(500)
      assert.deepEqual(await scan(),top)
      if(width<800) {
        await page.locator('.nav-toggle').click()
        assert(await page.locator('.mainnav').isVisible())
        assert(!(await scan()).overflow)
        await shot(page,'mobile-menu-'+width)
        await page.locator('.nav-toggle').click()
      }
      await page.getByRole('link',{name:'마이페이지',exact:true}).click()
      await page.waitForURL('**/#/auth?next=/mypage')
      await page.getByRole('heading',{name:'로그인'}).waitFor()
      await page.locator('.wordmark').click()
      await page.locator('.landing-hero').waitFor()
      assert.equal(await page.locator('.opening-mark').count(),0)
      report.widths.push({width,top,down})
      await page.close()
    }
    const reduced = await browser.newPage({reducedMotion:'reduce'})
    await reduced.goto(origin+'/#/')
    await reduced.locator('.landing-hero').waitFor()
    assert.equal(await reduced.locator('.opening-mark').count(),0)
    assert(await reduced.locator('video').evaluateAll(v=>v.every(e=>e.paused)))
    // The current intro follows the OS motion preference and has no play overlay.
    await reduced.emulateMedia({reducedMotion:'no-preference'})
    await reduced.waitForFunction(()=>document.querySelector('.landing-film').currentTime>0)
    report.reducedMotion=true
    await reduced.close()
    const fallback = await browser.newPage()
    const block = '**/media/intro-flight.mp4*'
    await fallback.route(block,r=>r.abort())
    await fallback.goto(origin+'/#/')
    await fallback.waitForFunction(()=>document.querySelector('.landing-film')?.error && document.querySelector('.landing-poster')?.naturalWidth)
    await fallback.unroute(block)
    await fallback.reload()
    await fallback.waitForFunction(()=>document.querySelector('.landing-film').currentTime>0)
    report.posterRetry=true
    await fallback.close()
    assert.deepEqual(report.errors,[])
    assert.deepEqual(report.mutations,[])
    console.log(JSON.stringify(report,null,2))
    if(out) fs.writeFileSync(out+'/navigation.json',JSON.stringify(report,null,2))
  } finally { await browser.close() }
}
main().catch(e=>{console.error(e);process.exitCode=1})
