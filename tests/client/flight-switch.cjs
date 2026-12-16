// Isolated -Check servers only. No Kakao mock or message delivery.
const {request}=require('playwright-core'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const state=path.resolve('server/.runtime/check'),out=path.resolve(process.env.ZERO_INVITE_EVIDENCE||'work/arrival')
const port=Number(process.env.ZERO_CHECK_TLS_PORT||18405)
const local='http://127.0.0.1:18390',origin='https://localhost:'+port
fs.mkdirSync(out,{recursive:true})
const checks=[]
function pass(s){checks.push(s);console.log(s);fs.writeFileSync(path.join(out,'switch-checks.json'),JSON.stringify(checks,null,2))}
async function api(ctx,host,p,data,expected=200){
  const base=host+'/api/v1',headers={Origin:host,'Idempotency-Key':randomUUID()}
  if(data)headers['X-CSRF-TOKEN']=(await (await ctx.request.get(base+'/auth/csrf')).json()).token
  const r=await ctx.request.fetch(base+p,{method:data?'POST':'GET',headers,data})
  if(r.status()!==expected)throw Error(p.split('/').pop()+' expected '+expected+' got '+r.status()+' '+(await r.json().catch(()=>({})))?.code)
  if(expected===200)return r.json()
}
async function main(){
  const {gateway}=await import('../../scripts/invite-gateway.mjs')
  const start=()=>gateway({origin,tls:{key:fs.readFileSync(state+'/invite.key'),cert:fs.readFileSync(state+'/invite.crt')}})
  let server=start()
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
  const clients=[]
  const browser={
    async newContext(opts){
      const connection=await request.newContext(opts)
      clients.push(connection)
      return {request:connection}
    },
    close:()=>Promise.all(clients.map(c=>c.dispose()))
  }
  const a=await browser.newContext(),mobile=()=>browser.newContext({ignoreHTTPSErrors:true})
  const b=await mobile()
  const user=label=>({email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:label+randomUUID().slice(0,5)})
  const A=user('하늘'),B=user('바다'),host=(...args)=>api(a,local,...args),guest=(...args)=>api(b,origin,...args)
  try{
    pass('API, isolated MySQL / local TLS, no Kakao delivery')
    await host('/auth/signup',A)
    const routes=await host('/routes'),r=routes.find(x=>x.origin==='GMP'&&x.arrivalAirport==='CJU')||routes[0]
    const schedule=ms=>({zone:'Asia/Seoul',local:require('./study-slot.cjs')(Date.now()+9*3600000+ms)})
    const created=await host('/study-flights',{name:'제주로 떠나는 저녁 공부',routeId:r.id,routeVersion:r.routeVersion,capacity:4,...schedule(1800000)})
    const room='/study-flights/'+created.id,f=await host(room),link=origin+'/api/v1/study-invites/'+f.inviteToken


    assert.match(f.joinCode,/^[0-9]{6}$/)
    await b.request.get(link)
    await guest('/auth/signup',B)
    await b.request.get(link)
    await guest('/me')
    pass('reopen keeps authenticated user')
    const submit=async code=>(await b.request.post(origin+'/join',{headers:{Origin:origin},form:{code},maxRedirects:0})).status()
    assert.equal(await submit(f.joinCode.slice(0,3)+' '+f.joinCode.slice(3)),303)
    assert.equal((await guest(room)).crew[0].nickname,A.nickname)
    pass('TLS code exchange preserves login')
    const next=await host(room+'/number',{revision:f.revision,previous:f.joinCode})
    assert.notEqual(next.joinCode,f.joinCode)
    assert.equal(await submit(f.joinCode),410)
    await guest(room+'/enter',{revision:1},410)
    assert.equal(await submit(next.joinCode),303)
    const x=await guest(room+'/enter',{revision:1})
    assert.equal(x.room.count,2)
    pass('rotation invalidates number and outstanding proof')
    const create=async(label,cap=2)=>{
      const ctx=await browser.newContext(),call=(...args)=>api(ctx,local,...args)
      await call('/auth/signup',user(label))
      const flight=await call('/study-flights',{name:'영어 공부',routeId:r.id,routeVersion:r.routeVersion,capacity:cap,...schedule(2700000)})
      const id='/study-flights/'+flight.id
      return {call,id,flight:await call(id)}
    }
    const target=await create('달')
    const request={invite:target.flight.inviteToken,revision:1}
    const other=await create('별')
    const check=await host(target.id+'/enter',request)
    assert(check.conflict.host&&!check.conflict.close)
    const moved=await host(target.id+'/enter',{...request,confirm:check.conflict.stamp})
    assert.equal(moved.room.count,2)
    assert.equal((await guest(room)).host,true)
    pass('waiting host handed over; passenger left')
    await other.call(target.id+'/enter',request,409)
    assert.equal((await other.call(other.id)).count,1)
    const ask=await other.call(room+'/enter',{invite:f.inviteToken,revision:1})
    assert(ask.conflict.close)
    const again=await other.call(room+'/enter',{invite:f.inviteToken,revision:1,confirm:ask.conflict.stamp})
    assert(again.conflict.close)
    const yes=await other.call(room+'/enter',{invite:f.inviteToken,revision:1,confirm:ask.conflict.stamp,close:true})
    assert.equal(yes.room.count,2)
    pass('full room rollback, last host extra confirmation')
    const ctx=await browser.newContext(),call=(...args)=>api(ctx,local,...args)
    const profile=user('봄')
    await call('/auth/signup',profile)
    const space=(await call('/spaces')).find(s=>s.ready&&s.roomId)
    await call('/rooms/'+space.roomId+'/join',{tabId:randomUUID()})
    await call('/focus-sessions',{targetMinutes:20,timezone:'Asia/Seoul'})
    const st=await call('/me/active-state')
    const dup=await browser.newContext(),remote=(...args)=>api(dup,local,...args)
    await remote('/auth/login',{email:profile.email,password:profile.password})
    const owner=await remote('/me/study-control',{})
    assert(owner.moved)
    await remote('/me/study-control',{generation:owner.generation,take:true,tabId:randomUUID()})
    assert((await call('/me/study-control',{})).moved)
    assert.equal((await remote('/me/active-state')).focus.id,st.focus.id)
    await call('/focus-sessions/'+st.focus.id+'/end',{expectedVersion:st.focus.version},409)
    const probe=await call(room+'/enter',{invite:f.inviteToken,revision:1})
    assert(probe.conflict.slug&&probe.conflict.otherDevice)
    assert.equal((await call('/me/active-state')).focus.id,st.focus.id)
    const accepted=await call(room+'/enter',{invite:f.inviteToken,revision:1,confirm:probe.conflict.stamp})
    assert(accepted.room.mine)
    const stateAfter=await call('/me/active-state')
    assert(!stateAfter.focus&&!stateAfter.membership)
    assert.equal((await call(room+'/enter',{revision:1})).room.count,3)
    pass('device takeover, cafe focus preserved until confirmation, idempotent reentry')
    const race=await create('낮')
    const adults=await Promise.all([1,2].map(async i=>{
      const ctx=await browser.newContext(),action=(...args)=>api(ctx,local,...args)
      await action('/auth/signup',user('별'+i))
      await action('/focus-sessions',{targetMinutes:20,timezone:'Asia/Seoul'})
      const body={invite:race.flight.inviteToken,revision:1}
      const ask=await action(race.id+'/enter',body)
      return async()=>{
        const headers={Origin:local,'X-CSRF-TOKEN':(await action('/auth/csrf')).token}
        const res=await ctx.request.post(local+'/api/v1'+race.id+'/enter',{headers,data:{...body,confirm:ask.conflict.stamp}})
        assert.equal(!!(await action('/me/active-state')).focus,res.status()!==200)
        return res.status()
      }
    }))
    assert.deepEqual((await Promise.all(adults.map(go=>go()))).sort(),[200,409])
    pass('two concurrent admissions to one vacancy; loser kept focus')
    const localUser=await browser.newContext(),solo=(...args)=>api(localUser,local,...args)
    await solo('/auth/signup',user('유리'))
    const draft=await solo('/trip-drafts',{routeId:r.id,routeVersion:r.routeVersion})
    const d='/trip-drafts/'+draft.id
    const updated=await localUser.request.put(local+'/api/v1'+d+'/seat',{
      headers:{'X-CSRF-TOKEN':(await solo('/auth/csrf')).token,'Idempotency-Key':randomUUID()},
      data:{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'}})
    assert(updated.ok())
    const ticket=await solo(d+'/ticket',{expectedVersion:(await updated.json()).version})
    const trip=await solo(d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})
    await new Promise(r=>setTimeout(r,1550))
    const focus=(await solo('/me/active-state')).focus
    const paused=await solo('/focus-sessions/'+focus.id+'/pause',{expectedVersion:focus.version})
    await new Promise(r=>setTimeout(r,1300))
    const destination=await create('나무')
    const resolved=await solo('/study-codes/resolve',{code:destination.flight.joinCode})
    assert.deepEqual(Object.keys(resolved),['id'])
    const go=destination.id+'/enter'
    const pre=await solo(go,{revision:1})
    assert(pre.conflict.flying&&pre.conflict.state==='PAUSED')
    const first=await solo(go,{revision:1,confirm:pre.conflict.stamp})
    assert(first.room.mine)
    assert.equal((await solo(go,{revision:1})).room.count,2)
    const saved=await solo('/journeys/'+trip.id)
    assert.equal(saved.state,'LEFT')
    const passport=await solo('/me/passport?id='+focus.id)
    const diary=(await solo('/me/diary?day='+passport.date)).visits.filter(x=>x.id===focus.id)
    assert.equal(diary.length,1)
    assert.equal(paused.focusedSeconds,passport.focusedSeconds)
    assert.equal(diary[0].focusedSeconds,passport.focusedSeconds)
    assert.equal(Math.floor(saved.focusedMs/1000),passport.focusedSeconds)
    pass('solo paused flight LEFT; unchanged focus in receipt, diary and passport')
    const unacceptable=await browser.newContext(),fail=(...args)=>api(unacceptable,local,...args)
    await fail('/auth/signup',user('눈'))
    for(let i=0;i<6;i++)await fail('/study-codes/resolve',{code:'invalid'},410)
    await fail('/study-codes/resolve',{code:destination.flight.joinCode},429)
    pass('failed exchange throttled')
  }finally{await browser.close();server.closeAllConnections();server.close()}
}
main().catch(e=>{console.error(e.stack.slice(0,460));process.exit(1)})
