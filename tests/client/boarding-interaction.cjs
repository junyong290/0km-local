// No personal account or write requests. Uses Chrome with a disposable profile.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const out=path.resolve((process.env.ZERO_REVIEW||'../glass-boarding-review')+'/interaction')
fs.mkdirSync(out,{recursive:true})
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:120000})
 const results=[],errors=[]
 const pass=t=>{results.push(t);console.log(t);fs.writeFileSync(out+'/checks.json',JSON.stringify({results,errors},null,2))}
 let p
 try{
 for(const mobile of [false,true]){
  const ctx=await b.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:768},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1})
  p=await ctx.newPage();p.setDefaultTimeout(100000)
  p.on('pageerror',e=>errors.push(e.message))
  const shot=n=>p.screenshot({path:out+'/'+n+'.png'}),wait=t=>p.waitForTimeout(t)
  const button=name=>p.getByRole('button',{name,exact:true}).first(),zone=k=>p.locator('[data-class="'+k+'"]')
  const arrived=k=>p.locator('[data-zone="'+k+'"][data-arrived=true]').waitFor()
  const ready=k=>p.locator('[data-camera="'+k+'"][data-scene-status=ready]:visible').waitFor()
  await p.goto('http://127.0.0.1:18388/#/flight')
  await button('항공기 미리보기').waitFor()
  await p.evaluate(()=>{localStorage.setItem('0km-hud','solid');localStorage.setItem('check-other','ok')})
  await p.reload();console.log('reload',mobile);await button('항공기 미리보기').click();await ready('cutaway')
  assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('0km-hud'),localStorage.getItem('check-other'),document.documentElement.hasAttribute('data-hud')]),[null,'ok',false])
  pass('Reload preserves unrelated preferences. Automatic cutaway '+(mobile?'touch':'desktop'))
  const canvas=await p.locator('.boarding-viewport canvas').elementHandle()
  async function fills(){
    const box=await canvas.evaluate(el=>{
      const r=el.getBoundingClientRect()
      return [r.left,r.top,r.width,r.height,el.width,el.height,innerWidth,innerHeight]
    })
    assert.deepEqual(box,[0,0,box[6],box[7],box[6],box[7],box[6],box[7]])
    pass('Viewport and framebuffer '+box.join(' '))
  }
  assert(await p.evaluate(()=>!document.fullscreenElement))
  await fills()
  if(mobile){
    await shot('mobile-cutaway');await zone('Business').tap();await wait(370);await shot('mobile-intro')
    await arrived('Business');await shot('mobile-zone');await button('좌석표').tap();await button('02A').tap()
    await ready('seated');await shot('mobile-seat');pass('390 × 844 touch to Business 02A')
  }else{
    await zone('First').hover();await wait(400);assert.equal(await p.locator('.class-intro').count(),0)
    await zone('First').press('Enter');await p.locator('.class-intro').waitFor()
    await p.goBack();await wait(1550);await ready('cutaway');assert.equal(await p.locator('[data-zone]').count(),0)
    pass('Hover stays in overview. Back cancels keyboard introduction')
    for(const [i,k] of ['Economy','Business','First','Business','First'].entries()){
      await zone(k).click();await wait(i===0?1160:125)
    }
    await arrived('First');await zone('First').click();assert.equal(await p.locator('.class-intro').count(),0)
    pass('Five changes including in-flight interruption. Only First arrives. Repeat does not restart')
    for(const k of ['Business','Economy','First']){
      await zone(k).press('Enter');await p.locator('.class-intro').waitFor();await wait(310)
      assert.equal(await p.locator('.journey-prep').getAttribute('data-camera'),'cutaway')
      await shot(k+'-intro');await arrived(k)
    }
    assert(await canvas.evaluate(el=>el===document.querySelector('.boarding-viewport canvas')))
    pass('Three titles before travel. Same canvas')
    await button('좌석표').press('Enter');await button('01A').press('Enter');await ready('seated')
    await button('전체화면').click()
    await p.waitForFunction(()=>!!document.fullscreenElement)
    await p.evaluate(()=>document.exitFullscreen())
    await p.setViewportSize({width:1024,height:720});await wait(500);await fills()
    assert(p.url().includes('01A'));await ready('seated')
    await p.setViewportSize({width:1366,height:768});await wait(600);await fills()
    pass('Fullscreen API exit and resize keep seat')
    await shot('drag-before');await p.mouse.move(580,399);await p.mouse.down();await p.mouse.move(590,404,{steps:6});await p.mouse.up();await wait(350);await shot('drag-after')
    await p.mouse.click(700,402);await ready('seated');assert(p.url().includes('01A'))
    pass('Keyboard to 01A, first drag and click retain seat')
    await button('객실 전체 보기').click();await ready('cutaway');await zone('Economy').click();await wait(1210)
    await p.goBack();await ready('cutaway');await wait(1100);assert.equal(await p.locator('[data-zone]').count(),0)
    await zone('Business').click();await wait(1150);await p.locator('[aria-label="노선 목록"]').click()
    await wait(1600);await button('항공기 미리보기').click();await ready('cutaway')
    assert.equal(await p.locator('[data-zone]').count(),0)
    pass('Back mid-motion, leave and re-enter without stale moves')
  }
  await ctx.close()
 }
 assert.deepEqual(errors,[]);pass('No uncaught page exceptions')
 }catch(e){console.error(e,errors);if(p&&!p.isClosed())await p.screenshot({path:out+'/failure.png',timeout:5000}).catch(()=>{});throw e}finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
