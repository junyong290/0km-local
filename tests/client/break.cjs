// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/break/'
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
const back=async p=>{await click(p,'.br-top button:first-child');await p.locator('.br-trio').waitFor()}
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
 assert(r.width>180&&Math.abs(r.width-r.height)<3,JSON.stringify(r))
 for(let i=0;i<=38;i++){
  const a=2*Math.PI*i/38
  await p.mouse.move(r.x+r.width*(.5+.34*Math.cos(a)),r.y+r.height*(.5+.34*Math.sin(a)))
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
   await game(p,k);await play(p,k);await wait(150)
   await shot(p,k)
   if(k==='tower'&&p.latest.match.phase==='play'){await p.waitForFunction(()=>{let e=document.querySelector('.br-floor.flying');return e&&Math.abs(parseFloat(e.style.transform.slice(11)))>70});await p.keyboard.press('Space')}
   if(k==='blocks'){
    for(let i=0;i<22&&p.latest.match.phase==='play';i++){await p.keyboard.press('Space');await wait(195)}
   }
   if(k==='draw')await button(p,'연습 완료').click()
   await p.locator('.br-done').waitFor({timeout:30000})
   const m=p.latest.match
   console.log('done',k,m.forever?'endless':m.end-m.start,m.roster[0].points,m.roster[0].hits)
   if(['mole','circle','signal','gate','shop'].includes(k)){assert.equal(m.end-m.start,20000);assert(m.roster[0].hits>0)}
   if(k==='signal')assert.equal(m.board.attempts[0],-1)
   await button(p,'다시 하기').click()
   await p.locator('.br-count').waitFor()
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
   const par={mole:200,circle:1000,signal:400,gate:180,shop:100,tower:200,blocks:600}
   assert.equal(r.points,Math.min(1000,Math.round(1000*r.raw/par[r.game])));sum+=r.points
 }
 console.log('trio points',sum)
 assert.equal(sum,player.points);await close(p)
}
async function group(browser,p){
 const q=await account(browser,'croc','바다',true)
 await cafe(q,true)
 await open(p);await click(p,'.br-modes button:last-of-type');await click(p,'[data-game=draw]')
 await p.locator('.br-report').waitFor()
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
  await p.locator('.br-count').waitFor({timeout:30000})
  await q.locator('.br-count').waitFor()
  await p.locator('.br-count').waitFor({state:'detached'})
  await q.locator('.br-count').waitFor({state:'detached'})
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
  await play(p,k)
  await wait(300)
  await shot(q,'shared-mobile-'+k)
 }
 await p.locator('.br-done').waitFor({timeout:29000});await q.locator('.br-done').waitFor()
 const a=p.latest.match.roster,b=q.latest.match.roster
 assert.deepEqual(a.map(v=>v.points),b.map(v=>v.points))
 for(const v of a)assert.equal(v.points,v.results.reduce((s,r)=>s+r.points,0))
 console.log('shared totals',a.map(v=>v.points))
 await shot(p,'shared-trio');await shot(q,'shared-trio-mobile')
 await close(p);await close(q)
}

let active
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:90000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{
 const p=active=await account(browser,'giraffe','구름')
 console.log('Chrome',browser.version())
 if(phase==='flight')await flight(browser,p)
 else{
 await cafe(p,!full)
 if(phase==='group')await group(browser,p)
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
