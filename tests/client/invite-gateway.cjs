// Isolated -Check servers only. No Kakao mock or message delivery.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const state=path.resolve('server/.runtime/check'),out=path.resolve(process.env.ZERO_INVITE_EVIDENCE||'../kakao-review')
const port=Number(process.env.ZERO_CHECK_TLS_PORT||18401)
const local='http://127.0.0.1:18390',origin='https://localhost:'+port
fs.mkdirSync(out,{recursive:true})
const checks=[]
function pass(s){checks.push(s);console.log(s);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify(checks,null,2))}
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
  const browser=await chromium.launch({channel:'chrome',timeout:120000,args:['--host-resolver-rules=MAP localhost 127.0.0.1']})
  const a=await browser.newContext(),mobile=()=>browser.newContext({ignoreHTTPSErrors:true,isMobile:true,hasTouch:true,viewport:{width:390,height:844}})
  let b=await mobile(),p
  const user=label=>({email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:label+randomUUID().slice(0,5)})
  const A=user('하늘'),B=user('바다'),host=(...args)=>api(a,local,...args),guest=(...args)=>api(b,origin,...args)
  const button=n=>p.getByRole('button',{name:n,exact:true})
  const shot=name=>p.screenshot({path:path.join(out,name+'.png'),fullPage:true})
  try{
    pass('Google Chrome '+browser.version()+' / isolated MySQL / local TLS / mobile emulation, no Kakao delivery')
    await host('/auth/signup',A)
    const routes=await host('/routes'),r=routes.find(x=>x.origin==='GMP'&&x.arrivalAirport==='CJU')||routes[0]
    const schedule=ms=>({zone:'Asia/Seoul',local:require('./study-slot.cjs')(Date.now()+9*3600000+ms)})
    const created=await host('/study-flights',{name:'제주로 떠나는 저녁 공부',routeId:r.id,routeVersion:r.routeVersion,capacity:4,...schedule(1800000)})
    const room='/study-flights/'+created.id,f=await host(room),link=origin+'/api/v1/study-invites/'+f.inviteToken
    for(const url of ['/','/.env','/api/v1/admin','/api/v1/me','/@vite/client','/ws','/api/v1/auth/csrf'])
      assert.equal((await b.request.get(origin+url)).status(),403,url)
    const image=await b.request.get(origin+f.inviteImage+'?p=1')
    assert.equal(image.status(),200);fs.writeFileSync(path.join(out,'ticket.png'),await image.body())
    async function loginPage(signup){
      p=await b.newPage();p.setDefaultTimeout(90000)
      p.on('pageerror',e=>console.log('page error',e.name))
      p.on('response',r=>{if(r.status()>=400&&r.status()!==401)console.log('HTTP',r.status(),new URL(r.url()).pathname.replace(/[a-f0-9]{32,}/g,'redacted').slice(0,90))})
      await p.goto(link)
      const login=p.getByRole('link',{name:'로그인하고 참여하기'})
      await login.waitFor()
      if(signup)await shot('invite')
      await login.click()
      if(signup)await button('회원가입').click()
      await p.locator('input[type=email]').fill(B.email)
      await p.locator('input[type=password]').first().fill(B.password)
      if(signup){
        await p.locator('form input:not([type=email]):not([type=password])').first().fill(B.nickname)
        await p.locator('input[type=password]').last().fill(B.password)
        await button('가입하기').click()
        await button('저장했어요').click()
      }else await p.locator('form button.btn.dark').click()
      await button('함께 비행하기').waitFor()
    }
    const media=origin+'/boarding-media/'+created.id+'/'
    const warm=media+'departure-web.mp4'
    assert.equal((await b.request.head(warm)).status(),403)
    await loginPage(true)
    assert.equal((await b.request.head(warm)).status(),403)
    assert.equal((await host(room)).count,1)
    pass('Invitation survived signup and recovery-code acknowledgement. No automatic join.')
    await b.close();b=await mobile()
    await b.request.get(link)
    const model='/models/aircraft-cabin-studio.glb'
    const [plain,packed,sea]=await Promise.all([
      b.request.get(origin+model,{headers:{'Accept-Encoding':'gzip;q=0'}}),
      b.request.get(origin+model,{headers:{'Accept-Encoding':'gzip'}}),
      b.request.get(origin+'/media/archipelago-75.webp')
    ])
    assert.equal(sea.status(),200)
    assert.equal(plain.headers()['content-encoding'],undefined)
    assert.equal(packed.headers()['content-encoding'],'gzip')
    assert((await plain.body()).equals(await packed.body()))
    const etag=packed.headers().etag
    assert(etag && etag!==plain.headers().etag)
    assert.equal((await b.request.get(origin+model,{headers:{'Accept-Encoding':'gzip','If-None-Match':etag}})).status(),304)
    assert.equal((await b.request.get(origin+model+'.gz')).status(),404)
    for(const name of ['atlas-party','hangang-sunset','eiffel-atelier','gwangalli-ocean','louvre-secret-study']){
      const file='/models/'+name+'.glb'
      const r=await b.request.get(origin+file,{headers:{'Accept-Encoding':'gzip'}})
      assert.equal(r.headers()['content-encoding'],'gzip',name)
      assert((await r.body()).equals(fs.readFileSync('client/public'+file)),name)
    }
    pass('Model revalidation 304, sidecar denied, four spaces and avatar restored byte for byte.')
    pass('Local TLS simultaneous cabin transfer, identical decoded bytes: '+plain.headers()['content-length']+' vs '+packed.headers()['content-length']+' gzip. Ocean OK.')
    // Measure decoded bytes and transfer duration independently of model rendering.
    const probe=await b.newPage()
    await probe.goto(origin+'/invite-health')
    const cdp=await b.newCDPSession(probe)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true})
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1250000,uploadThroughput:625000})
    const transfers=[]
    for(const compressed of [false,true,true,false]){
      // Only the isolated listener simulates a client declining compression.
      // Chrome still downloads, decompresses and measures the real response.
      const identity=req=>{if(req.url===model)req.headers['accept-encoding']='identity'}
      if(!compressed)server.prependListener('request',identity)
      const t=await probe.evaluate(async url=>{
        const start=performance.now(),response=await fetch(url,{cache:'no-store'})
        if(!response.ok)throw Error('model HTTP '+response.status)
        const buf=await response.arrayBuffer(),ms=performance.now()-start
        const hash=await crypto.subtle.digest('SHA-256',buf)
        return {encoding:response.headers.get('content-encoding')||'identity',wire:Number(response.headers.get('content-length')),decoded:buf.byteLength,ms,sha:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')}
      },model)
      server.removeListener('request',identity)
      assert.equal(t.encoding,compressed?'gzip':'identity')
      assert.equal(t.decoded,(await plain.body()).length)
      assert.equal(t.sha,require('node:crypto').createHash('sha256').update(fs.readFileSync('client/public'+model)).digest('hex'))
      transfers.push(t)
      fs.writeFileSync(path.join(out,'transfer.json'),JSON.stringify(transfers,null,2))
    }
    await probe.close()
    pass('Chrome mobile emulation, 10 Mbps / 80 ms, two cold transfers per encoding, SHA-256 verified')
    await guest('/auth/login',A,401)
    for(const url of ['/api/v1/admin','/api/v1/members','/api/v1/study-flights/'+randomUUID(),'/@fs/private','/.env.local','/assets/Admin-example.js','/media/cruise.mp4'])
      assert([403,404].includes((await b.request.get(origin+url)).status()),url)
    assert.equal((await b.request.post(origin+'/api/v1/auth/signup',{headers:{Origin:'https://other.invalid'},data:{}})).status(),403)
    pass('Blocked local-only account, cross-origin POST, other room, admin, private video and development paths')
    await loginPage(false)
    const frames=[]
    p.on('websocket',ws=>ws.on('framereceived',e=>frames.push(e.payload)))
    await button('함께 비행하기').click()
    await p.locator('[data-stage="cutaway"], [data-camera="cutaway"]').first().waitFor({timeout:60000})
    await p.goto(origin+'/#'+room)
    await p.locator('.sf-people li').nth(1).waitFor()
    await shot('joined')
    assert.equal((await b.request.head(warm)).status(),403)
    assert.equal((await guest(room)).id,created.id)
    assert.equal((await host(room)).count,2)
    pass('Second Chrome session logged in via the same link, accepted and joined the original room')
    const until=Date.now()+30000
    while(!frames.includes('joined')&&Date.now()<until)await p.waitForTimeout(250)
    assert(frames.includes('joined'),'WSS join')
    const plan=await host(room+'/reschedule',{revision:f.revision,...schedule(160000)})
    const revision=plan.revision
    for(const [client,seat] of [[host,'04A'],[guest,'04F']]){
      if(client===guest){
        await p.getByRole('button',{name:/내 좌석 선택하기|좌석 선택 이어하기/}).click()
        await p.locator('[data-camera="cutaway"][data-scene-status="ready"]').waitFor()
        await p.locator('[data-class="Economy"]').tap()
        await p.locator('[data-zone="Economy"][data-arrived="true"]').waitFor()
        await button('좌석표').click()
        await p.locator('.plane-seats button').filter({hasText:/^\s*04F\s*$/}).click()
        const preview=await guest(room),other=await host(room)
        assert(!preview.mine.seat && !preview.mine.ticket && !preview.mine.journeyId)
        assert.equal(other.mine.seat,'04A');assert(other.mine.readyMs)
        assert(!other.mine.journeyId)
        pass('Class and seat preview left guest unreserved and host ready at 04A. No journeys started.')
        await button('04F 좌석 확정').click()
        await p.locator('[data-ticket-ready="true"]').waitFor()
        await shot('guest-ticket')
        console.log('issued, tapping ready')
        await button('탑승권 절취 · 준비 완료').tap({timeout:15000})
        console.log('tapped')
        await p.locator('.departure-wait-room').waitFor({timeout:20000})
        await shot('ready')
        console.log('immersive wait visible')
        assert(!(await guest(room)).mine.journeyId)
        const ready=await guest(room)
        assert.equal(ready.mine.seat,seat);assert(ready.mine.readyMs)
        continue
      }
      const selected=await client(room+'/seat',{revision,seat,layoutVersion:'6.0.0'})
      assert.equal(selected.mine.seat,seat)
      const ready=await client(room+'/ready',{revision,ticket:selected.mine.ticket})
      assert(ready.mine.readyMs)
    }
    await p.waitForFunction(()=>document.body.innerText.includes('04F')&&document.body.innerText.includes('04A'))
    assert(frames.includes('refresh'),'WSS room updates')
    pass('Authenticated WSS joined and refreshed. Host 04A via API and guest 04F via Chrome seat selection and ticket tear, both visible in Chrome.')
    // Keep the host's lobby open too. Presence, not the timer alone, starts
    // an individual study record when a ready passenger is actually online.
    const lobby=await a.newPage()
    await lobby.goto(local+'/#'+room)
    await Promise.all([p,lobby].map(page=>page.waitForURL(u=>u.hash.startsWith('#/flight'),{timeout:520000,waitUntil:'commit'})))
    await p.locator('.air-player').waitFor({timeout:150000})
    const h=await host(room),g=await guest(room)
    assert.equal(h.phase,'FLYING');assert.equal(g.phase,'FLYING')
    assert.equal(h.departure,g.departure);assert.equal(h.inviteToken,f.inviteToken)
    assert(h.mine.journeyId&&g.mine.journeyId&&h.mine.journeyId!==g.mine.journeyId)
    pass('Real scheduled departure, unchanged token, same room and time, two distinct journeys')
    for(const name of ['departure','cruise','landing']){
      for(const suffix of ['','-web']){
        const file=name+suffix+'.mp4'
        const url=media+file
        const head=await b.request.head(url)
        assert.equal(head.status(),200,file)
        assert.match(head.headers()['cache-control'],/no-store/)
        const localFile=name==='cruise'&&!suffix?'assets/source-media/cruise-original.mp4':'client/public/media/'+file
        const size=fs.statSync(localFile).size
        assert.equal(Number(head.headers()['content-length']),size)
        const part=await b.request.get(url,{headers:{Range:'bytes=321-413'}})
        assert.equal(part.status(),206,file)
        assert.equal(part.headers()['content-range'],'bytes 321-413/'+size)
        const buf=Buffer.alloc(93),fd=fs.openSync(localFile,'r')
        try{fs.readSync(fd,buf,0,93,321)} finally{fs.closeSync(fd)}
        assert(buf.equals(await part.body()))
        assert.equal((await b.request.head(origin+'/media/'+file)).status(),404)
      }
    }
    assert.equal((await b.request.head(media+'departure.mp4',{headers:{Range:'bytes=1000000000000-'}})).status(),416)
    assert.equal((await b.request.head(origin+'/boarding-media/'+randomUUID()+'/departure.mp4')).status(),403)
    assert.equal((await b.request.head(media+'intro-flight.mp4')).status(),403)
    pass('The six room-scoped video sources match disk bytes. Direct and cross-room requests denied.')
    await p.locator('.flight-film video:visible').first().waitFor()
    await p.waitForTimeout(12000);await shot('departed')
    await p.reload()
    await p.locator('.air-player').waitFor()
    const rejoined=await guest(room)
    assert.equal(rejoined.mine.journeyId,g.mine.journeyId)
    assert.equal(rejoined.mine.seat,'04F')
    await b.close()
    // Destroy the isolated server, including its in-memory cookies. Use the
    // original link and the same member. Do not join or reserve again.
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    server=start()
    await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
    b=await mobile()
    assert.equal((await b.request.get(link)).status(),200)
    await guest('/auth/login',{email:B.email,password:B.password})
    const restored=await guest(room)
    assert.equal(restored.id,created.id)
    assert.equal(restored.count,2)
    assert.equal(restored.mine.seat,'04F')
    assert.equal((await host(room)).mine.seat,'04A')
    assert.equal(restored.mine.journeyId,g.mine.journeyId)
    p=await b.newPage()
    await p.goto(origin+'/#/flight?party='+created.id)
    await p.getByRole('button',{name:'이 기기에서 이어서 공부하기'}).click()
    await p.locator('.air-player').waitFor({timeout:90000})
    await shot('recovered')
    pass('Fresh gateway, fresh mobile session, original invitation and login recovered the same room, 04A/04F and same journey in Chrome.')
    assert.equal(await p.locator('.pa-caption').count(),0)
    pass('Reconnected to the same scheduled journey without replaying the welcome.')
  }catch(e){
    console.log('failed',String(e).replace(/[a-f0-9]{32,}/g,'redacted').slice(0,350))
    if(p&&!p.isClosed())await shot('failure').catch(()=>{})
    if(p&&!p.isClosed())console.log('visible controls',await p.locator('button').allTextContents().catch(()=>[]))
    throw e
  }finally{await browser.close();server.closeAllConnections();server.close()}
}
main().then(()=>process.exit(0)).catch(e=>{console.error(String(e).replace(/[a-f0-9]{32,}/g,'redacted'));process.exit(1)})
