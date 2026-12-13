// Read-only preview in a fresh Chrome profile. Never use the owner's login or create a membership.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs')
const base='http://127.0.0.1:18388',out='work/service/personal'
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:90000})
 const errors=[],models=new Set()
 try{
 const page=await browser.newPage({viewport:{width:1366,height:840},locale:'ko-KR'})
 page.setDefaultTimeout(50000)
 page.on('pageerror',e=>errors.push(e.name))
 page.on('response',r=>{
   const path=new URL(r.url()).pathname
   if(/\.glb$/.test(path)&&r.ok())models.add(path)
   if(/\.(glb|jpg|webp|avif|png)$/.test(path)&&r.status()>=400)errors.push(path)
 })
 const snap=async name=>{await page.waitForTimeout(820);await page.screenshot({path:out+'/'+name+'.jpg',quality:91})}
 const go=async (route,selector)=>{
   await page.evaluate(key=>location.hash='/'+key,route)
   await page.locator(selector).first().waitFor()
 }
 await page.goto(base+'/#/explore',{waitUntil:'domcontentloaded'})
 const cards=page.locator('.space-card a.cardimage')
 await cards.first().waitFor()
 assert((await cards.count())>=4)
 await page.locator('.hero-img').first().evaluate(im=>im.decode())
 await snap('spaces')
 await page.locator('.cardimage[href*="gwangalli"]').click()
 await page.getByRole('link',{name:'3D 미리보기'}).click()
 await page.locator('canvas').first().waitFor()
 await page.locator('.room-loading').waitFor({state:'detached'})
 await page.keyboard.down('w');await page.waitForTimeout(660);await page.keyboard.up('w')
 await snap('ocean')
 await page.getByRole('button',{name:'좌석 목록'}).click()
 await page.getByLabel('seat_001 좌석',{exact:true}).click()
 await page.getByRole('button',{name:'시점 나가기'}).waitFor()
 await page.waitForTimeout(800);await snap('ocean-seat')
 assert([...models].some(path=>path.includes('surround')))
 for(const [key,selector] of Object.entries({flight:'.destination-board button',community:'.salon-search',journal:'.edition-journal','avatar-studio':'.orbit[aria-busy=false]',mate:'.edition a[download]'})){
   await go(key,selector)
   await page.locator('.edition img.edition-photo').evaluate(im=>im.decode())
   await snap(key)
 }
 const small=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'})
 await small.goto(base+'/#/mate')
 const copy=small.locator('button.mate-primary')
 await copy.waitFor()
 await small.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.address=value}}}))
 await small.waitForTimeout(1600)
 await small.screenshot({path:out+'/mate-mobile.jpg',quality:90})
 await copy.click()
 assert.equal(await small.evaluate(()=>window.address),'https://junyong290.github.io/0km-mate-download/')
 assert(await small.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.deepEqual(errors,[])
 console.log('PASS',browser.version(),'cards >=4, seated preview, five editions, mobile download link, GLBs',models.size)
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,330));process.exitCode=1})
