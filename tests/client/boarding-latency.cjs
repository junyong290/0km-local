// Sequential isolated check. No personal credentials or synthetic flight clocks.
const {request}=require('playwright-core')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs')
const origin='http://127.0.0.1:18390'
async function run(){
  const ctx=await request.newContext({baseURL:origin})
  let csrf
  async function call(method,url,data){
    const res=await ctx.fetch('/api/v1'+url,{method,data,headers:{
      Origin:origin,'Idempotency-Key':randomUUID(),...(csrf?{'X-CSRF-TOKEN':csrf}:{})
    }})
    assert.equal(res.status(),200,url+' '+res.status())
    return res.json()
  }
  try {
    csrf=(await call('GET','/auth/csrf')).token
    await call('POST','/auth/signup',{email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:'측정'+randomUUID().slice(0,7)})
    csrf=(await call('GET','/auth/csrf')).token
    const route=(await call('GET','/routes'))[0]
    const draft=await call('POST','/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
    const path='/trip-drafts/'+draft.id
    const seat=await call('PUT',path+'/seat',{expectedVersion:draft.version,confirmedSeatId:'01A',layoutVersion:'6.0.0'})
    const ticket=await call('POST',path+'/ticket',{expectedVersion:seat.version})
    const data={expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25}
    const t=performance.now()
    const trip=await call('POST',path+'/board-and-start',data)
    const ms=performance.now()-t
    assert.equal(trip.phase,'DEPARTURE')
    const replay=await call('POST',path+'/board-and-start',data)
    const stable=({serverNow,...rest})=>rest
    assert.deepEqual(stable(trip),stable(replay))
    assert.equal((await call('GET','/me/active-state')).focus.id,trip.focusId)
    return Math.round(ms*10)/10
  } finally {await ctx.dispose()}
}
;(async()=>{
  const samples=[]
  for(let i=0;i<7;i++)samples.push(await run())
  fs.writeFileSync(process.argv[2],JSON.stringify(samples))
  console.log(samples)
})().catch(e=>{console.error(e);process.exitCode=1})
