// No DNS lookup, publication, credentials or personal API. Check the pinned
// host boundary on a random loopback port, including a simulated restart.
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
;(async()=>{
 const {gateway}=await import('../../scripts/invite-gateway.mjs')
 const host='invite.example.org',origin='https://'+host
 for(const bad of ['http://'+host,origin+'/extra','https://localhost','https://'+host+'.example.org'])
   assert.throws(()=>gateway({origin:bad,proof:'x'}))
 for(const proof of ['first-instance','second-instance']){
   const server=gateway({origin,proof});server.listen(0,'127.0.0.1');await once(server,'listening')
   const request=(path,headers={})=>new Promise((resolve,reject)=>{
     http.get({host:'127.0.0.1',port:server.address().port,path,headers:{Host:host,...headers}},r=>{
       let body='';r.on('data',c=>body+=c);r.on('end',()=>resolve({status:r.statusCode,body,location:r.headers.location}))
     }).on('error',reject)
   })
   try{
     assert.equal((await request('/invite-probe')).body,proof)
     assert.equal((await request('/invite-probe',{Host:'invite.example.org'})).status,403)
     assert.equal((await request('/invite-probe',{Origin:'https://other.invalid'})).status,403)
     for(const path of ['/','/.env.local','/api/v1/admin','/api/v1/me','/api/v1/auth/kakao/callback','/media/cruise.mp4'])
       assert.equal((await request(path)).status,403)
     const cookie='__Host-0km-invite='+'a'.repeat(64)
     assert.equal((await request('/',{cookie})).status,403)
     const resume=await request('/',{cookie:cookie+'; __Host-0km-remember='+'b'.repeat(64)})
     assert.equal(resume.status,303);assert.equal(resume.location,'/api/v1/study-invites/'+'a'.repeat(64))
   }finally{server.close()}
 }
 console.log('PASS loopback only: same pinned host after restart, new proof, forbidden routes, revalidation redirect')
})().catch(e=>{console.error(e);process.exitCode=1})
