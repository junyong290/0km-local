// Verify every released model locally without an invite or member session.
const fs=require('node:fs'),assert=require('node:assert/strict'),z=require('node:zlib')
const {createHash}=require('node:crypto'),http=require('node:http')
const sha=b=>createHash('sha256').update(b).digest('hex')
async function get(name,encoding,etag){
 return new Promise((resolve,reject)=>{
   http.get('http://127.0.0.1:18388/models/'+name,{headers:{'Accept-Encoding':encoding,...etag?{'If-None-Match':etag}:{}}},r=>{
     const parts=[]
     r.on('data',b=>parts.push(b)).on('end',()=>resolve({code:r.statusCode,h:r.headers,body:Buffer.concat(parts)})).on('error',reject)
   }).on('error',reject)
 })
}
;(async()=>{
 const result=[]
 for(const name of fs.readdirSync('client/dist/models').filter(n=>/\.(glb|bin)$/.test(n))){
   const src=fs.readFileSync('client/public/models/'+name)
   const file='client/dist/models/'+name
   assert(src.equals(fs.readFileSync(file)),name)
   const packed=fs.readFileSync(file+'.gz')
   assert(z.gunzipSync(packed).equals(src),name)
   assert(fs.statSync(file+'.gz').mtimeMs>=fs.statSync(file).mtimeMs,name+' stale')
   const r=await get(name,'gzip')
   assert.equal(r.code,200,name)
   assert.equal(r.h['content-encoding'],'gzip',name)
   assert(z.gunzipSync(r.body).equals(src),name)
   assert.equal((await get(name,'gzip',r.h.etag)).code,304,name)
   const raw=await get(name,'gzip;q=0')
   assert(!raw.h['content-encoding']&&raw.body.equals(src),name)
   result.push({name,original:src.length,gzip:packed.length,savedPercent:+(100*(1-packed.length/src.length)).toFixed(1),sha256:sha(src)})
 }
 assert(result.some(r=>r.name==='atlas-party.glb'))
 assert(result.some(r=>r.name==='aircraft-cabin-studio.glb'))
 console.log(JSON.stringify(result,null,2))
})().catch(e=>{console.error(e);process.exitCode=1})
