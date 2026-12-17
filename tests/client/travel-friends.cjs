// Exercise only the isolated Start-Studio.ps1 -Check server, never the personal DB.
const {request}=require('playwright-core'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const base='http://127.0.0.1:18389'
async function client(ctx,name){
 const q=ctx.request||ctx
 async function api(path,body,method=body?'POST':'GET',expect=200,key=randomUUID()){
  const url=base+'/api/v1',token=method==='GET'?'':(await (await q.get(url+'/auth/csrf')).json()).token
  let r=await q.fetch(url+path,{method,data:body,headers:{'X-CSRF-TOKEN':token,'Idempotency-Key':key},timeout:90000})
  if(r.status()!==expect)throw Error(path+' '+r.status()+' '+(await r.text()).slice(0,180))
  return r.json()
 }
 let email=randomUUID()+'@example.invalid',password=randomUUID()+'a5!', me=await api('/auth/signup',{nickname:name+randomUUID().slice(0,4),email,password})
 return Object.assign(api,{me,email,password})
}
async function create(a,capacity=4){
 const route=(await a('/routes')).find(x=>x.arrivalAirport==='CJU')
 const local=new Date(Math.ceil((Date.now()+1800000)/300000)*300000).toISOString().slice(0,16)
 return '/study-flights/'+(await a('/study-flights',{local,zone:'UTC',name:'제주행 아침 공부',routeId:route.id,routeVersion:route.routeVersion,capacity})).id
}

;(async()=>{
const ca=await request.newContext(),cb=await request.newContext(),cc=await request.newContext()
try{
const a=await client(ca,'별'),b=await client(cb,'달'),c=await client(cc,'해')
let A=a.me.id,B=b.me.id,f='/me/friends',o='/me/offers',n='/me/notices'
const post=await a('/posts',{title:'공부',body:'오늘의 기록',category:'FREE'})
await b('/posts/'+post.id+'/heart',{liked:true})
await b('/posts/'+post.id+'/heart',{liked:true})
await b('/posts/'+post.id+'/comments',{body:'좋아요'})
assert.equal((await a(n)).unread,2);console.log('post heart comment OK', (await a('/posts?popular=true')).length)
await a(f,{id:A,action:'request'},'POST',422)
const results=await Promise.allSettled([a(f,{id:B,action:'request'}),b(f,{id:A,action:'request'})])
console.log(results.map(x=>x.status));assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
let u=results[0].status==='fulfilled'?b:a,v=u===a?b:a,r=(await u(f))[0]
assert.equal(r.relation,'RECEIVED')
const reply={id:v.me.id,action:'accept',requestId:r.requestId}
await c(f,reply,'POST',409);await u(f,reply);await u(f,reply,'POST',403)
assert.equal((await v(f))[0].relation,'FRIEND')
console.log('simultaneous, authority and repeat OK')
const room=await create(a),id=room.split('/').at(-1),body={id,mode:'FLIGHT',friends:[B]}
await b(room,null,'GET',410)
await a(o,body);await a(o,body,'POST',409)
let invite=(await b(n)).items.find(x=>x.kind==='FLIGHT')
assert.equal(invite.trip.count,1)
let token='direct-'+invite.target
await c(room+'?invite='+token,null,'GET',403)
await b(n+'/read',{through:(await b(n)).latest})
assert.equal((await b(n)).unread,0)
const accept={invite:token,revision:1}
await b(room+'/enter',accept);await b(room+'/enter',accept)
assert.equal((await a(room)).count,2)
assert.equal((await a(n)).items.filter(i=>i.kind==='JOIN').length,1)
console.log('offer accepted only once 2/4 OK')
let r2=await create(a,2)
await a('/community/listings',{id:r2.split('/').at(-1),mode:'FLIGHT',title:'아침 공부',intro:'제주로',publish:true})
let row=(await c('/community/listings')).find(x=>x.target===r2.split('/').at(-1))
let result=await c(r2+'/enter',{invite:'listing-'+row.id,revision:1})
assert.equal(result.room.count,2)
assert.equal((await a(r2)).messages.length,1)
assert.equal((await a(n)).items.filter(x=>x.kind==='FULL').length,1)
assert.equal((await a('/community/listings')).find(x=>x.id===row.id).trip.status,'FULL')
await b(r2+'/enter',{invite:'listing-'+row.id,revision:1},'POST',409)
await a('/community/listings/'+row.id,null,'DELETE')
assert.equal((await a(r2)).count,2)
await a(r2+'/cancel',{revision:(await a(r2)).revision})
assert.equal((await c(n)).items.filter(x=>x.kind==='CANCEL').length,1)
console.log('full listing, remove without losing room, cancellation OK')
const C=c.me.id
await a(f,{id:C,action:'request'})
await a(f,{id:C,action:'cancel',requestId:(await a(f+'/'+C)).requestId})
assert.equal((await c(f+'/'+A)).relation,'NONE')
await b(f,{id:C,action:'request'})
await c(f,{id:B,action:'decline',requestId:(await c(f+'/'+B)).requestId})
await b(f,{id:C,action:'request'},'POST',429)
assert.equal((await b(f+'/'+C)).relation,'NONE')
await a(f,{id:B,action:'request'},'POST',409)
console.log('cancel, decline, throttle OK')
const third=await create(b)
await b(o,{id:third.split('/').at(-1),mode:'FLIGHT',friends:[A]})
const pending=(await a(n)).items.find(i=>i.kind==='FLIGHT')
await b(f,{id:A,action:'remove',requestId:(await b(f+'/'+A)).requestId})
assert.equal((await a(n)).items.find(i=>i.id===pending.id).offerState,'REVOKED')
await a(third+'?invite=direct-'+pending.target,null,'GET',403)
console.log('remove revokes pending invitation OK')
await b(f,{id:A,action:'block'});await a(f,{id:B,action:'request'},'POST',403)
await b(f,{id:A,action:'unblock'});assert.equal((await a(f+'/'+B)).relation,'NONE')
console.log('block + unblock OK')
}finally{for(const q of [ca,cb,cc])await q.dispose()}
})()
