// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/arcade/after/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'smoke'
const full=phase==='cafe3d'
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
const shot=(p,n)=>p.screenshot({path:dir+(full?'full-':'')+n+'.png',timeout:45000})
async function account(b,kind,nick,light=false){
 const p=await b.newPage({viewport:light?{width:390,height:844}:{width:1280,height:850},hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.on('response',async r=>{if(r.url().endsWith('/break')){if(r.status()!==200){console.log('break endpoint',r.status());return}
  try{p.latest=await r.json()}catch{}
 }})
 p.setDefaultTimeout(full?55000:22000)
 const id=randomUUID().slice(0,4)
 await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:nick+id})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}
async function cafe(p,flat=false,slug='hangang-sunset'){
 await p.goto(base+'/#/spaces/'+slug,{waitUntil:'domcontentloaded'})
 await button(p,flat?'평면도로 입장':'공간 입장').click()
 await button(p,'채팅').waitFor()
 await p.locator('.room-loading').waitFor({state:'detached'})
 if(!flat)await p.locator('.viewport canvas').waitFor()
 await wait(1800)
}
const click=(p,sel)=>p.locator(sel).first().click()
const open=async p=>{await click(p,'.break-trigger');await p.locator('.br-trio').waitFor()}
const game=async(p,k)=>{await click(p,'[data-game="'+k+'"]');await p.locator('.br-play').waitFor();await p.locator('.br-count').waitFor({state:'detached'})}
const close=async p=>{await click(p,'.br-top button:last-child');await p.locator('.br').waitFor({state:'detached'})}
const back=async p=>{await button(p,'게임 목록').click();await p.locator('.br-trio').waitFor()}
async function measure(p){
 const value=await p.evaluate(async()=>{
   const a=[]
   await new Promise(resolve=>{const tick=t=>{a.push(t);if(t-a[0]<3000)requestAnimationFrame(tick);else resolve()};requestAnimationFrame(tick)})
   const d=a.slice(1).map((v,i)=>v-a[i]).sort((a,b)=>a-b)
   return [Math.round(10000*d.length/(a.at(-1)-a[0]))/10,d[Math.floor(d.length*.95)].toFixed(1)]
 })
 console.log('FPS, p95',...value)
}

async function circle(p,sel){
 const r=await p.locator(sel).boundingBox()
 assert(r.width>180&&Math.abs(r.width-r.height*Number(await p.locator(sel).getAttribute('width'))/1000)<3,JSON.stringify(r))
 for(let i=0;i<=38;i++){
  const a=2*Math.PI*i/38
  await p.mouse.move(r.x+r.width*.5+r.height*.34*Math.cos(a),r.y+r.height*(.5+.34*Math.sin(a)))
  if(!i)await p.mouse.down()
 }
 await p.mouse.up()
}
async function play(p,k){
 if(k==='mole'){
   for(let i=0;i<3;i++){await click(p,'.br-meadow .up');await wait(420)}
 }else if(k==='circle')await circle(p,'canvas[aria-label="원 그리기"]')
 else if(k==='signal'){
   await p.keyboard.down('Space');await p.keyboard.down('Space');await p.keyboard.up('Space')
   await p.locator('.br-signal .lit').waitFor()
   await p.keyboard.press('Space')
 }else if(k==='shop'||k==='gate'){
   for(let i=0;i<4;i++){
    await wait(420)
    const b=p.latest.match.board
    const v=k==='gate'?b.gate:b.qty.reduce((t,n,j)=>t+n*[3,1,2,5][j],0)+',000원'
    await button(p,v).click()
   }
 }else if(k==='blocks'){
   for(let key of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space']){await p.keyboard.press(key);await wait(165)}
 }else if(k==='tower'){
   await shot(p,'tower-live')
   console.log('tower geometry',await p.locator('.br-floor.flying').evaluate(el=>[el.style.transform,el.offsetWidth,el.parentNode.offsetWidth,el.parentNode.offsetHeight]))
   await p.waitForFunction(()=>{let e=document.querySelector('.br-floor.flying');return e&&Math.abs(parseFloat(e.style.transform.slice(11)))<14},null,{timeout:6500})
   await p.keyboard.press('Space')
 }else if(k==='draw'){
   await click(p,'.br-center .br-go')
   await wait(410);await circle(p,'.br-sketch canvas')
   await wait(400);assert(p.latest.match.offset+p.latest.match.ink.length>0)
 }
}
async function solo(p){
 await open(p)
 for(const k of (process.argv.slice(3).length?process.argv.slice(3):['mole','circle','signal','gate','shop','tower','blocks','draw'])){
   console.log('start',k)
   await game(p,k);await play(p,k);await wait(k==='tower'?500:150)
   await shot(p,k)
   if(k==='tower'&&p.latest.match.phase==='play'){await p.waitForFunction(()=>{let e=document.querySelector('.br-floor.flying');return e&&Math.abs(parseFloat(e.style.transform.slice(11)))>70});await p.keyboard.press('Space')}
   if(k==='blocks'){
    for(let i=0;i<22&&p.latest.match.phase==='play';i++){await p.keyboard.press('Space');await wait(195)}
   }
   if(k==='draw')await button(p,'연습 완료').click()
   await p.locator('.br-done').waitFor({timeout:30000})
   const m=p.latest.match
   await shot(p,k+'-done')
   console.log('done',k,m.forever?'endless':m.end-m.start,m.roster[0].points,m.roster[0].hits)
   if(['mole','circle','signal','gate','shop'].includes(k)){assert.equal(m.end-m.start,20000);assert(m.roster[0].hits>0)}
   if(k==='signal')assert.equal(m.board.attempts[0],-1)
   await button(p,'다시 하기').click()
   await p.locator('.br-count').waitFor()
   for(let j=0;j<50&&m.run===p.latest.match.run;j++)await wait(30)
   assert.notEqual(m.run,p.latest.match.run)
   await back(p)
 }
 await button(p,'게임 기록').click();await shot(p,'journal');await close(p)
}
async function trio(p){
 await open(p);await game(p,'trio')
 const order=p.latest.match.order
 console.log('trio',order)
 assert.equal(new Set(order).size,3);assert(!order.includes('draw'))
 for(let i=0;i<3;i++){
  if(i){await p.locator('.br-count').waitFor({timeout:29000});await p.locator('.br-count').waitFor({state:'detached'})}
  const m=p.latest.match
  assert.equal(m.end-m.start,20000);assert.equal(m.round,i)
  await play(p,order[i]);await measure(p);await shot(p,'trio-'+i)
 }
 await p.locator('.br-done').waitFor({timeout:28000});await shot(p,'trio-done')
 const player=p.latest.match.roster[0]
 let sum=0
 for(let r of player.results){
   const par={mole:1600,circle:1000,signal:400,gate:180,shop:100,tower:260,blocks:500}
   assert.equal(r.points,Math.max(0,Math.min(1000,Math.round(1000*r.raw/par[r.game]))));sum+=r.points
 }
 console.log('trio points',sum)
 assert.equal(sum,player.points);await close(p)
}
// Two real accounts. Enter with the friend's game menu already open, so the
// invitation must reach it even when the default Solo tab is still selected.
async function lounge(browser,p){
 const q=await account(browser,'croc','바다',true)
 await cafe(q,true)
 await open(q);await open(p)
 await click(p,'.br-modes button:last-of-type');await click(p,'[data-game=gate]')
 await p.locator('.game-code strong').waitFor()
 await button(q,'참여하기').tap()
 await button(q,'준비하기').waitFor()
 for(const page of [p,q]){
  await page.locator('.lounge-tag').nth(1).waitFor()
  await page.locator('.lounge-stage canvas').waitFor()
  await page.locator('.lounge-wait').first().waitFor({state:'detached',timeout:45000})
 }
 assert.deepEqual(p.latest.match.roster.map(r=>r.outfit.kind),['giraffe','croc'])
 assert.equal(p.latest.match.id,q.latest.match.id)
 assert(await button(p,'1명으로 시작').isDisabled())
 const chat=p.locator('.lounge-chat textarea')
 await chat.fill('같이 공부해요')
 await chat.dispatchEvent('compositionstart')
 // Simulate the IME's composing key event. A physical Playwright Enter
 // here inserts a newline because the operating system has no active IME.
 await chat.dispatchEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})
 assert.equal(await chat.inputValue(),'같이 공부해요')
 assert.equal(await q.locator('.lounge-balloon').count(),0)
 await chat.dispatchEvent('compositionend');await wait(80)
 await chat.press('Space');await chat.press('Shift+KeyA');await chat.press('Enter')
 await q.locator('.lounge-balloon').filter({hasText:'같이 공부해요 A'}).waitFor()
 await q.locator('.lounge-switches button').last().tap()
 const reply=q.locator('.lounge-chat textarea')
 await reply.fill('좋아요, 준비됐어요!');await reply.press('Enter')
 await p.locator('.lounge-balloon').filter({hasText:'좋아요, 준비됐어요!'}).waitFor()
 await button(q,'채팅 접기').tap()
 await button(q,'준비하기').tap()
 await button(p,'2명으로 시작').waitFor()
 await Promise.all([shot(p,'lounge-host'),shot(q,'lounge-mobile')])
 console.log('Verified discovery, distinct outfits, two-way chat, Korean composition, ready')
 await button(p,'2명으로 시작').click()
 await Promise.all([p,q].map(page=>page.locator('.lounge-countdown').waitFor()))
 await Promise.all([p,q].map(page=>page.locator('.br-options').waitFor()))
 assert.equal(p.latest.match.start,q.latest.match.start)
 assert.equal(p.latest.match.run,q.latest.match.run)
 assert.equal(p.latest.match.end-p.latest.match.start,20000)
 await button(q,q.latest.match.board.gate).tap()
 await wait(800)
 assert.equal(q.latest.match.board.hits,1)
 await Promise.all([p,q].map(page=>page.locator('.br-done').waitFor({timeout:28000})))
 assert.deepEqual(p.latest.match.roster.map(r=>r.points),q.latest.match.roster.map(r=>r.points))
 await shot(p,'lounge-result')
 await button(q,'다른 게임').tap();await button(p,'다른 게임').click()
 await click(q,'[data-game=tower]')
 await button(p,'참여하기').waitFor()
 const pin=q.latest.match.code
 await p.getByLabel('방 코드 6자리').fill(pin)
 await button(p,'코드로 참가').click()
 await button(p,'준비하기').waitFor()
 assert.equal(p.latest.match.id,q.latest.match.id)
 await back(q)
 await button(p,'1명으로 시작').waitFor()
 await back(p)
 await close(q);await close(p)
 console.log('Verified countdown, shared gate round, scores, second game by code and host transfer')
}
async function group(browser,p){
 const q=await account(browser,'croc','바다',true)
 await cafe(q,true)
 await open(p);await click(p,'.br-modes button:last-of-type');await click(p,'[data-game=draw]')
 await p.locator('dialog.game-lounge').waitFor()
 await q.locator('.break-trigger em').waitFor()
 await open(q);await shot(q,'mobile')
 await button(q,'참여하기').tap()
 await button(q,'준비하기').tap()
 await button(p,'2명으로 시작').waitFor()
 await shot(p,'lobby')
 await button(p,'2명으로 시작').click()
 for(const [a,b] of [[p,q],[q,p]]){
   await a.locator('.br-center .br-go').first().waitFor()
   await wait(350)
   assert.equal(a.latest.match.start,b.latest.match.start)
   assert(!('word' in b.latest.match)&&!('choices' in b.latest.match))
   const word=await a.locator('.br-center .br-go').first().innerText()
   await click(a,'.br-center .br-go')
   await a.locator('.br-sketch canvas').waitFor()
   await circle(a,'.br-sketch canvas')
   await wait(550)
   assert(!('word' in b.latest.match)&&!('choices' in b.latest.match))
   assert(b.latest.match.offset+b.latest.match.ink.length>0)
   await shot(a,a===p?'artist':'artist-mobile')
   await shot(b,b===q?'guess-mobile':'guess')
   const input=b.getByLabel('그림 정답')
   await input.fill(word)
   await input.dispatchEvent('compositionstart')
   await input.press('Enter')
   await wait(260)
   assert.equal(b.latest.match.ack,0)
   await input.dispatchEvent('compositionend');await wait(180)
   await input.press('Enter')
   await wait(600)
   console.log('role swapped, hidden word + ink + Korean guess',a.latest.match.correct)
 }
 await p.locator('.br-done').waitFor();await q.locator('.br-done').waitFor()
 assert.equal(p.latest.match.correct,2);assert.equal(q.latest.match.correct,2)
 await shot(p,'coop')
 await button(p,'다시 하기').click()
 await button(q,'준비하기').waitFor()
 await back(p)
 await button(q,'1명으로 시작').waitFor()
 console.log('host transfer passed')
 await back(q)
 await click(p,'[data-game=gate]')
 await button(q,'참여하기').tap()
 await button(q,'준비하기').tap()
 await button(p,'2명으로 시작').click()
 await p.locator('.br-options').waitFor()
 await q.locator('.br-options').waitFor()
 assert.equal(p.latest.match.start,q.latest.match.start)
 assert.deepEqual(p.latest.match.board.options,q.latest.match.board.options)
 await button(q,q.latest.match.board.gate).tap()
 await wait(500)
 const m=q.latest.match
 assert.equal(m.board.hits,1)
 await q.context().setOffline(true);await wait(1600);await q.context().setOffline(false)
 await play(p,'gate');await wait(1200)
 assert.equal(m.run,q.latest.match.run)
 assert.equal(m.end,p.latest.match.end)
 await shot(q,'mobile-gate')
 await p.locator('.br-done').waitFor({timeout:26000});await q.locator('.br-done').waitFor()
 assert.deepEqual(p.latest.match.roster.map(v=>v.points),q.latest.match.roster.map(v=>v.points))
 console.log('same gates and clocks, offline recovery and points',p.latest.match.roster.map(v=>v.points))
 await shot(p,'ranking')
 await close(p);await close(q)
 await button(p,'채팅').click()
 await p.locator('textarea').first().fill('한 판 더 할까요?')
 await p.locator('textarea').first().press('Enter')
 await button(q,'채팅').tap()
 await q.getByText('한 판 더 할까요?',{exact:true}).first().waitFor()
 console.log('chat passed')
}
// Measure through the next paint callback after the server's HUD update,
// without using the automation driver's clock for the input timestamp.
async function watchScore(p){
 await p.evaluate(()=>{
  const s=document.querySelector('.br-score')
  const sample=e=>{
   if(e.type==='keydown'&&e.code!=='Space')return
   const start=performance.now()
   const observer=new MutationObserver(()=>{
    if(s.querySelector('b')?.textContent!=='0점'){
     observer.disconnect()
     requestAnimationFrame(()=>window.latency=Math.round(performance.now()-start))
    }
   })
   observer.observe(s,{subtree:true,childList:true})
  }
  window.addEventListener('pointerdown',sample,{capture:true,once:true})
  window.addEventListener('keydown',sample,{capture:true,once:true})
 })
}
async function latency(p){
 await p.waitForFunction(()=>window.latency>0,null,{timeout:4000})
 console.log('input to updated score frame (ms)',await p.evaluate(()=>window.latency))
}
async function flight(browser,p){
 const route=(await api(p,'/routes'))[0]
 const draft=await api(p,'/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
 const d='/trip-drafts/'+draft.id
 const seat=await api(p,d+'/seat',{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'},'PUT')
 const ticket=await api(p,d+'/ticket',{expectedVersion:seat.version})
 const trip=await api(p,d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})
 const state=()=>api(p,'/me/active-state')
 try{
   await p.goto(base+'/#/flight');await p.locator('.air-player .break-trigger').waitFor({timeout:45000})
   const manual=button(p,'직접 재생')
   if(await manual.isVisible())await manual.click()
   await shot(p,'flight-hud')
   console.log('flight baseline');await measure(p)
   await open(p)
   assert.equal((await state()).focus.state,'FOCUS')
   await game(p,'tower')
   assert.equal((await state()).focus.state,'PAUSED')
   const video=()=>p.locator('.flight-film video').evaluateAll(v=>v.map(x=>x.currentTime))
   const times=await video()
   console.log('flight with tower');await measure(p);await shot(p,'flight-tower')
   const later=await video()
   console.log('video progression',times,later)
   assert(later.some((t,i)=>t>times[i]))
   await watchScore(p);await readFloor(p);await stackOne(p)
   await latency(p)
   await close(p)
   const a=await state()
   assert.equal(a.journey.id,trip.id)
   assert.equal(a.focus.state,'FOCUS')
   console.log('flight and study resumed')
 }finally{
  const a=await state()
  if(a.journey)await api(p,'/journeys/'+trip.id+'/cancel',{expectedVersion:a.journey.version})
  const f=(await state()).focus
  if(f)await api(p,'/focus-sessions/'+f.id+'/end',{expectedVersion:f.version})
 }
}
async function cafe3d(p){
 const state=()=>api(p,'/me/active-state')
 await shot(p,'space')
 console.log('baseline');await measure(p)
 const first=await state()
 await open(p)
 await shot(p,'catalog')
 await game(p,'mole')
 const walk=async()=>{await p.keyboard.down('KeyW');await wait(490);await p.keyboard.up('KeyW');await wait(750)}
 await walk()
 assert.deepEqual((await state()).membership.position,first.membership.position)
 console.log('in game');await measure(p)
 await p.locator('.br-meadow .up').waitFor()
 await wait(135)
 await shot(p,'gameplay')
 await watchScore(p)
 await click(p,'.br-meadow .up:not(.bag)')
 await latency(p)
 await close(p)
 await walk()
 const next=await state()
 assert.equal(first.membership.id,next.membership.id)
 assert.notDeepEqual(next.membership.position,first.membership.position)
 console.log('3D movement shield + return OK')
 await button(p,'좌석 목록').click()
 await button(p,'seat_025 좌석').click()
 await button(p,'일어나기').waitFor({timeout:36000})
 await open(p);await close(p);await button(p,'일어나기').click()
 console.log('seat preserved')
}
async function sharedTrio(browser,p){
 const q=await account(browser,'leopard','햇살',true)
 await cafe(q,true)
 await open(p);await click(p,'.br-modes button:last-of-type')
 await click(p,'[data-game=trio]')
 await q.locator('.break-trigger em').waitFor()
 await open(q);await button(q,'참여하기').tap()
 await button(q,'준비하기').tap()
 await button(p,'2명으로 시작').click()
 let order
 for(let i=0;i<3;i++){
  const countdown=i?'.br-count':'.lounge-countdown'
  await p.locator(countdown).waitFor({timeout:30000})
  await q.locator(countdown).waitFor()
  await p.locator(countdown).waitFor({state:'detached'})
  await q.locator(countdown).waitFor({state:'detached'})
  const m=p.latest.match,n=q.latest.match
  if(!i)order=m.order
  assert.equal(m.round,i);assert.equal(n.round,i)
  assert.equal(new Set(order).size,3);assert(!order.includes('draw'))
  assert.deepEqual(n.order,order);assert.equal(n.start,m.start);assert.equal(n.end,m.end)
  assert.equal(m.end-m.start,20000)
  const k=order[i]
  console.log('sync round',i,k,n.end-n.start)
  if(k==='blocks')await q.getByRole('button',{name:'즉시 착지'}).tap()
  if(k==='gate')await button(q,n.board.gate).tap()
  if(k==='mole')await q.locator('.br-meadow .up').tap()
  if(k==='circle')await circle(q,'.br-sketch canvas')
  if(k==='shop')await button(q,n.board.qty.reduce((t,v,j)=>t+v*[3,1,2,5][j],0)+',000원').tap()
  if(k==='tower')await q.locator('.br-sky').tap()
  if(k==='signal')await q.locator('.br-signal button').tap()
  await play(p,k)
  await wait(300)
  await shot(q,'shared-mobile-'+k)
 }
 await p.locator('.br-done').waitFor({timeout:29000});await q.locator('.br-done').waitFor()
 const a=p.latest.match.roster,b=q.latest.match.roster
 assert.deepEqual(a.map(v=>v.points),b.map(v=>v.points))
 for(const v of a){
   const par={mole:1600,circle:1000,signal:400,gate:180,shop:100,tower:260,blocks:500}
   for(const r of v.results)assert.equal(r.points,Math.max(0,Math.min(1000,Math.round(1000*r.raw/par[r.game]))))
   assert.equal(v.points,v.results.reduce((s,r)=>s+r.points,0))
 }
 console.log('shared totals',a.map(v=>v.points))
 await shot(p,'shared-trio');await shot(q,'shared-trio-mobile')
 await close(p);await close(q)
}

async function waitBoard(p,predicate,label){
 for(let i=0;i<150;i++){
  if(predicate(p.latest.match.board))return p.latest.match.board
  await wait(20)
 }
 throw Error('board timeout '+label)
}
async function stackOne(p,miss=false){
 const n=p.latest.match.board.flash||0
 await p.waitForFunction(bad=>{
  const e=document.querySelector('.br-floor.flying:not(.miss)')
  if(!e||!e.style.transform)return false
  const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect()
  const diff=Math.abs(a.x+a.width/2-b.x-b.width/2)/b.width
  if(!(bad?diff>.65:diff<.055))return false
  // Fire on the measured animation frame, without a second trip to the driver.
  e.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,cancelable:true}))
  return true
 },miss,{timeout:4300})
 const b=await waitBoard(p,b=>b.flash>n,'landing')
 const sample=await p.evaluate(()=>window.lastFloor)
 assert(Math.abs(b.offset-sample)<.002,'rendered '+sample+', judged '+b.offset)
 assert.equal(b.label==='MISS',miss)
 return b
}
async function readFloor(p){
 await p.evaluate(()=>{
  window.addEventListener('keydown',e=>{
   const floor=document.querySelector('.br-floor.flying')
   if(e.code!=='Space'||!floor)return
   const a=floor.getBoundingClientRect(),b=floor.parentElement.getBoundingClientRect()
   window.lastFloor=(a.x+a.width/2-b.x-b.width/2)/b.width
  },true)
 })
}
async function rules(browser,p){
 const q=await account(browser,'sheep','하늘',true)
 await cafe(q,true)
 await open(p);await wait(420);await shot(p,'menu')
 await open(q);await wait(420);await shot(q,'menu-mobile')
 for(const k of (process.argv.slice(3).length?process.argv.slice(3):['mole','blocks','tower'])){
  await click(p,'.br-modes button:last-of-type');await click(p,'[data-game='+k+']')
  await click(q,'.br-modes button:last-of-type')
  await button(q,'참여하기').tap();await button(q,'준비하기').tap()
  await button(p,'2명으로 시작').click()
  await p.locator('.lounge-countdown').waitFor();await q.locator('.lounge-countdown').waitFor()
  await p.locator('.lounge-countdown').waitFor({state:'detached'})
  await q.locator('.lounge-countdown').waitFor({state:'detached'})
  const m=p.latest.match, n=q.latest.match
  assert.equal(m.start,n.start);assert.equal(m.end,n.end);assert.equal(m.end-m.start,20000)
  if(k==='mole'){
   const list=m.board.holes
   assert.deepEqual(list,n.board.holes)
   assert.equal(list.filter(x=>x[3]).length,5)
   await wait(165)
   await Promise.all([shot(p,'real-mole'),shot(q,'mobile-mole')])
   await click(p,'.br-meadow .up:not(.bag)')
   await waitBoard(p,b=>b.combo===1,'hit')
   await p.locator('.br-meadow .bag').waitFor()
   await wait(165)
   await Promise.all([shot(p,'bag'),shot(q,'mobile-bag')])
   const el=p.locator('.br-meadow .bag')
   const r=await el.boundingBox()
   assert(r)
   await Promise.all([p.mouse.dblclick(r.x+r.width/2,r.y+r.height/2,{delay:40}),q.locator('.br-meadow .bag').tap()])
   const a=await waitBoard(p,b=>b.traps===1,'trap'),z=await waitBoard(q,b=>b.traps===1,'mobile trap')
   await shot(p,'penalty')
   assert.equal(a.raw,-50);assert.equal(a.combo,0);assert.equal(z.raw,-150);assert.equal(z.score,0)
   console.log('mole',list.length,'same windows, dblclick',a.raw,a.traps,a.combo,'mobile',z.raw,z.traps)
  }else if(k==='blocks'){
   const a=m.board
   assert.equal(a.kind,n.board.kind)
   assert.equal(a.nextKind,n.board.nextKind)
   await p.keyboard.press('Control+KeyC')
   await p.evaluate(()=>document.querySelector('.br').dispatchEvent(new KeyboardEvent('keydown',{code:'KeyC',isComposing:true,bubbles:true})))
   await wait(240);assert.equal(p.latest.match.board.holds,0)
   await p.keyboard.press('ArrowUp');await wait(150)
   await p.keyboard.down('KeyC');await p.keyboard.down('KeyC');await p.keyboard.up('KeyC')
   await q.locator('.br-hold').tap()
   const first=await waitBoard(p,b=>b.holdUsed,'first hold')
   assert.equal(first.kind,a.nextKind);assert.equal(first.heldKind,a.kind)
   await p.keyboard.press('KeyC');await wait(160)
   assert.equal(p.latest.match.board.holds,1)
   await Promise.all([shot(p,'hold'),shot(q,'mobile-hold')])
   await p.keyboard.press('Space')
   const fixed=await waitBoard(p,b=>!b.holdUsed,'fix')
   assert.equal(fixed.kind,first.nextKind)
   await wait(170);await p.keyboard.press('KeyC')
   const second=await waitBoard(p,b=>b.holds===2,'swap')
   assert.equal(second.kind,a.kind);assert.equal(second.heldKind,fixed.kind)
   assert.equal(second.nextKind,fixed.nextKind)
   assert.deepEqual(second.shape,a.shape);assert.equal(second.x,3);assert.equal(second.y,0)
   assert.equal(p.latest.match.end,m.end)
   console.log('HOLD',a.kind,first.kind,'swap, queue',fixed.nextKind,second.nextKind)
   await wait(180);await shot(p,'swap')
  }else{
   await readFloor(p)
   await q.waitForFunction(()=>Math.abs(parseFloat(document.querySelector('.br-floor.flying')?.style.transform.slice(11)))>80)
   await q.locator('.br-sky').tap()
   await waitBoard(q,b=>b.misses===1,'mobile miss')
   const tab=await q.context().newCDPSession(q)
   await tab.send('Page.setWebLifecycleState',{state:'frozen'})
   for(let j=1;j<=13;j++){
    const b=await stackOne(p)
    if(j===4){
     await tab.send('Page.setWebLifecycleState',{state:'active'});await tab.detach()
     await q.waitForFunction(()=>parseInt(document.querySelector('.br-time').textContent)<18)
     assert.equal(q.latest.match.end,m.end)
     console.log('paused renderer rejoined same clock')
    }
    assert.equal(b.hits,j)
    assert.equal(b.widths[0],1)
    assert.equal(b.level,1+Math.floor(j/3))
    if(j%3===0){
     console.log('tower',j,b.level,b.width,b.period,b.offset.toFixed(3))
     await wait(370)
     const ratio=await p.locator('.br-floor.flying').evaluate(e=>e.getBoundingClientRect().width/e.parentElement.getBoundingClientRect().width)
     assert(Math.abs(ratio-b.width)<.001)
     if(j===9){
      await shot(p,'level')
      const fail=await stackOne(p,true)
      assert.equal(fail.combo,0);assert.equal(fail.hits,j)
      assert.equal(fail.width,b.width);assert.equal(fail.period,b.period)
      assert.equal(p.latest.match.end,m.end)
      console.log('same height and speed after MISS',fail.level,fail.width,fail.period)
     }
    }
   }
   await shot(p,'tall');await shot(q,'mobile-tower')
  }
  await p.locator('.br-done').waitFor({timeout:28000});await q.locator('.br-done').waitFor({timeout:28000})
  const a=p.latest.match.roster,z=q.latest.match.roster
  assert.deepEqual(a.map(v=>v.points),z.map(v=>v.points))
  assert.deepEqual(await p.locator('.br-rank>span').allTextContents(),await q.locator('.br-rank>span').allTextContents())
  console.log(k,'same scores and ranks',a.map(v=>v.points))
  await shot(p,k+'-multi')
  await button(q,'다른 게임').click();await button(p,'다른 게임').click()
 }
 await close(p);await close(q)
}

async function records(p){
 p.on('request',r=>{
  if(r.url().endsWith('/break'))for(const e of r.postDataJSON().events||[])
   if(e.frameAt!==undefined)console.log('input minus frame ms',e.at-e.frameAt)
 })
 await open(p)
 await readFloor(p)
 for(let i=0;i<3;i++){
  await game(p,'tower')
  if(i===2){await stackOne(p);await wait(175)}
  await stackOne(p,true)
  await p.locator('.br-done').waitFor()
  const flag=await p.locator('.br-record').count()
  assert.equal(flag,i===2?1:0)
  console.log('personal record',p.latest.match.roster[0].points,flag)
  if(i===2)await shot(p,'personal-best')
  await button(p,'다른 게임').click()
  await p.locator('.br-trio').waitFor()
 }
 await button(p,'게임 기록').click()
 await shot(p,'records')
 await close(p)
}
async function cues(p){
 // Inspect the game oscillator envelope downstream of its per-note gain.
 await p.evaluate(()=>{
  window.tones=[]
  const connect=AudioNode.prototype.connect
  AudioNode.prototype.connect=function(node,...args){
   if(this instanceof OscillatorNode&&node instanceof GainNode){
    const meter=this.context.createAnalyser()
    meter.fftSize=2048
    connect.call(node,meter)
    const row={hz:this.frequency.value,peak:0}
    window.tones.push(row)
    let i=0
    const poll=()=>{
     const samples=new Float32Array(meter.fftSize)
     meter.getFloatTimeDomainData(samples)
     row.peak=Math.max(row.peak,...samples.map(Math.abs))
     if(++i<14)setTimeout(poll,16)
     else node.disconnect(meter)
    }
    poll()
   }
   return connect.call(this,node,...args)
  }
 })
 const probe=async()=>{
  await p.evaluate(()=>{window.tones=[]})
  await p.keyboard.press('KeyC')
  await waitBoard(p,b=>b.holdUsed,'sound hold')
  await wait(410)
  const rows=await p.evaluate(()=>window.tones)
  console.log('HOLD notes',rows)
  return rows.length
 }
 await open(p);await game(p,'blocks')
 assert.equal(await probe(),0)
 await close(p)
 await button(p,'환경음 음량').click()
 await button(p,'소리 켜기').click()
 await button(p,'전체 음소거').waitFor()
 if(await button(p,'효과음 켜기').isVisible())await button(p,'효과음 켜기').click()
 await button(p,'효과음 끄기').waitFor()
 await button(p,'패널 닫기').click()
 await open(p);await game(p,'blocks')
 assert.equal(await probe(),2)
 assert(await p.evaluate(()=>window.tones.every(t=>t.peak>0&&t.peak<=.043)))
 await button(p,'게임 소리 끄기').click()
 await p.keyboard.press('Space')
 await waitBoard(p,b=>!b.holdUsed,'release hold')
 await wait(360)
 assert.equal(await probe(),0)
 await close(p)
}
async function tour(p){
 await open(p);await wait(550)
 const prefix=phase==='mobile'?'touch-':'review-'
 await shot(p,prefix+'games')
 for(const k of ['mole','circle','signal','gate','shop','blocks','tower','draw']){
  await game(p,k)
  if(k==='draw'){await click(p,'.br-center .br-go');await p.locator('.br-sketch canvas').waitFor()}
  if(k==='signal')await p.waitForFunction(()=>document.querySelector('.br-signal .lit'))
  if(k==='blocks')await click(p,'.br-hold')
  if(k==='gate'||k==='shop')await play(p,k)
  if(k==='circle'||k==='draw')await circle(p,'.br-sketch canvas')
  await wait(k==='mole'?180:k==='signal'?20:630)
  const excess=await p.locator('.br').evaluate(e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight])
  console.log(k,'overflow',excess)
  await shot(p,prefix+k)
  assert.equal(excess[0],0)
  await back(p)
 }
 await close(p)
}

let active
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:90000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{
 const p=active=await account(browser,'giraffe','구름',phase==='mobile')
 console.log('Chrome',browser.version())
 if(phase==='flight')await flight(browser,p)
 else{
 await cafe(p,!full)
 if(phase==='lounge')await lounge(browser,p)
 else if(phase==='group')await group(browser,p)
 else if(phase==='records')await records(p)
 else if(phase==='cues')await cues(p)
 else if(['mobile','review'].includes(phase))await tour(p)
 else if(phase==='rules')await rules(browser,p)
 else if(phase==='shared')await sharedTrio(browser,p)
 else if(phase==='solo')await solo(p)
 else if(phase==='cafe3d')await cafe3d(p)
 else if(phase==='trio')await trio(p)
 else{
 await shot(p,'hud');await open(p);await wait(550);await shot(p,'menu')
 await game(p,'mole');await wait(300);await shot(p,'mole');await click(p,'.br-meadow .up');await wait(350)
 console.log('hits',p.latest?.match?.board?.hits)
 await measure(p);await close(p)
 }}
 assert.deepEqual(issues,[])
 }catch(e){if(active){await shot(active,'failure-'+phase).catch(()=>{});console.log(await active.locator('.br').innerText({timeout:1000}).catch(()=>''))};throw e}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
