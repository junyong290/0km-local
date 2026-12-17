// Disposable -Check only. Two isolated Chrome cookies, the real server clock,
// the real cabin picker and tear button. Never touches an external recipient.
const {chromium}=require('playwright-core')
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const origin=process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18390'
if(origin!=='http://127.0.0.1:18390')throw Error('Use Start-Studio.ps1 -Check on 18390 only.')
const out=path.resolve(process.env.ZERO_STUDY_EVIDENCE||path.join(__dirname,'../../../cabin-review/group'))
fs.mkdirSync(out,{recursive:true})
const light=process.env.ZERO_STUDY_LIGHT==='1'
const serial=light||process.env.ZERO_STUDY_SERIAL==='1'
const result={mode:light?'chrome with API seat and readiness':'chrome with cabin and tear button',checks:[],errors:[]}
const save=()=>fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2))
const mark=step=>{result.step=step;console.log(new Date().toISOString(),step);save()}
const accounts=new Map()
let booking=''
async function cleanup(context){
  const account=accounts.get(context)
  if(!account)return
  // No extra renderer. Use only this test context's cookies, check the user
  // identity before touching sessions, and recover a logged-out guest.
  const req=context.request
  async function request(url,body){
    const headers={'Idempotency-Key':crypto.randomUUID()}
    if(body)headers['X-CSRF-TOKEN']=(await (await req.get(origin+'/api/v1/auth/csrf',{timeout:15000})).json()).token
    const r=await req.fetch(origin+'/api/v1'+url,{method:body?'POST':'GET',headers,data:body,timeout:20000})
    if(r.status()===401 && url==='/me')return null
    if(!r.ok())throw Error('cleanup '+r.status()+' '+url.split('/')[1])
    return r.status()===204?null:r.json()
  }
  let me=await request('/me')
  if(!me)me=await request('/auth/login',{email:account.email,password:account.password})
  if(me.id!==account.id)throw Error('Unexpected test account, cleanup skipped')
  if(booking){
    const r=await request(booking)
    if(r.phase==='SCHEDULED'&&r.host)await request(booking+'/cancel',{revision:r.revision})
  }
  const state=await request('/me/active-state')
  if(state.journey)await request('/journeys/'+state.journey.id+'/cancel',{expectedVersion:state.journey.version})
  if(state.focus)await request('/focus-sessions/'+state.focus.id+'/end',{expectedVersion:state.focus.version})
  await request('/auth/logout',{})
}
async function call(page,url,body){
  return page.evaluate(async ({url,body})=>{
    const headers={'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()}
    if(body)headers['X-CSRF-TOKEN']=(await (await fetch('/api/v1/auth/csrf')).json()).token
    const r=await fetch('/api/v1'+url,{method:body?'POST':'GET',headers,body:JSON.stringify(body)})
    if(!r.ok)throw Error(url+' '+r.status+' '+await r.text())
    return r.json()
  },{url,body})
}
const click=async(p,name)=>{mark('click '+name);await p.getByRole('button',{name,exact:true}).click({timeout:120000})}
async function screen(p,name){console.log('capture',name);await p.screenshot({path:path.join(out,name+'.png'),fullPage:true,timeout:45000,
  mask:[p.locator('.sf-qr img,.sf-qr input,input[type=email],input[type=password]')],maskColor:'#193936'})
  if(['create','invite','accept','accepted','ready','companions'].includes(name))
    fs.writeFileSync(path.join(out,name+'.html'),await require('./study-layers.cjs')(p))
}
async function prepare(page,seat){
  await page.bringToFront()
  const notice=page.locator('.study-alerts button')
  if(await notice.count())await notice.first().click()
  await page.getByRole('button',{name:/내 좌석 선택하기|좌석 선택 이어하기/}).click()
  await page.locator('[data-camera="cutaway"][data-scene-status="ready"]').waitFor()
  await page.locator('[data-class="Economy"]').click()
  await page.locator('[data-zone="Economy"][data-arrived="true"]').waitFor()
  await click(page,'좌석표')
  await page.locator('.plane-seats button').filter({hasText:new RegExp('^\\s*'+seat+'\\s*$')}).click()
  await click(page,seat+' 좌석 확정')
  await page.locator('[data-ticket-ready="true"]').waitFor({timeout:150000})
  await page.getByRole('button',{name:'탑승권 절취 · 준비 완료'}).click({trial:true,timeout:150000})
  await page.waitForTimeout(1800)
  await screen(page,'ticket-'+seat)
  const response=page.waitForResponse(r=>r.request().method()==='POST' &&
    new URL(r.url()).pathname.endsWith('/ready'),{timeout:150000})
  const [ready]=await Promise.all([response,click(page,'탑승권 절취 · 준비 완료')])
  assert(ready.ok(),'readiness returned HTTP '+ready.status())
  mark('readiness accepted for '+seat)
  await page.locator('.departure-wait-room').waitFor({timeout:150000})
  const state=await ready.json()
  assert.equal(state.mine.seat,seat)
  assert(state.mine.readyMs)
}
async function prepareViaApi(page,room,seat){
  mark('API seat and readiness '+seat)
  const current=await call(page,room)
  const revision=current.revision
  const selected=await call(page,room+'/seat',{revision,seat,layoutVersion:'6.0.0'})
  assert.equal(selected.mine.seat,seat)
  const ready=await call(page,room+'/ready',{revision,ticket:selected.mine.ticket})
  assert(ready.mine.readyMs)
  assert.equal(ready.phase,'SCHEDULED')
  assert.equal(ready.mine.journeyId,null)
}
async function dismissAlerts(page){
  const notice=page.locator('.study-alerts button')
  if(await notice.count())await notice.first().click({timeout:15000})
}
module.exports={call,prepare,accounts,cleanup,setBooking:path=>{booking=path}}
if(require.main===module)(async()=>{
  const browser=await chromium.launch({channel:process.env.ZERO_BROWSER_CHANNEL||'chrome',headless:true,timeout:120000,
    ...(process.env.ZERO_BROWSER_PATH?{executablePath:process.env.ZERO_BROWSER_PATH}:{})})
  const context=async()=>{const c=await browser.newContext({viewport:{width:1366,height:820},timezoneId:'UTC',reducedMotion:'reduce'});c.setDefaultTimeout(90000);return c}
  const a=await context(),b=await context()
  let host=await a.newPage(),guest=await b.newPage()
  let credentials
  try{
    for(const p of [host,guest]){
      p.on('pageerror',e=>{result.errors.push(e.message);console.error('pageerror',e.message);save()})
      p.on('response',r=>{if(r.status()>=400&&r.status()!==401&&r.url().includes('/api/v1/'))
        console.error('API',r.status(),new URL(r.url()).pathname.replace(/[a-f0-9-]{36}/gi,'[id]'))})
      await p.goto(origin+'/#/study-flights')
      const tag=crypto.randomBytes(5).toString('hex')
      const member={email:'flight-'+tag+'@test.invalid',nickname:'동행'+tag,password:crypto.randomUUID()}
      const created=await call(p,'/auth/signup',member)
      accounts.set(p.context(),{...member,id:created.id})
      if(p===guest)credentials=member
      await p.reload()
      await p.locator('.sf-page form input[maxlength="60"]').waitFor()
    }
    mark('select route and departure')
    await host.locator('.sf-page form input[maxlength="60"]').fill('제주로 가는 집중 시간')
    const jeju=(await call(host,'/routes')).find(x=>x.arrivalAirport==='CJU')
    assert(jeju,'GMP–CJU snapshot is required')
    const routeSelect=host.locator('.sf-page form select').filter({has:host.locator('option[value="'+jeju.id+'"]')})
    await routeSelect.selectOption(jeju.id)
    assert.equal(await routeSelect.inputValue(),jeju.id)
    const delay=Number(process.env.ZERO_STUDY_SECONDS||(light?150:360))
    const start=require('./study-slot.cjs')(Date.now()+delay*1000)
    await click(host,'직접 선택')
    await host.locator('.dt-days [aria-label="'+start.slice(0,10)+'"]').click()
    await host.locator('.dt-grid').first().getByText(start.slice(11,13),{exact:true}).click()
    await host.locator('.dt-grid').last().getByText(start.slice(14),{exact:true}).click()
    await click(host,'선택 완료')
    await screen(host,'create')
    await click(host,'비행방 만들기')
    await host.getByRole('heading',{name:'탑승 대기실'}).waitFor()
    const room=host.url().split('#')[1]
    await host.reload()
    await host.getByRole('heading',{name:'탑승 대기실'}).waitFor()
    const initial=await call(host,room),token=initial.inviteToken
    assert.match(token,/^[a-f0-9]{64}$/)
    const link=origin+'/api/v1/study-invites/'+token
    booking=room
    const art=await a.request.get(origin+initial.inviteImage)
    assert(art.ok()&&art.headers()['content-type'].includes('image/png'))
    fs.writeFileSync(path.join(out,'invite-card.png'),await art.body())
    const html=await (await b.request.get(link)).text()
    assert(html.includes('og:title')&&html.includes('og:description')&&html.includes('og:image'))
    assert(!html.includes(credentials.email))
    assert.equal(initial.count,1)
    result.checks.push('same room after reload, host counted, invitation PNG and Open Graph metadata served locally')
    await dismissAlerts(host)
    await screen(host,'lobby')
    fs.writeFileSync(path.join(out,'lobby.html'),await require('./study-layers.cjs')(host))
    await call(guest,'/auth/logout',{})
    await guest.goto('about:blank')
    await guest.goto(link)
    await guest.getByRole('heading',{name:'스터디 비행 초대장'}).waitFor()
    assert.equal((await call(guest,room+'?invite='+token)).count,1)
    await screen(guest,'invite')
    await guest.getByRole('link',{name:'로그인하고 참여하기'}).click()
    await guest.locator('input[type=email]').fill(credentials.email)
    await guest.locator('input[type=password]').fill(credentials.password)
    mark('return to invitation after login')
    await guest.locator('form').filter({has:guest.locator('input[type=email]')}).locator('button.btn.dark').click()
    await guest.getByRole('button',{name:'함께 비행하기'}).waitFor()
    assert.equal(guest.url()===origin+'/#'+room+'?invite='+token,true,'Login did not return to the invitation')
    await screen(guest,'accept')
    await click(guest,'함께 비행하기')
    await guest.locator('[data-stage="cutaway"], [data-camera="cutaway"]').first().waitFor({timeout:60000})
    await guest.goto(origin+'/#'+room)
    await guest.getByRole('heading',{name:'탑승 대기실'}).waitFor()
    await host.locator('.sf-people li').nth(1).waitFor()
    assert.equal((await call(guest,room)).id,initial.id)
    assert.equal((await call(host,room)).count,2)
    result.checks.push('login returned to invitation, explicit acceptance, both members in same room')
    await screen(guest,'accepted')
    if(light){
      const r=await call(host,room)
      if(r.phase==='SCHEDULED' && r.departure-r.serverMs<45000){
        const local=require('./study-slot.cjs')(r.serverMs+90000)
        await call(host,room+'/reschedule',{revision:r.revision,zone:'UTC',local})
        result.checks.push('rescheduled before readiness due to setup latency')
      }
    }
    if(light)await prepareViaApi(host,room,'04A')
    else await prepare(host,'04A')
    assert.equal((await call(host,'/me/active-state')).journey,null)
    if(light)await prepareViaApi(guest,room,'04F')
    else await prepare(guest,'04F')
    await guest.waitForFunction(light=>{
      const people=light?[...document.querySelectorAll('.sf-people b')]:
        [...document.querySelectorAll('.departure-wait-room .lounge-state')].filter(n=>/04[AF]/.test(n.textContent))
      return people.length===2 && people.every(n=>n.textContent.includes('준비 완료'))
    },Boolean(light))
    await dismissAlerts(guest)
    await screen(guest,'ready')
    const r=await call(guest,room)
    assert.equal(r.route.origin,'GMP')
    assert(r.people.every(p=>p.readyMs))
    assert(r.departure>Date.now(),'Increase ZERO_STUDY_SECONDS for slower PCs')
    result.checks.push(light?'GET did not join, two seats and readiness committed by authenticated API, still scheduled':'GET did not join, two tickets torn, still scheduled')
    if(process.env.ZERO_STUDY_READY_ONLY==='1'){
      assert(!light,'Readiness-only checks must exercise both ticket buttons')
      assert.equal((await call(guest,'/me/active-state')).journey,null)
      assert.deepEqual(result.errors,[])
      result.scope='two browser tickets through readiness only'
      result.pass=true
      mark('both tickets ready without an early departure')
      return
    }
    mark('waiting for departure '+new Date(r.departure).toISOString())
    await host.close()
    await guest.bringToFront()
    await guest.locator('.sf-companions').waitFor({timeout:Math.max(120000,r.departure-Date.now()+120000)})
    mark('friend entered the shared flight')
    const first=await call(guest,'/me/active-state')
    assert.equal(first.journey.startedMs,r.departure)
    await click(guest,'집중 일시정지')
    await guest.getByRole('button',{name:'집중 계속하기'}).waitFor()
    if(await guest.getByRole('button',{name:'비행 영상',exact:true}).count())await click(guest,'비행 영상')
    const video=guest.getByRole('button',{name:/^영상 (재생|일시정지)$/})
    await video.waitFor()
    if(await video.getAttribute('aria-label')==='영상 재생')await video.click()
    await guest.locator('.air-tools button[aria-label="영상 일시정지"]').click()
    await guest.locator('.air-tools button[aria-label="영상 재생"]').waitFor()
    const paused=await call(guest,'/me/active-state')
    assert.equal(paused.focus.state,'PAUSED')
    result.friendPaused=true
    save()
    await screen(guest,'friend-paused')
    if(serial)await guest.close()
    mark('reopen host after departure')
    host=await a.newPage()
    await host.goto(link)
    await host.locator('.sf-companions').waitFor({timeout:120000})
    const other=await call(host,'/me/active-state')
    assert.equal(other.journey.startedMs,r.departure)
    assert.equal(other.focus.state,'FOCUS')
    assert(other.focus.startedMs>=first.focus.startedMs)
    await dismissAlerts(host)
    if(await host.getByRole('button',{name:'비행 영상',exact:true}).count())await click(host,'비행 영상')
    const hostVideo=host.getByRole('button',{name:/^영상 (재생|일시정지)$/})
    await hostVideo.waitFor()
    if(await hostVideo.getAttribute('aria-label')==='영상 재생')await hostVideo.click()
    await host.locator('.sf-companions summary').click()
    await host.locator('.sf-companions .sf-people li').nth(1).waitFor()
    await screen(host,'companions')
    await host.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(v=>!v.paused&&v.currentTime>0))
    result.hostPlaying=true
    mark('restore paused friend')
    if(serial){
      await host.close()
      guest=await b.newPage()
      await guest.goto(origin+'/#/flight')
    }else await guest.reload()
    await guest.locator('.sf-companions').waitFor({timeout:120000})
    await guest.getByRole('button',{name:'집중 계속하기',exact:true}).waitFor()
    await screen(guest,'friend-restored')
    const restored=await call(guest,'/me/active-state')
    assert.equal(restored.focus.state,'PAUSED')
    assert.equal(restored.focus.id,first.focus.id)
    assert.equal(restored.journey.id,first.journey.id)
    result.checks.push('server departure while host absent, shared start, host re-entry, private playback pause, host video playing, focus pause preserved after reconnect')
    result.scheduledMs=r.departure;result.friendFocusMs=first.focus.startedMs;result.hostFocusMs=other.focus.startedMs
    assert.deepEqual(result.errors,[])
    result.pass=true
    mark('passed')
  } catch(e) {
    result.failure=String(e)
    result.pass=false;save();console.error('FAILED',result.step,result.failure)
    for(const [p,n] of [[host,'host'],[guest,'guest']])if(!p.isClosed())await screen(p,'failed-'+n).catch(err=>{console.error('screenshot failed',n,err.message);(result.captureErrors??=[]).push(n+' '+err.message);save()})
    throw e
  } finally {
    // Both fresh cookie jars only ever contain the accounts created above.
    for(const context of [a,b]) {
      try {
        await cleanup(context)
      }catch(e){(result.cleanupWarnings??=[]).push(String(e))}
    }
    fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2))
    await browser.close()
  }
})().catch(e=>{console.error(e);process.exitCode=1})
