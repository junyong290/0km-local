// Isolated -Check servers only. No Kakao mock or message delivery.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const state=path.resolve('server/.runtime/check'),out=path.resolve(process.env.ZERO_INVITE_EVIDENCE||'work/arrival')
const port=Number(process.env.ZERO_CHECK_TLS_PORT||18404)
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
  const start=Date.now()+1800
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
async function checkPaper(page, touch){
  const seam=page.locator('.tear-track')
  const count=()=>page.evaluate(()=>window.tears.length)
  const box=await seam.boundingBox()
  const session=touch?await page.context().newCDPSession(page):null
  const pointer=async(kind,f)=>{
    const x=box.x+box.width/2+Math.sin(f*4)*5,y=box.y+22+(box.height-44)*f
    if(session){
      const type={down:'touchStart',move:'touchMove',up:'touchEnd'}[kind]
      await session.send('Input.dispatchTouchEvent',{type,touchPoints:kind==='up'?[]:[{x,y}]})
    }else{
      if(kind!=='up')await page.mouse.move(x,y)
      if(kind!=='move')await page.mouse[kind]()
    }
  }
  await pointer('down',0)
  await wait(100)
  assert.equal(await count(),0)
  for(const f of [.08,.18,.31,.45]){await pointer('move',f);await wait(53)}
  const mid=await count()
  assert(mid>=2)
  await wait(240)
  await pointer('move',.16)
  await pointer('move',.44)
  await wait(100)
  assert.equal(await count(),mid)
  await pointer('up',.44)
  await pointer('down',.4)
  await pointer('move',.73)
  await pointer('move',.99)
  await pointer('up',.99)
  await page.locator('.lounge-tag').first().waitFor()
  const sounds=await page.evaluate(()=>window.tears)
  assert.equal(sounds.filter(n=>Math.abs(n-.076)<.001).length,1)
  assert(sounds.length>mid && sounds.length<=7)
  if(session)await session.detach()
  log(touch?'touch':'mouse','pause, backward, release, resume, one final fibre', sounds.length)
}
async function main(){
  const {gateway}=await import('../../scripts/invite-gateway.mjs')
  const start=()=>gateway({origin,tls:{key:fs.readFileSync(state+'/invite.key'),cert:fs.readFileSync(state+'/invite.crt')}})
  let server=start()
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))

  const {request}=require('playwright-core')
  const a={request:await request.newContext()}
  const options={channel:'chrome',args:['--host-resolver-rules=MAP localhost 127.0.0.1']}
  let launcher=await chromium.launchServer(options),browser=await chromium.connect(launcher.wsEndpoint())
  let b=await browser.newContext({ignoreHTTPSErrors:true,viewport,hasTouch:true})
  const user=label=>({email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:label+randomUUID().slice(0,5)})
  const A=user('하늘'),B=user('바다'),host=(...args)=>api(a,local,...args),guest=(...args)=>api(b,origin,...args)
  try{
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
   const localProfile=await browser.newContext({storageState:await a.request.storageState(),viewport:{width:1260,height:860}})
   for(const [context,base,seat] of [[localProfile,local,'06C'],[b,origin,'10D']]){
     const page=await context.newPage()
     page.setDefaultTimeout(55000)
     try{
       await page.addInitScript(()=>{
         window.tears=[]
         const start=AudioBufferSourceNode.prototype.start
         AudioBufferSourceNode.prototype.start=function(){
           if(document.querySelector('[data-ticket-ready=true]') && !this.loop)window.tears.push(this.buffer.duration)
           return start.apply(this,arguments)
         }
       })
       await page.goto(base+'/#/flight?party='+id)
       await page.locator('[data-camera="cutaway"][data-scene-status="ready"]').waitFor()
       await page.locator('[data-class="Economy"]').click()
       await page.locator('[data-zone="Economy"][data-arrived="true"]').waitFor()
       await page.getByRole('button',{name:'좌석표',exact:true}).click()
       await page.locator('.plane-seats button').filter({hasText:new RegExp('^\\s*'+seat+'\\s*$')}).click()
       await page.getByRole('button',{name:seat+' 좌석 확정',exact:true}).click()
       await page.locator('[data-ticket-ready="true"]').waitFor()
       await page.screenshot({path:out+'/seat-'+seat+'.png'})
       await page.evaluate(()=>window.tears.length=0)
       await checkPaper(page,base===origin)
       await page.locator('.lounge-tag').nth(1).waitFor()
       log('issued via Chrome',seat)
     }catch(err){
       await page.screenshot({path:out+'/seat-diagnostic.png'}).catch(()=>{})
       throw err
     }finally{await page.close()}
   }
   let p=await b.newPage()
   await p.goto(origin+'/#'+room)
   await p.locator('.sf-people li').nth(1).waitFor()
   await launcher.kill()
   log('killed only isolated QA Chrome')
   browser=await chromium.launch(options)
   b=await browser.newContext({ignoreHTTPSErrors:true,viewport})
   await b.request.get(link)
   await guest('/auth/login',{email:B.email,password:B.password})
   p=await b.newPage()
   p.setDefaultTimeout(45000)
   await p.goto(link)
   const resume=p.getByRole('button',{name:'이 기기에서 이어하기'})
   await resume.waitFor()
   const prompt=await p.locator('.study-transfer').innerText()
   assert(prompt.includes('내 좌석 10D')&&!prompt.includes('개인 공부'))
   await resume.click()
   await p.locator('.lounge-tag').nth(1).waitFor()
   const back=await guest(room)
   assert(back.mine.readyMs&&back.mine.seat==='10D'&&back.count===2)
   log('rejoined with same seat + ready')
   await p.close()
   shorten(id,me.id)
   await wait(2500)
   for(const fn of [host,guest])await fn(room+'/presence',{revision:1})
   const st=await guest('/me/active-state'),peer=await host('/me/active-state')
   assert.equal(st.journey.startedMs,peer.journey.startedMs)
   for(const file of ['departure.mp4','cruise.mp4','landing.mp4']){
     const res=await b.request.get(origin+'/boarding-media/'+id+'/'+file,{headers:{Range:'bytes=100-119'}})
     assert.equal(res.status(),206)
     assert.equal((await res.body()).length,20)
   }
   log('three guest streams at 206')
   await wait(1200)
   await host('/journeys/'+peer.journey.id+'/exit',{})
   const active=await guest('/me/active-state')
   assert.equal(active.focus.state,'FOCUS')
   assert.equal(active.focus.id,st.focus.id)
   assert(active.focus.focusedSeconds>st.focus.focusedSeconds)
   log('peer focus remained ACTIVE and clock advanced')
   await guest('/journeys/'+st.journey.id+'/exit',{})
   assert.equal((await b.request.head(origin+'/boarding-media/'+id+'/landing.mp4')).status(),403)
   log('access revoked after exit')
  }finally{await browser.close().catch(()=>{});await launcher.close().catch(()=>{});await a.request.dispose();server.closeAllConnections();server.close()}
}
main().catch(e=>{console.error(e.stack.replace(/[a-f0-9]{32,}/g,'...').slice(0,500));process.exit(1)})
