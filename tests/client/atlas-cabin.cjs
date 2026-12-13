// Check actual route recovery and all three cabins without booking or touching a user's profile.
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const path='work/service/air'
fs.mkdirSync(path,{recursive:true})
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 const p=await b.newPage({viewport:{width:1366,height:840},locale:'ko-KR'})
 p.setDefaultTimeout(34000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.name))
 const button=name=>p.getByRole('button',{name,exact:true})
 const snap=async name=>{await p.waitForTimeout(1150);await p.screenshot({path:path+'/'+name+'.jpg',quality:90})}
 try{
 await p.route('**/api/v1/routes',r=>r.fulfill({status:503,json:{code:'UNAVAILABLE'}}),{times:1})
 await p.goto('http://127.0.0.1:18390/#/flight')
 await button('노선 다시 불러오기').click()
 await p.locator('.destination-board button').first().waitFor()
 await p.locator('.presets button').first().click()
 await p.locator('.destination-board button').first().waitFor()
 await button('항공기 미리보기').click()
 await p.locator('[data-camera="exterior"][data-scene-status="ready"]').waitFor()
 await snap('exterior')
 await button('객실 단면 보기').click()
 await p.locator('[data-camera="cutaway"]').waitFor()
 await snap('cutaway')
 const sections=p.locator('button[data-class]')
 assert.equal(await sections.count(),3)
 for(let i=0;i<3;i++){
   await sections.nth(i).click()
   await p.locator('[data-arrived="true"]').waitFor()
   await p.waitForTimeout(1300)
   await button('좌석표').click()
   const first=p.locator('.plane-seats button').first()
   const id=(await first.innerText()).trim()
   await first.click()
   await p.locator('[data-camera="seated"][data-scene-status="ready"]').waitFor()
   await snap('seat'+i)
   console.log('seated',i,id)
   if(i===2){
     await button('기내 둘러보기').click()
     await p.locator('[data-walk="aisle"]').waitFor()
     await p.keyboard.down('w');await p.waitForTimeout(800);await p.keyboard.up('w')
     await snap('walk')
     await p.getByRole('button',{name:/내 좌석으로/}).click()
     await p.locator('[data-walk="seated"]').waitFor()
   }
   await button('객실 전체 보기').click()
   await p.locator('[data-camera="cutaway"]').waitFor()
 }
 assert.deepEqual(errors,[])
 console.log('PASS route, exterior, cutaway, all classes, aisle and return')
 }catch(e){await snap('error');console.log(e.message.slice(0,280));process.exitCode=1}finally{await b.close()}
})().catch(e=>{console.error(e.name);process.exitCode=1})
