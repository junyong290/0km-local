// Isolated -Check servers only. No Kakao mock or message delivery.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const state=path.resolve('server/.runtime/check'),out=path.resolve(process.env.ZERO_INVITE_EVIDENCE||'work/arrival')
const port=Number(process.env.ZERO_CHECK_TLS_PORT||18403)
const local='http://127.0.0.1:18390',origin='https://localhost:'+port
fs.mkdirSync(out,{recursive:true})
const {execFileSync}=require('node:child_process'),wait=t=>new Promise(r=>setTimeout(r,t))
const viewport={width:850,height:580}, log=(...a)=>console.log(new Date().toISOString(),...a)
function shorten(id,host){
  for(const key of [id,host])assert.match(key,/^[a-f0-9-]{32,36}$/i)
  const db=path.join(process.env.ZKM_V5_MYSQL_HOME||'server/.runtime/mysql-tools','bin/mysql.exe')
  const sql=q=>execFileSync(db,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P13388','-uzkm_v5_app','-NB','zkm_v5_studio','-e',q],
    {encoding:'utf8',env:{...process.env,MYSQL_PWD:fs.readFileSync(path.join(state,'app.pass'),'utf8').trim()}}).trim()
  assert.equal(path.resolve(sql('SELECT @@datadir')).toLowerCase(),path.join(state,'mysql').toLowerCase())
  const start=Date.now()+(process.argv[2]==="walk"?1700:17500)
  // Only change this freshly created two-person fixture before the scheduler boards anyone.
  assert.equal(sql("UPDATE study_flight SET departure="+start+",arrival="+(start+380000)+
    " WHERE id='"+id+"' AND host_id='"+host+"' AND name='제주로 떠나는 아침' AND phase='SCHEDULED' AND departure>="+start+
    " AND (SELECT COUNT(*) FROM study_passenger WHERE flight_id='"+id+"' AND journey_id IS NULL)=2; SELECT ROW_COUNT()"),'1')
  return start
}
async function api(ctx,host,p,data,expected=200){
  const base=host+'/api/v1',headers={Origin:host,'Idempotency-Key':randomUUID()}
  if(data)headers['X-CSRF-TOKEN']=(await (await ctx.request.get(base+'/auth/csrf')).json()).token
  const r=await ctx.request.fetch(base+p,{method:data?'POST':'GET',headers,data})
  assert.equal(r.status(),expected,p.split('?')[0]+' returned '+r.status())
  if(expected===200)return r.json()
}
async function main(){
  const {gateway}=await import('../../scripts/invite-gateway.mjs')
  const start=()=>gateway({origin,tls:{key:fs.readFileSync(state+'/invite.key'),cert:fs.readFileSync(state+'/invite.crt')}})
  let server=start()
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
  const browser=await chromium.launch({channel:'chrome',timeout:120000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--host-resolver-rules=MAP localhost 127.0.0.1']})
  const a=await browser.newContext({viewport}),mobile=()=>browser.newContext({ignoreHTTPSErrors:true,viewport})
  let b=await mobile(),p
  const user=label=>({email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:label+randomUUID().slice(0,5)})
  const A=user('하늘'),B=user('바다'),host=(...args)=>api(a,local,...args),guest=(...args)=>api(b,origin,...args)

  const samples=[], [lane,hostPage]=['.boarding-viewport',0]
  const pages=await Promise.all([a.newPage(),b.newPage()])
  const shot=(i,name)=>pages[i].screenshot({path:out+'/'+name+'.jpg',quality:83,timeout:8000})
  pages.forEach((p,i)=>{
   p.setDefaultTimeout(100000)
   p.on('console',m=>{if(/Lounge rendering|WebGL context lost|Unhandled error/.test(m.text()))log(i,m.text().slice(0,95))})
   p.on('response',async r=>{
    if(!r.ok())return
    if(r.url().endsWith('/break'))try{p.latest=await r.json()}catch{}
    if(r.url().endsWith('/cabin'))try{
      const f=await r.json(),peer=f.people[0],mine=r.request().postDataJSON()
      samples.push({i,ms:Date.now(),x:mine.x,z:mine.z,move:mine.motion,jump:mine.jump,peer:peer?.motion,px:peer?.x,pz:peer?.z,pj:peer?.jump,reset:f.reset})
    }catch{}
   })
   p.on('pageerror',e=>log(i,e.message.slice(0,100)))
   p.on('response',r=>{if(r.status()>=403)log(i,r.status(),new URL(r.url()).pathname.split('/').pop().slice(0,21))})
   p.on('websocket',w=>w.on('framereceived',e=>{if(e.payload==='joined')log(i,'ws joined')}))
  })
  try{
   log(browser.version())
   const me=await host('/auth/signup',A)
   const w=await host('/me/wardrobe')
   const up=await a.request.put(local+'/api/v1/me/wardrobe',{headers:{'X-CSRF-TOKEN':(await (await a.request.get(local+'/api/v1/auth/csrf')).json()).token,'Idempotency-Key':randomUUID()},data:{outfit:{...w.outfit,kind:'beagle'}}})
   assert(up.ok())
   const r=(await host('/routes')).find(x=>x.arrivalAirport==='CJU')
   const {id}=await host('/study-flights',{name:'제주로 떠나는 아침',routeId:r.id,routeVersion:r.routeVersion,capacity:2,zone:'UTC',local:require('./study-slot.cjs')(Date.now()+900000)})
   const room='/study-flights/'+id,f=await host(room),link=origin+'/api/v1/study-invites/'+f.inviteToken
   await b.request.get(link)
   await guest('/auth/signup',B)
   await guest(room+'/enter',{invite:f.inviteToken,revision:1})
   for(const [fn,seat] of [[host,'06C'],[guest,'10D']]){
    const q=await fn(room+'/seat',{seat,layoutVersion:'6.0.0',revision:1})
    await fn(room+'/ready',{ticket:q.mine.ticket,revision:1})
   }

   const [h,g]=pages, duo=fn=>Promise.all(pages.map(fn))
   const click=(p,sel)=>p.locator(sel).first().click(), btn=(p,name)=>p.getByRole('button',{name,exact:true})
   const go=(p,i)=>p.goto((i?origin:local)+'/#/flight?party='+id,{waitUntil:'domcontentloaded'})
   await duo(p=>p.addInitScript(()=>{
    window.bells=[]
    const play=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(){
      if([1.55,3.144].some(v=>Math.abs(v-this.buffer?.duration)<.003))window.bells.push(this.buffer.duration)
      return play.apply(this,arguments)
    }
   }))
   if(process.argv[2]!=='walk'){
    await go(h,0); await h.locator('.lounge-tag').nth(1).waitFor();await go(g,1)
    await duo(p=>p.locator('.lounge-tag').nth(1).waitFor())
    await duo(p=>p.locator('.lounge-wait').first().waitFor({state:'detached',timeout:50000}))
    log('lounge assets ready',await duo(p=>p.locator('.lounge-stage canvas').count()),'fps',await duo(fps))

    await wait(700)
    const say=async(p,q,t)=>{
      const field=p.locator('.lounge-chat textarea')
      await field.fill(t)
      const at=Date.now()
      await field.press('Enter')
      await q.locator('.lounge-log').getByText(t,{exact:false}).first().waitFor()
      log('chat -> other DOM ms',Date.now()-at)
    }
    await say(h,g,'좋은 아침! 오늘은 어디까지 공부할까?')
    await wait(700)
    await say(g,h,'제주 도착할 때까지 한 챕터!')
    await wait(1700)
    await btn(g,'준비 취소').click()
    await btn(g,'준비 완료').waitFor()
    await wait(990)
    await btn(g,'준비 완료').click()
    await btn(g,'준비 취소').waitFor()
    await wait(1800)
    await shot(0,'lounge');await shot(1,'lounge-g')
    await g.reload({waitUntil:'domcontentloaded'})
    await g.locator('.lounge-chat').getByText('한 챕터!',{exact:false}).waitFor()
    await g.locator('.lounge-wait').first().waitFor({state:'detached'})
    log('guest refresh restored')
    await duo(p=>p.mouse.click(480,350))
   }
   const start=shorten(id,me.id)
   if(process.argv[2]==='walk'){
     await wait(2400)
     await duo(go)
   }else{
     await wait(7400)

   }
   await duo(p=>p.locator('.air-player').waitFor({timeout:55000}))
   const ja=(await host('/me/active-state')).journey,jb=(await guest('/me/active-state')).journey
   assert(ja.id!==jb.id && ja.startedMs===jb.startedMs && ja.startedMs===start)
   log('same clock, two journeys',Date.now()-start)
   await guest('/break',{key:jb.id,op:'list'})
   await guest('/break',{key:ja.id,op:'list'},403)
   if(process.argv[2]!=='walk'){
    await wait(4100)
    log('departure',await duo(playerState))
    await wait(Math.max(1000,start+23700-Date.now()))
    log('both film',await duo(playerState))
    await btn(g,'영상 설정').click()
    await g.locator('select[aria-label="시점"]').selectOption('chase')
    await wait(Math.max(800,start+24000-Date.now()))
    log('cruise',await duo(playerState),'chimes',await duo(p=>p.evaluate(()=>window.bells)))

    await shot(0,'outside-a');await shot(1,'outside-b')
    log('exterior fps',await duo(fps))
   }
   if(process.argv[2]==='game'){
     await duo(p=>click(p,'.break-trigger'))
     await duo(p=>p.locator('.br-trio').waitFor())

     await click(h,'.br-modes button:last-of-type')
     await click(h,'[data-game=gate]')
     await btn(g,'참여하기').click()
     await duo(p=>p.locator('.lounge-tag').nth(1).waitFor())
     await duo(p=>p.locator('.lounge-wait').first().waitFor({state:'detached'}))
     await wait(1200)
     assert(h.latest.match.id===g.latest.match.id)
     await h.locator('.lounge-chat textarea').fill('이번엔 누가 더 빠를까?')
     await h.locator('.lounge-chat textarea').press('Enter')
     await g.locator('.lounge-balloon').first().waitFor()
     await wait(750);await btn(g,'준비하기').click()
     await btn(h,'2명으로 시작').waitFor()
     await wait(1800);await btn(h,'2명으로 시작').click()
     await duo(p=>p.locator('.br-options').waitFor())
     assert.equal(h.latest.match.run,g.latest.match.run)
     assert.equal(h.latest.match.start,g.latest.match.start)
     await btn(g,g.latest.match.board.gate).click()
     await wait(1500)
     log('same game',g.latest.match.board.hits)
     await duo(p=>p.locator('.br-done').waitFor())
     assert.deepEqual(h.latest.match.roster.map(x=>x.points),g.latest.match.roster.map(x=>x.points))
     await shot(1,'flight-result')
     await duo(p=>btn(p,'다른 게임').click())
     await duo(p=>click(p,'.br-top button:last-child'))
     log('game closed',await duo(playerState))

   }
   await wait(Math.max(0,start+22700-Date.now()))
   await duo(p=>click(p,'.air-switch'))
   await duo(p=>p.locator('[data-companions="1"]').waitFor({timeout:62000}))
   log('aisle ready',await duo(playerState),'fps',await duo(fps))

   await duo(p=>click(p,'.walk-start'))
   await duo(p=>p.locator('[data-walk=aisle]').waitFor())
   const positions=()=>duo(p=>p.locator(lane).evaluate(el=>[el.dataset.x,el.dataset.z,el.dataset.motion,el.dataset.jump]))
   const move=(method,reverse=false)=>duo((p,i)=>p.keyboard[method]((i===0)!==reverse?'s':'w'))
   log('stand',await positions())
   await move('down');await wait(2600);await move('up')
   log('walk',await positions());await wait(900)

   await duo(p=>p.keyboard.down('Shift'))
   await move('down',true);await wait(300)
   await duo(p=>p.keyboard.press('Space'));await wait(1130)
   await move('up',true);await duo(p=>p.keyboard.up('Shift'))
   log('run',await positions())
   await wait(1200)

   await shot(0,'walk-a');await shot(1,'walk-b')
   await click(h,'.air-switch');await wait(1500)
   log('independent',await duo(playerState))
   await click(h,'.air-switch');await wait(500)
   log('back',await positions())
   await click(h,'.walk-pad .front-view')
   await g.keyboard.down('w');await wait(650);await g.keyboard.up('w')
   await h.locator('[data-walk=seated]').waitFor()
   await click(g,'.walk-pad .front-view')
   await g.locator('[data-walk=seated]').waitFor()
   log('both seated',await positions())
   await duo(p=>p.close())
   const other=await browser.newContext()
   await api(other,local,'/auth/signup',user('별'))
   const target=await api(other,local,'/study-flights',{name:'다음 비행',routeId:r.id,routeVersion:r.routeVersion,capacity:3,zone:'UTC',local:require('./study-slot.cjs')(Date.now()+1800000)})
   const to='/study-flights/'+target.id
   const token=(await api(other,local,to)).inviteToken
   const entry={revision:1,invite:token}, ask=await host(to+'/enter',entry)
   assert(ask.conflict.host&&ask.conflict.flying&&!ask.conflict.close)
   assert((await host(to+'/enter',{...entry,confirm:ask.conflict.stamp})).room.mine)
   const left=await host('/journeys/'+ja.id)
   assert.equal(left.state,'LEFT')
   const alone=await guest('/me/active-state')
   assert.equal(alone.journey.id,jb.id)
   assert.equal(alone.focus.id,jb.focusId)
   assert.equal((await guest(room)).host,true)
   const today=new Date(start).toISOString().slice(0,10)
   const passport=await host('/me/passport?id='+ja.focusId)
   assert.equal(today,passport.date)
   const visits=(await host('/me/diary?day='+passport.date)).visits.filter(v=>v.id===ja.focusId)
   assert.equal(visits.length,1)
   assert.equal(passport.id,ja.focusId)
   assert.equal(visits[0].focusedSeconds,passport.focusedSeconds)
   assert.equal((await host(to+'/enter',entry)).room.count,2)
   log('LEFT, host transferred; peer focus',alone.focus.state,'one diary/passport',visits[0].focusedSeconds)

  }catch(e){
     for(const i of [0,1]){await shot(i,'bad'+i).catch(()=>{});log(i,await pages[i].locator('body').innerText({timeout:1500}).then(s=>s.slice(-175)).catch(()=>''))}
     throw e}
  finally{

   if(samples.length)fs.writeFileSync(out+'/moves.json',JSON.stringify(samples))
   await browser.close();server.closeAllConnections();server.close()
  }
}
function fps(p){return p.evaluate(()=>new Promise(resolve=>{let n=0,start=performance.now();requestAnimationFrame(function t(now){if(now-start>2500)return resolve(Math.round(n*10000/(now-start))/10);n++;requestAnimationFrame(t)})}))}
function playerState(p){return p.evaluate(()=>[...document.querySelectorAll(' .flight-film video,.airborne-view canvas,.air-switch,[data-walk]')].map(el=>el.tagName==='VIDEO'?[el.currentTime,el.paused]:el.dataset.walk||el.textContent.trim()))}
main().then(()=>process.exit(0)).catch(e=>{console.error(String(e.stack).replace(/[a-f0-9]{32,}/g,'...').slice(0,550));process.exit(1)})
