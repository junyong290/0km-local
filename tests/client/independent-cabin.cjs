const { chromium } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const output = path.resolve(__dirname,'../../server/.runtime/check/evidence/browser')
async function run() {
  fs.mkdirSync(output,{recursive:true})
  const browser = await chromium.launch({
    channel:process.env.ZERO_BROWSER_CHANNEL || 'chrome',
    executablePath:process.env.ZERO_BROWSER_PATH || undefined,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  })
  try {
    const p=await browser.newPage({viewport:{width:1366,height:850}})
    p.setDefaultTimeout(90000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    const button=name=>p.getByRole('button',{name,exact:true})
    const shot=async name=>{
      const mode={aircraft:'exterior',cutaway:'cutaway',seat:'seated'}[name]
      await p.locator('[data-camera="'+mode+'"] canvas').first().waitFor()
      await p.locator('.boarding-status').waitFor({state:'hidden'})
      assert.equal(await p.locator('.boarding-error').count(),0)
      await p.waitForFunction(()=>document.querySelector('canvas')?.width>0)
      await p.evaluate(()=>new Promise(resolve=>{
        let frames=0
        function frame(){ if(++frames>=12) resolve(); else requestAnimationFrame(frame) }
        requestAnimationFrame(frame)
      }))
      await p.screenshot({path:path.join(output,name+'.png')})
    }
    await p.route('**/api/v1/routes',route=>route.fulfill({
      status:503,json:{code:'UNAVAILABLE',message:'노선 연결을 확인해 주세요.'}
    }),{times:1})
    await p.goto('http://127.0.0.1:18388/#/flight')
    await button('노선 다시 불러오기').click()
    await p.locator('.destination-board button').first().waitFor()
    await button('항공기 미리보기').click()
    await button('객실 단면 보기').waitFor()
    await shot('aircraft')
    await button('객실 단면 보기').click()
    await button('좌석표').waitFor()
    await shot('cutaway')
    await button('좌석표').click()
    await button('03A').click()
    await button('시선 정면으로').waitFor()
    await shot('seat')
    assert.deepEqual(errors,[])
    console.log('PASS independent aircraft, cutaway, 03A first-person preview')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
