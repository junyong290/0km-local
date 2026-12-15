// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/diary/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'pc'
const issues=[]

const wait=t=>new Promise(r=>setTimeout(r,t))
async function api(p,url,data,method=data?'POST':'GET'){
 const req=p.context().request,headers={}
 if(data){headers['X-CSRF-TOKEN']=(await (await req.get(base+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(base+'/api/v1'+url,{method,headers,data})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status())
 return (await r.text())?r.json():null
}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
async function account(b,kind,nick,light=false){
 const context=await b.newContext({viewport:light?{width:390,height:844}:{width:1280,height:850},isMobile:light,hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 const p=await context.newPage()
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.setDefaultTimeout(phase==='pc'?70000:40000)
 p.login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 await api(p,'/auth/signup',{...p.login,nickname:nick+randomUUID().slice(0,4)})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}
const click=(p,sel)=>p.locator(sel).first().click()
const read=(p,id='')=>api(p,'/me/passport'+(id?'?id='+id:''))
const ready=async p=>{
 await button(p,'이미지로 저장').waitFor()
 await wait(400)
}

const names=['SQL JOIN 문제 풀기','영어 단어 복습','알고리즘 노트 정리']
async function shot(p,key,selector){
 await wait(420)
 const target=selector?p.locator(selector):p
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow '+key)
 if(selector){
   const box=await target.boundingBox()
   const pos=await p.evaluate(()=>scrollY)
   // Clip the document at the diary, with sticky navigation outside the capture.
   await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
   await wait(200)
   await p.screenshot({path:dir+phase+'-'+key+'.png',fullPage:true,clip:{...box,y:box.y+pos}})
 }else await p.screenshot({path:dir+phase+'-'+key+'.png'})
}
async function diary(p){
 const grid=p.locator('.dy-grid')
 const field=p.getByLabel('일기 본문')
 const check=(i)=>p.getByRole('checkbox',{name:names[i],exact:true})
 const toggle=async(i,done)=>{
   await check(i).click()
   await p.locator('[role=checkbox][aria-checked='+done+'][aria-label="'+names[i]+'"]').waitFor()
 }
 const start=async (i,to)=>{
   await p.locator('.dy-row .dy-title').filter({hasText:names[i]}).click()
   await button(p,'이 할 일로 공부 시작').click()
   await grid.getByRole('button',{name:to,exact:true}).click()
 }
 const open=async()=>{await button(p,'이번 공부의 할 일').click();await p.locator('dialog.dy-dialog').waitFor()}
 const close=()=>button(p,'할 일 닫기').click()
 const diaryHome=async()=>{
   await button(p,'다이어리').click()
   await field.waitFor()
 }
 const mobile=phase==='mobile'
 await p.addInitScript(light=>{
   localStorage.setItem('studio.skipDescent','1')
   localStorage.setItem('atlas.theme',light?'light':'dark')
 },mobile)
 await p.goto(base+'/#/journal')
 await field.waitFor()
 const day=await grid.locator('[aria-current=date]').getAttribute('data-day')
 const data=()=>api(p,'/me/diary?day='+day)
 console.log('diary',day,await p.locator('html').getAttribute('data-theme'))
 for (const [i,name] of names.entries()){
   await p.getByLabel('새 할 일').fill(name)
   await button(p,'할 일 추가').click()
   await check(i).waitFor()
 }
 await p.getByLabel('일기 제목').fill('조금씩, 꾸준히')
 const story='# 오늘 배운 것\n- JOIN으로 테이블 연결하기\n- 짧게 나눠서 복습하기\n\n노을을 보며 마무리한 하루.'
 await field.focus()
 await field.dispatchEvent('compositionstart')
 await field.pressSequentially('ab')
 await wait(920)
 assert.notEqual((await data()).entry?.body,'ab')
 await field.dispatchEvent('compositionend')
 await field.fill(story)
 await grid.locator('.dy-dates button:not([aria-current])').first().click()
 await button(p,'오늘').click()
 await field.waitFor()
 assert.equal(await field.inputValue(),story)
 await p.route('**/me/diary/'+day,r=>r.abort(),{times:1})
 await field.fill(story+'!')
 await button(p,'재시도').click()
 await grid.getByText('저장됨',{exact:true}).waitFor()
 await p.reload()
 await field.waitFor()
 assert.equal(await field.inputValue(),story+'!')
 await api(p,'/auth/logout',{})
 await api(p,'/auth/login',p.login)
 await p.reload()
 await field.waitFor()
 assert.equal(await field.inputValue(),story+'!')
 console.log('three tasks, IME, day switching, retry, reload and login OK')
 await shot(p,'tasks','.dy-grid')
 await start(0,'공간 탐색')
 await p.waitForURL('**/#/explore')
 await p.goto(base+'/#/spaces/hangang-sunset')
 await button(p,phase==='pc'?'공간 입장':'평면도로 입장').click()
 await button(p,'채팅').waitFor()
 await p.locator('.room-loading').waitFor({state:'detached'})
 await wait(1800)
 if(phase==='pc'){
   await p.locator('.room canvas').first().waitFor({timeout:50000})
   assert.equal(await p.locator('[aria-label="공간 좌석 평면도"]').count(),0)
   console.log('3D room visible')
 }
 await open()
 await p.locator('.dy-dialog .is-selected').getByText(names[0],{exact:false}).first().waitFor()
 await close()
 let starts=0
 if(phase==='replay'){
   let first
   await p.route('**/api/v1/focus-sessions',async r=>{
     starts++
     const key=r.request().headers()['idempotency-key']
     if(first){
       assert.equal(key,first)
       return r.continue()
     }
     first=key
     const response=await r.fetch()
     assert.equal(response.status(),200)
     await wait(13000)
     await r.fulfill({response}).catch(()=>{})
   })
 }
 await button(p,'집중 시작').click()
 await button(p,'일시정지').waitFor()
 if(phase==='replay'){
   assert.equal(starts,2)
   console.log('timeout replay used the same key')
 }
 await open()
 await toggle(0,true)
 await button(p,names[1]+' 연결').click()
 await p.locator('.dy-dialog .is-selected').filter({hasText:names[1]}).waitFor()
 await shot(p,'room')
 await close()
 await button(p,'일시정지').click()
 await button(p,'재개').waitFor()
 const state=async()=> (await api(p,'/me/active-state')).focus
 const pause=await state()
 await wait(1250)
 assert.equal((await state()).focusedSeconds,pause.focusedSeconds)
 assert.equal((await read(p)).total,0)
 await button(p,'재개').click()
 await button(p,'일시정지').waitFor()
 await wait(1500)
 await button(p,'종료').click()
 await click(p,'.room-note .passport-notice')
 await ready(p)
 const cafe=await read(p)
 assert.equal(cafe.id,pause.id)
 assert.deepEqual(cafe.completed.map(t=>t.title),[names[0]])
 assert.equal((await data()).visits[0].itemIds.length,2)
 assert.equal(cafe.total,1)
 const memo='공간에서 시작한 첫 공부'
 await p.locator('#pass-memo').fill(memo)
 await p.locator('.pass-note').getByText('저장됨',{exact:true}).waitFor()
 await shot(p,'passport','.pass-desk')
 await diaryHome()
 await p.locator('[aria-current=date] .dy-count').getByText('1/3').waitFor()
 await toggle(0,false)
 assert.equal((await read(p,cafe.id)).completed.length,0)
 await toggle(0,true)
 await button(p,'미리보기').click()
 await shot(p,'day','.dy-grid')
 console.log('space, two links, undo/recheck, passport, pause OK',cafe.focusedSeconds)
 await p.goBack()
 await button(p,'공간 나가기').click()
 await p.waitForURL('**/#/spaces/hangang-sunset')
 await p.goto(base+'/#/journal')
 await start(1,'비행')
 await p.waitForURL('**/#/flight')
 let trip
 if(phase==='boarding'){
   await p.locator('.destination-board button').first().click()
   await button(p,'객실 단면 보기').click({timeout:12000}).catch(()=>{})
   await button(p,'좌석표').click()
   await button(p,'01A').click()
   await button(p,'01A 좌석 확정').click({timeout:70000})
   await button(p,'탑승권 절취 · 출발').click({timeout:70000})
   await p.locator('.air-player .break-trigger').waitFor({timeout:80000})
   trip={focusId:(await state()).id}
   console.log('seat and departure UI OK')
 }else{
   const route=(await api(p,'/routes'))[0]
   const draft=await api(p,'/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
   const d='/trip-drafts/'+draft.id
   const seat=await api(p,d+'/seat',{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'},'PUT')
   const ticket=await api(p,d+'/ticket',{expectedVersion:seat.version})
   trip=await api(p,d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})

   await p.reload()
 }
 await p.locator('.air-player .break-trigger').waitFor({timeout:65000})
 await open()
 await p.locator('.dy-dialog .is-selected').filter({hasText:names[1]}).waitFor()
 await toggle(1,true)
 await toggle(2,true)
 await shot(p,'plane')
 await close()
 await click(p,'.air-exit')
 await button(p,'기록 저장하고 나가기').click()
 await click(p,'.summary .passport-notice')
 await ready(p)
 const flight=await read(p)
 assert.equal(flight.total,2)
 assert.equal(flight.id,trip.focusId)
 assert.deepEqual(flight.completed.map(t=>t.title).sort(),names.slice(1).sort())
 const prev=await read(p,cafe.id)
 assert.equal(prev.memo,memo)
 assert.equal(prev.completed.length,2)
 await shot(p,'flight','.pass-desk')
 await diaryHome()
 await p.locator('[aria-current=date] .dy-count').getByText('3/3').waitFor()
 const row=await data()
 assert.equal(row.visits.length,2)
 assert(row.visits[0].itemIds.some(id=>row.visits[1].itemIds.includes(id)))
 assert.equal(row.entry.body,story+'!')
 const stats=await api(p,'/me/focus-records?from='+day+'&to='+day)
 const total=row.days.find(d=>d.date===day).focusedSeconds
 assert.equal(total,stats[0].focusedSeconds)
 assert(total>=flight.focusedSeconds+cafe.focusedSeconds && total<=flight.focusedSeconds+cafe.focusedSeconds+1)
 await shot(p,'complete','.dy-grid')
 await button(p,'기록·통계').click()
 await button(p,'여권 보기').click()
 await ready(p)
 await p.locator('.pass-tasks').getByText(names[2],{exact:false}).waitFor()
 console.log('two visits / linked flight / activity totals / original memo OK',flight.focusedSeconds,cafe.focusedSeconds,total)
 await diaryHome()
 await button(p,names[2]+' 수정').click()
 await p.getByLabel('할 일 제목').fill('알고리즘 풀이 정리')
 const movedKey='2030-02-02'
 await p.getByLabel('예정 날짜').fill(movedKey)
 await button(p,'저장').click()
 await p.locator('[aria-current=date] .dy-count').getByText('2/2').waitFor()
 assert.equal((await data()).visits[0].id,trip.focusId)
 assert.equal((await read(p)).completed.some(t=>t.title==='알고리즘 풀이 정리'),true)
 console.log('rename and move without changing activity date OK')
}
async function legacy(p){
 const plan=await api(p,'/me/plans',{title:'읽고 쓰기',goalMinutes:10})
 const basePlan='/me/plans/'+plan.id
 const item=await api(p,basePlan+'/items',{title:'읽은 내용 정리'})
 await p.goto(base+'/#/journal')
 await click(p,'.dy-list summary')
 await p.locator('.dy-list .dy-title',{hasText:'읽은 내용 정리'}).click()
 await button(p,'이 할 일로 공부 시작').click()
 await button(p,'여기서 시작').click()
 await button(p,'일시정지').waitFor()
 await p.locator('.dy-active span',{hasText:'읽은 내용 정리'}).waitFor()
 const before=(await api(p,'/me/active-state')).focus
 assert.equal(before.planId,plan.id)
 await wait(1100)
 await button(p,'일시정지').click()
 await button(p,'공부 재개').waitFor()
 await p.reload()
 await button(p,'공부 재개').click()
 await button(p,'일시정지').waitFor()
 assert.equal((await api(p,'/me/active-state')).focus.id,before.id)
 await button(p,'공부 종료').click()
 await p.locator('.dy-active').getByText('여권에 기록했어요 · 보기').click()
 await ready(p)
 assert.equal((await read(p)).total,1)
 assert.equal((await read(p)).completed.length,0)
 await button(p,'다이어리').click()
 if(!await button(p,'읽은 내용 정리 수정').isVisible())await click(p,'.dy-list summary')
 const t=await api(p,basePlan)
 assert.equal(t.items[0].id,item.id)
 assert(!t.items[0].done)
 await button(p,'읽은 내용 정리 수정').click()
 await button(p,'저장').click()
 await p.locator('.dy-count',{hasText:'0/1'}).waitFor()
 const watcher=await p.context().newPage()
 await watcher.goto(base+'/#/journal')
 await watcher.locator('.dy-count',{hasText:'0/1'}).waitFor()
 const mark=p.getByRole('checkbox',{name:'읽은 내용 정리'})
 await p.route('**/me/plan-items/*',r=>r.abort(),{times:1})
 await mark.click()
 await p.locator('[role=alert].notice').waitFor()
 assert.equal(await mark.getAttribute('aria-checked'),'false')
 await mark.click()
 await watcher.locator('.dy-count',{hasText:'1/1'}).waitFor()
 await watcher.getByRole('checkbox',{name:'읽은 내용 정리'}).click()
 await p.locator('.dy-count',{hasText:'0/1'}).waitFor()
 await watcher.close()
 console.log('legacy item ID, timer restart, failed write, two-tab sync OK')
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 let p
 try {
   p=await account(b,'hamster','하루',phase==='mobile')
   if(phase==='legacy')await legacy(p)
   else await diary(p)
   assert.deepEqual(issues,[])
   console.log('PASS',phase)
 }catch(e){
   if(p)console.log(p.url().split('?')[0],(await p.locator('body').innerText()).slice(-320))
   if(p)await p.screenshot({path:dir+'error-'+phase+'.png',timeout:5000}).catch(()=>{})
   throw e
 } finally {await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
