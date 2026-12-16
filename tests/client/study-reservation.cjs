// Run with the disposable -Check server only. Use --calendar for the keyboard and mobile matrix.
const {chromium}=require('playwright-core')
const {randomUUID}=require('node:crypto'),fs=require('fs'),assert=require('assert/strict')
const base='http://127.0.0.1:18390',out=(process.env.ZERO_STUDY_EVIDENCE||require('os').tmpdir()+'/0km-study-booking')+'/'
fs.mkdirSync(out,{recursive:true})
const wait=t=>new Promise(r=>setTimeout(r,t))
async function account(b,nickname,mobile=false){
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1344,height:920},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,locale:'ko-KR',timezoneId:'Asia/Seoul',colorScheme:'light'})
 const req=p.context().request,api=base+'/api/v1/auth/'
 const token=(await (await req.get(api+'csrf')).json()).token
 const res=await req.post(api+'signup',{headers:{'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID()},data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:nickname+randomUUID().slice(0,4)}})
 assert.ok(res.ok(),'test registration '+res.status());return p
}
const shot=async(p,name)=>{await p.evaluate(()=>document.fonts.ready.then(()=>true));await wait(550);await p.screenshot({path:out+name+'.png'})}
const btn=(p,name)=>p.getByRole('button',{name,exact:true})
async function click(p,name){await btn(p,name).click();await wait(500)}
async function api(p,path,body){
 const request=p.context().request,root=base+'/api/v1'
 const headers={}
 if(body){headers['Idempotency-Key']=randomUUID();headers['X-CSRF-TOKEN']=(await(await request.get(root+'/auth/csrf')).json()).token}
 const r=await request.fetch(root+path,{method:body?'POST':'GET',data:body,headers})
 assert.ok(r.ok(),'test API status '+r.status());return r.status()===204?null:r.json()
}
function slot(ms){return require('./study-slot.cjs')(ms+9*3600000)}
async function custom(p,local){
 await click(p,'직접 선택')
 const days=p.locator('.dt-days')
 const date=days.locator('[aria-label="'+local.slice(0,10)+'"]')
 if(!await date.count())await click(p,'다음 달')
 await date.click()
 for(const [i,num] of [local.slice(11,13),local.slice(14)].entries()){
  await p.locator('.dt-grid').nth(i).getByText(num,{exact:true}).click()
 }
 await click(p,'선택 완료')
}
async function prepare(p,path,seat){
 const {revision}=await api(p,path)
 const {mine}=await api(p,path+'/seat',{revision,seat,layoutVersion:'6.0.0'})
 assert.equal(mine.seat,seat)
 const ready=await api(p,path+'/ready',{revision,ticket:mine.ticket})
 assert(ready.mine.readyMs&&!ready.mine.journeyId)
 await p.reload()
 await p.getByText(/준비 완료 · 예정 시각/).waitFor()
}
async function shareSandbox(p){
 // Simulate only the public host and Kakao picker, leaving invite validation to the server.
 await p.addInitScript(()=>{
   window.Kakao={init:()=>{},isInitialized:()=>true,Share:{sendDefault:payload=>{window.payload=payload}}}
   const now=Date.now;Date.now=()=>now()+23*60*1000
   const clipboard={}
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{clipboard.value=value},readText:async()=>clipboard.value}})
 })
 await p.route('**/*',async route=>{
   const u=new URL(route.request().url())
   if(u.origin!==base)return route.abort()
   if(u.pathname.endsWith('/studyKakao.ts')){
     const response=await route.fetch()
     return route.fulfill({response,body:(await response.text()).replace(/const key = [^;]+;/,'const key = "00000000000000000000000000000000";')})
   }
   if(u.pathname.startsWith('/api/v1/study-flights/')&&!u.pathname.endsWith('/clock')){
     const response=await route.fetch()
     if(response.ok()){
       const data=await response.json()
       if(data.inviteToken){
         assert(!data.shareUrl,'use unconfigured test server')
         data.shareUrl='https://studio.example.org/api/v1/study-invites/'+data.inviteToken
         return route.fulfill({response,json:data})
       }
     }
     return route.fulfill({response})
   }
   return route.continue()
 })
}
async function record(p,name){
 if(!process.env.ZERO_CAPTURE)return async()=>{}
 const session=await p.context().newCDPSession(p)
 const frames=[]
 const dir=out+name+'/'
 fs.mkdirSync(dir,{recursive:true})
 session.on('Page.screencastFrame',f=>{
   session.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
   const t=f.metadata.timestamp
   if(t-(frames.at(-1)?.t??0)<.11)return
   const file=frames.length+'.jpg'
   fs.writeFileSync(dir+file,Buffer.from(f.data,'base64'))
   frames.push({t,file})
 })
 await session.send('Page.startScreencast',{format:'jpeg',quality:86,maxWidth:1344,maxHeight:920})
 return async()=>{await wait(750);await session.send('Page.stopScreencast');await session.detach()
   fs.writeFileSync(dir+'frames.json',JSON.stringify(frames))}
}
async function dismiss(p){
 const close=p.locator('.study-alerts button').first()
 if(await close.isVisible())await close.click()
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 let host,guest,room
 try{
   const p=host=await account(b,'하늘')
   await shareSandbox(p)
   p.on('pageerror',e=>console.log('Chrome error',e.message.slice(0,90)))
   await p.goto(base+'/#/flight')
   await p.locator('.destination-board button').first().waitFor()
   await shot(p,'after-flight')
   const end=await record(p,'booking')
   await click(p,'혼자 비행하기')
   await p.locator('.flight-intent').waitFor()
   await p.evaluate(()=>window.scrollTo(0,0));await wait(850)
   await click(p,'친구와 비행하기')
   await p.locator('.dt-current').waitFor()
   await wait(700)
   console.log('Chrome',b.version(),'flight modes opened')
   const displayed=await p.locator('.dt-current strong').textContent()
   const clock=await api(p,'/study-flights/clock')
   assert([clock.serverMs-1500,clock.serverMs+1000].some(ms=>slot(ms).slice(11)===displayed))
   const dest=(await api(p,'/routes')).find(x=>x.arrivalAirport==='CJU')
   await p.locator('.sf-group select').nth(0).selectOption(dest.id)
   await p.locator('.sf-group select').nth(1).selectOption('30')
   await p.locator('.sf-steps').evaluate(e=>e.scrollIntoView({block:'start'}))
   await shot(p,'after-book')
   const tomorrow=new Date(clock.serverMs+33*3600000).toISOString().slice(0,10)
   await custom(p,tomorrow+'T00:00')
   assert.equal(await p.locator('.dt-current strong').textContent(),'00:00')
   await click(p,'한 명 줄이기')
   await p.locator('.sf-page form input[maxlength="60"]').pressSequentially('제주로 떠나는 공부 여행',{delay:70})
   await click(p,'비행방 만들기')
   await p.locator('.sf-pass').waitFor()
   room=p.url().split('#')[1]
   const initial=await api(p,room)
   assert.equal(initial.capacity,3)
   assert.equal(initial.route.studyTargetMinutes,30)
   assert.equal(initial.departure,Date.parse(tomorrow+'T00:00:00+09:00'))
   console.log('room created; midnight and focus target verified')
   await p.locator('.sf-back').click()
   await p.locator('.sf-eta').first().waitFor()
   await p.locator('.sf-eta').first().evaluate(e=>e.scrollIntoView({block:'center'}))
   await shot(p,'upcoming')
   await p.getByRole('link',{name:'예약 변경',exact:true}).click()
   await p.locator('.sf-pass form').waitFor()
   await p.locator('.dt-fast button').first().click()
   await wait(500)
   const current=await api(p,'/study-flights/clock')
   const next=slot(current.serverMs+105000)
   await custom(p,next)
   await click(p,'일정 변경 확정')
   await p.locator('.sf-note').waitFor()
   const fresh=await api(p,room)
   assert.equal(fresh.revision,initial.revision+1)
   assert.equal(fresh.departure,Date.parse(next+':00+09:00'))
   console.log('rescheduled; seconds until departure',Math.ceil((fresh.departure-fresh.serverMs)/1000))
   await dismiss(p)
   await p.locator('.sf-share').evaluate(e=>e.scrollIntoView({block:'center'}))
   await click(p,'카카오톡으로 초대')
   await click(p,'초대 링크 복사')
   const data=await p.evaluate(async()=>({link:await navigator.clipboard.readText(),feed:window.payload?.buttons[0].link}))
   assert(data.link&&data.feed.webUrl===data.link&&data.feed.mobileWebUrl===data.link)
   const pathname=new URL(data.link).pathname
   assert(pathname.endsWith(fresh.inviteToken))
   await shot(p,'invite')
   await end()
   const g=guest=await account(b,'구름',true)
   await g.goto(base+pathname)
   await btn(g,'함께 비행하기').waitFor()
   const endInvite=await record(g,'join')
   await shot(g,'join-mobile')
   await click(g,'함께 비행하기')
   await g.locator('[data-stage="cutaway"], [data-camera="cutaway"]').first().waitFor({timeout:60000})
   await g.goto(base+'/#'+room)
   await g.getByRole('heading',{name:'탑승 대기실'}).waitFor()
   await p.getByText('2 / 3명',{exact:true}).first().waitFor({timeout:12000})
   await shot(g,'joined-mobile')
   await endInvite()
   console.log('invite accepted in mobile account; link and Kakao SDK payload matched')
   await dismiss(g);await dismiss(p)
   await prepare(p,room,'04A')
   await prepare(g,room,'04F')
   await shot(p,'waiting')
   await shot(g,'waiting-mobile')
   const eta=fresh.departure-(await api(g,room)).serverMs
   console.log('both accounts ready; seconds remaining',Math.round(eta/1000))
   for(const who of [p,g])assert.equal((await api(who,'/me/active-state')).journey,null)
   await wait(Math.max(0,eta-3500))
   const serial=process.env.ZERO_STUDY_SERIAL==='1'
   if(serial)await g.goto('about:blank')
   const endFlight=await record(p,'departure')
   async function checkFlight(who){
     await who.locator('.sf-companions').waitFor({timeout:100000})
     const state=await api(who,'/me/active-state')
     assert.equal(state.journey.startedMs,fresh.departure)
     assert(state.focus)
     console.log(who===p?'host':'guest','started delta',state.journey.startedMs-fresh.departure)
   }
   if(serial){
     await checkFlight(p)
     await endFlight()
     await shot(p,'departed')
     await p.goto('about:blank')
     await g.goto(base+'/#'+room)
     await checkFlight(g)
     await shot(g,'departed-mobile')
   }else{
     await Promise.all([checkFlight(p),checkFlight(g)])
     await endFlight()
     await Promise.all([shot(p,'departed'),shot(g,'departed-mobile')])
   }
   console.log('PASS',new Date(fresh.departure).toISOString())
 }catch(e){
   if(host)await host.screenshot({path:out+'host-error.png',timeout:5000}).catch(()=>{})
   if(guest)await guest.screenshot({path:out+'guest-error.png',timeout:5000}).catch(()=>{})
   throw e
 }finally{
   const pages=[guest,host].filter(Boolean)
   await Promise.allSettled(pages.map(p=>p.goto('about:blank')))
   for(const p of pages){
     try{
       const state=await api(p,'/me/active-state')
       if(state.journey)await api(p,'/journeys/'+state.journey.id+'/exit',{})
       else if(state.focus)await api(p,'/focus-sessions/'+state.focus.id+'/end',{expectedVersion:state.focus.version})
       if(!state.journey&&p===host&&room){
         const current=await api(p,room)
         if(current.phase==='SCHEDULED')await api(p,room+'/cancel',{revision:current.revision})
       }
     }catch(e){
       console.warn('isolated flight cleanup incomplete',e.message.slice(0,60))
       process.exitCode=1
     }finally{
       await api(p,'/auth/logout',{}).catch(()=>{process.exitCode=1})
     }
   }
   await b.close()
 }
}
async function calendarChecks(){
 const b=await chromium.launch({channel:'chrome'})
 try{
  for(const mobile of [false,true]){
   const p=await account(b,'예약',mobile)
   const check=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow')
   await p.goto(base+'/#/flight')
   await p.locator('.flight-preview').waitFor();await check()
   if(mobile)await shot(p,'flight-mobile')
   await p.locator('#flight-modes button').last().click()
   await p.waitForSelector('.dt-current')
   const format=await p.evaluate(async()=>{
     const {nextSlot,instant}=await import('/src/departure.ts')
     const z='Asia/Seoul'
     return [nextSlot(Date.parse('2026-12-15T08:02:48+09:00'),z),nextSlot(Date.parse('2026-12-15T08:05:00+09:00'),z),
       ...[0,5,10,30,60].map(m=>nextSlot(Date.parse('2026-12-31T23:58:32+09:00'),z,m)),
       ...['2027-03-14T02:10','2027-11-07T01:30'].map(v=>Number.isNaN(instant(v,'America/New_York')))]
   })
   assert.deepEqual(format,['2026-12-15T08:05','2026-12-15T08:10',...['00:00','00:05','00:10','00:30','01:00'].map(t=>'2027-01-01T'+t),true,true])
   console.log('verified midnight, year rollover, exact boundary and DST')
   await wait(900)
   await check()
   const fast=p.locator('.dt-fast button')
   for(const [i,m] of [5,10,30,60].entries()){
     const before=(await api(p,'/study-flights/clock')).serverMs
     if(mobile)await fast.nth(i).tap()
     else await fast.nth(i).click()
     const text=await p.locator('.dt-current strong').textContent()
     const after=(await api(p,'/study-flights/clock')).serverMs
     assert([before-1000,after+1000].some(ts=>slot(ts+m*60000).endsWith(text)))
   }
   await p.locator('.dt-current').evaluate(e=>e.scrollIntoView({block:'center'}));await wait(500)
   await shot(p,mobile?'quick-mobile':'quick')
   for(const dark of [false,true]){
     if(dark){await p.locator('.theme-switch:visible').first().click();await wait(1550)}
     await click(p,'직접 선택')
     assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme==='dark'),dark)
     const panel=p.locator('.dt-panel')
     const rect=await panel.boundingBox()
     assert(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=p.viewportSize().width+1&&rect.y+rect.height<=p.viewportSize().height+1)
     assert(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
     assert.deepEqual(await p.locator('.dt-grid').last().locator('button').allTextContents(),Array.from({length:12},(_,i)=>String(i*5).padStart(2,'0')))
     const current=p.locator('.dt-days [aria-current=date]')
     if(await current.count()&&await current.isEnabled()){
       await current.click()
       const server=(await api(p,'/study-flights/clock')).serverMs
       const pastHour=Number(slot(server-300000).slice(11,13))
       if(pastHour>0)assert(await p.locator('.dt-grid').first().locator('button').first().isDisabled())
     }
     await shot(p,'calendar-'+(mobile?'mobile-':'')+(dark?'dark':'light'))
     if(!mobile){
       const chosen=await p.locator('.dt-days [aria-pressed=true]').getAttribute('aria-label')
       await p.locator('.dt-days [aria-pressed=true]').focus()
       await p.keyboard.press('ArrowRight')
       assert.notEqual(await p.locator('.dt-days [aria-pressed=true]').getAttribute('aria-label'),chosen)
       await p.keyboard.press('Tab')
       assert(await p.locator('.dt-grid button:focus').count())
       await p.keyboard.press('Escape')
     }else{
       const m=await p.locator('.dt-month strong').textContent()
       await btn(p,'다음 달').tap()
       assert.notEqual(await p.locator('.dt-month strong').textContent(),m)
       await btn(p,'선택 완료').tap()
     }
     await panel.waitFor({state:'hidden'})
     await check()
   }
   await p.locator('#flight-modes button').first().click()
   await p.locator('.flight-preview').waitFor()
   await shot(p,mobile?'dark-flight-mobile':'dark-flight')
   await api(p,'/auth/logout',{})
   await p.context().close()
   console.log(mobile?'mobile touch PASS':'desktop keyboard PASS')
  }
 }finally{await b.close()}
}
;(process.argv.includes('--calendar')?calendarChecks():main()).catch(e=>{console.error(String(e.stack).replace(/[a-f0-9]{32,}/gi,'[redacted]').slice(0,670));process.exitCode=1})
