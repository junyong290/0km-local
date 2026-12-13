// Studio-only checks with a fresh Google Chrome profile. No sign-in, real
// uploads, AI calls, sent messages or installation. Run from the repo root.
const {chromium} = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs'), crypto = require('node:crypto')
const folder = 'work/airmail/after/', home = 'http://127.0.0.1:18388/#/'
fs.mkdirSync(folder, {recursive:true})
async function run(){
  const browser = await chromium.launch({channel:'chrome', timeout:90000})
  try {
    const errors=[], mode=process.argv[2] || 'mate'
    const phone=mode==='phone'
    const page=await browser.newPage({locale:'ko-KR',colorScheme:'dark',viewport:phone ?
      {width:390,height:844} : {width:1440,height:900},hasTouch:phone,isMobile:phone,deviceScaleFactor:phone?2:1})
    const wait=n=>page.waitForTimeout(n)
    const photo=(name,fullPage=false)=>page.screenshot({path:folder+name+'.jpg',quality:93,fullPage})
    page.setDefaultTimeout(30000)
    page.on('pageerror',e=>errors.push(e.name))
    page.on('response',r=>{const path = new URL(r.url()).pathname
      if (path==='/api/v1/me' && r.status()===401) {console.log('anonymous session confirmed');return}
      if(r.status()>=400)errors.push([path,r.status()])})
    page.on('console',m=>{if(m.type()==='error' && !(m.location().url.endsWith('/api/v1/me') && m.text().includes('401')))errors.push(m.text().slice(0,90))})
    console.log('Chrome',browser.version(),mode)
    if(mode==='home'){
      await page.goto(home,{waitUntil:'domcontentloaded'})
      await page.locator('.overture').waitFor()
      await page.locator('.overture').waitFor({state:'detached'})
      await page.waitForFunction(()=>document.querySelector('.landing-hero video')?.currentTime>0)
      const chapter = page.locator('.flight-frame')
      const scale = ()=>chapter.evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth)
      const start = await scale()
      await photo('intro')
      await chapter.evaluate(el=>el.parentElement.scrollIntoView({block:'center',behavior:'instant'}))
      await wait(1200)
      const end=await scale()
      console.log('intro played, scroll scale',start,end)
      assert(end>start+.05)
      await photo('story')
      await page.goto(home+'flight')
      const hero=page.locator('.edition-flight')
      await hero.locator('img').evaluate(i=>i.decode())
      await page.locator('.destination-board button').first().waitFor()
      await wait(700)
      const clip=await hero.boundingBox()
      assert.equal(await page.locator('.warming-aircraft').count(),0)
      await page.locator('.destination-sample').hover()
      await page.locator('.warming-aircraft').waitFor({state:'attached'})
      assert.deepEqual(await hero.boundingBox(),clip)
      await page.locator('.destination-sample').click()
      await page.locator('.journey-prep[data-scene-status="ready"] canvas').first().waitFor({timeout:65000})
      await photo('aircraft')
      console.log('preview stays in same rectangle, canvas ready')
    }else{
      const images=[]
      page.on('request',r=>{if(r.resourceType()==='image') images.push(new URL(r.url()).pathname)})
      await page.goto(home+'mate',{waitUntil:'domcontentloaded'})
      const frame=page.frameLocator('iframe')
      const inDemo=s=>frame.locator(s), act=id=>inDemo('[data-action="'+id+'"]:visible').click()
      const shot=page.locator('iframe')
      const phase=id=>inDemo('#hodu-faithful[data-phase="'+id+'"]').waitFor()
      const dog=inDemo('.hf-original')
      await dog.evaluate(i=>i.decode())
      await page.locator('.edition-mate img').evaluate(i=>i.decode())
      await page.locator('.mail-proof img').evaluateAll(els=>Promise.all(els.map(i=>i.decode())))
      await wait(540)
      await photo(mode+'-dark',true)
      const dim=await inDemo('#hodu-faithful').evaluate(el=>[el.offsetHeight,document.documentElement.scrollWidth,document.documentElement.clientWidth,getComputedStyle(el.querySelector('.ht-bg')).backgroundImage])
      console.log('demo',dim.slice(0,3),images.filter(s=>/hodu|desk|mail-|sky|form-/.test(s)))
      assert(dim[3].includes('cloud-desk-') && dim[1]<=dim[2])
      assert(!images.includes('/mate/sky.webp'))
      assert.equal(images.filter(s=>s.includes('cloud-desk-')).length,1)
      assert.equal(images.filter(s=>s.includes('hodu-approved.webp')).length,1)
      assert.equal(images.filter(s=>s.includes('/mail-')).length,1)
      if(!phone){
        const manifest=require('../../client/public/mate/release.json')
        const download=page.waitForEvent('download')
        await page.locator('a.mate-primary[download]').click()
        const file=await download
        const hash=crypto.createHash('sha256')
        let bytes=0
        for await(const buf of await file.createReadStream()){hash.update(buf);bytes+=buf.length}
        assert.equal(bytes,manifest.bytes)
        assert.equal(hash.digest('hex'),manifest.sha256)
        console.log('MSI download verified',manifest.version,bytes)
      }
      const timings=await page.evaluate(()=>new Promise(done=>{
        const times=[],start=performance.now(),bottom=document.documentElement.scrollHeight-innerHeight
        function f(now){
          const progress=Math.min(1,(now-start)/1900)
          times.push(now);scrollTo({top:bottom*progress,behavior:'instant'})
          if(progress<1)return requestAnimationFrame(f)
          const intervals=times.slice(1).map((v,i)=>v-times[i]).sort((a,b)=>a-b)
          done({frames:intervals.length,p95:intervals[Math.floor(intervals.length*.95)],max:intervals.at(-1),over50:intervals.filter(x=>x>50).length})
        }
        requestAnimationFrame(f)
      }))
      console.log('scroll',JSON.stringify(timings))
      await photo(mode+'-proof')
      await shot.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
      await wait(420)
      const source=inDemo('.ht-filebutton')
      if(phone){
        await source.tap()
      }else{
        const center=async el=>{const r=await el.boundingBox();return [r.x+r.width*.5,r.y+r.height*.5]}
        const to=await center(dog)
        await page.mouse.move(...await center(source))
        await page.mouse.down()
        await page.mouse.move(...to,{steps:19})
        await page.mouse.up()
      }
      await inDemo('.hf-mouth-mask').waitFor()
      await wait(290)
      await photo(mode+'-accept')
      await inDemo('.hf-bag-mask').waitFor()
      await phase('choice')
      console.log('mouth, bag, choice')
      await act('hold');await phase('held');await act('back')
      await act('fill');await phase('fill');await inDemo('.ht-check-sign').check()
      await act('copy');await inDemo('.hf-plane').waitFor()
      await wait(520);await photo(mode+'-plane')
      await phase('done')
      assert.match(await inDemo('.ht-done-name').innerText(),/서명본/)
      await act('reset')
      await inDemo('[data-sample=bundle]').click();await source.click()
      await inDemo('.hf-zip').waitFor();await phase('packed')
      assert.match(await inDemo('.ht-packed-name').innerText(),/zip/)
      await act('pack-send');await act('cancel');await phase('packed')
      await inDemo('[data-sample=large]').click();await source.click()
      await phase('packed');assert.match(await inDemo('.ht-packed-name').innerText(),/링크/)
      await act('clock');await phase('clock')
      assert.match(await inDemo('.clock-read').innerText(),/집중/)
      await act('clock-mode');assert.match(await inDemo('.clock-read').innerText(),/근무/)
      console.log('hold, fill, sign, plane, ZIP, cancel, large link, clock')
      await inDemo('[data-sample=doc]').click()
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await wait(480)
      await page.locator('.topbar .theme-switch').click()
      await inDemo('html[data-theme=light]').waitFor({state:'attached'})
      await wait(650);await photo(mode+'-light',true)
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
    }
    console.log('browser errors',JSON.stringify(errors).slice(0,240))
    assert.deepEqual(errors,[])
    console.log('OK')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e.message.slice(0,420));process.exitCode=1})
