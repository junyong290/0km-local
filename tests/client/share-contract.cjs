// Exercise the real lobby and the outgoing SDK payload without opening Kakao or sending a message.
// Only the in-browser environment, public base URL and recipient picker are simulated.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),{randomUUID}=require('crypto')
const origin='http://127.0.0.1:18390',base=origin+'/api/v1',out=path.resolve(process.argv[2])
const status={externalDelivery:false}
async function main(){
 fs.mkdirSync(out,{recursive:true})
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 const ctx=await b.newContext({viewport:{width:1360,height:850}})
 const p=await ctx.newPage()
 let room
 async function api(url,body){
   const headers={}
   if(body){headers['X-CSRF-TOKEN']=(await (await ctx.request.get(base+'/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
   const r=await ctx.request.fetch(base+url,{method:body?'POST':'GET',headers,data:body})
   assert(r.ok(),'API '+r.status());return r.json()
 }
 try{
   await api('/auth/signup',{nickname:'하늘'+randomUUID().slice(0,6),email:randomUUID()+'@test.invalid',password:randomUUID()})
   const route=(await api('/routes')).find(r=>r.arrivalAirport==='CJU')
   const name='저녁 제주 공부 비행'
   const f=await api('/study-flights',{name,zone:'UTC',local:require('./study-slot.cjs')(Date.now()+180000),capacity:4,routeId:route.id,routeVersion:route.routeVersion})
   room='/study-flights/'+f.id
   const r=await api(room)
   assert(!r.shareUrl,'Only use local unconfigured -Check')
   const link='https://studio.example.org/api/v1/study-invites/'+r.inviteToken
   await p.goto(origin+'/#'+room)
   const button=name=>p.getByRole('button',{name,exact:true})
   await button('카카오톡으로 초대').waitFor()
   assert(await button('카카오톡으로 초대').isDisabled())
   await p.locator('.sf-share').screenshot({path:path.join(out,'guide.png')})
   fs.writeFileSync(path.join(out,'guide.html'),await require('./study-layers.cjs')(p,'.sf-share'))
   // The public-URL warning is inline. Keep the flight reminder open to check its layout.
   assert(await p.getByText(/공개 주소/).first().isVisible())
   assert.equal(await button('QR').count(),0)
   await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(550)
   const alarm=p.locator('.study-alerts')
   await alarm.waitFor({timeout:40000})
   const head=await p.locator('.topbar').boundingBox(),alert=await alarm.boundingBox(),main=await p.locator('main').boundingBox()
   assert(alert.y>=head.y+head.height && main.y>=alert.y+alert.height-1)
   await p.screenshot({path:path.join(out,'alarm.png')})
   status.localGuardAndReminder=true
   await p.route('**/*',async route=>{
     const url=new URL(route.request().url())
     if(url.origin!==origin)return route.abort()
     if(url.pathname.endsWith('/studyKakao.ts')){
       const response=await route.fetch()
       const code=(await response.text()).replace(/const key = [^;]+;/,'const key = "00000000000000000000000000000000";')
       return route.fulfill({response,body:code})
     }
     if(url.pathname.startsWith('/api/v1'+room)){
       const response=await route.fetch()
       return route.fulfill({response,json:{...await response.json(),shareUrl:link}})
     }
     return route.continue()
   })
   await p.addInitScript(()=>{window.Kakao={init:()=>{},isInitialized:()=>true,Share:{sendDefault:payload=>{
     if(window.failShare)throw Error('picker blocked')
     window.payload=payload
   }}}})
   await p.reload()
   await button('카카오톡으로 초대').waitFor()
   await p.locator('.sf-share').screenshot({path:path.join(out,'ready.png')})
   fs.writeFileSync(path.join(out,'ready.html'),await require('./study-layers.cjs')(p,'.sf-share'))
   await button('카카오톡으로 초대').click()
   const payload=await p.evaluate(()=>window.payload)
   assert.equal(payload.objectType,'feed')
   assert.equal(payload.buttons[0].title,'비행방 보기')
   assert.equal(payload.buttons[0].link.webUrl,link)
   assert.equal(payload.buttons[0].link.mobileWebUrl,link)
   assert(payload.content.title.includes(name))
   assert(payload.content.description.includes('CJU'))
   assert(payload.content.description.includes(r.count+'/'+r.capacity+'명'))
   assert.equal(payload.content.imageUrl,new URL(r.inviteImage+'?p='+r.count,link).href)
   assert(!(await p.locator('body').innerText()).includes('전송 완료'))
   await button('QR').click()
   assert(await p.locator('.sf-qr img').evaluate(async i=>{await i.decode();return i.naturalWidth>0}))
   assert.equal(await p.locator('.sf-qr input').inputValue(),link)
   await p.evaluate(()=>window.failShare=true)
   await button('카카오톡으로 초대').click()
   await p.getByText(/카카오 공유를 열지 못했어요/).waitFor()
   await button('QR').click()
   await p.locator('.sf-share').screenshot({path:path.join(out,'error.png')})
   fs.writeFileSync(path.join(out,'error.html'),await require('./study-layers.cjs')(p,'.sf-share'))
   status.simulatedPickerPayloadAndFallback=true
   await p.route('**/src/studyKakao.ts*',async route=>{
     const response=await route.fetch()
     return route.fulfill({response,body:(await response.text()).replace(/const key = [^;]+;/,'const key = "";')})
   })
   await p.reload()
   await button('초대 링크 복사').waitFor()
   await button('QR').click()
   assert.equal(await p.locator('.sf-qr input').inputValue(),link)
   assert(await button('카카오톡으로 초대').isDisabled())
   status.linkWithoutSDK=true
   // A fresh, signed-out page checks local SDK initialization with a dummy value.
   // Only the official library itself can leave this context. Never open the picker.
   const clean=await b.newPage()
   await clean.route('**/*',async route=>{
     const u=new URL(route.request().url())
     if(u.origin==='https://t1.kakaocdn.net' && u.pathname.endsWith('/kakao.min.js'))return route.continue()
     if(u.origin!==origin)return route.abort()
     if(u.pathname.endsWith('/studyKakao.ts')){
       const response=await route.fetch()
       return route.fulfill({response,body:(await response.text()).replace(/const key = [^;]+;/,'const key = "00000000000000000000000000000000";')})
     }
     return route.continue()
   })
   clean.on('response',res=>{
     if(res.status()>=400)console.log('Signed-out SDK check',res.status(),new URL(res.url()).pathname)
   })
   await clean.goto(origin+'/#/auth')
   status.officialSdkLoaded=await clean.evaluate(async()=>{
     const mod=await import('/src/studyKakao.ts')
     const sdk=await mod.loadKakao()
     return sdk.isInitialized() && typeof sdk.Share?.sendDefault==='function'
   })
   assert(status.officialSdkLoaded)
   console.log(status)
 }finally{
   if(room)await api(room+'/cancel',{revision:1}).catch(()=>{})
   fs.writeFileSync(path.join(out,'share-check.json'),JSON.stringify(status,null,2))
   await b.close()
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
