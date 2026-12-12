// Local Cloudflare D1 binding with a transport stub. No external model connection.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {serve} from './worker.mjs'
const {getPlatformProxy}=createRequire(import.meta.url)('wrangler')
const schema=readFileSync(new URL('schema.sql',import.meta.url),'utf8')
test('D1 atomic admission, idempotence, session isolation and cap enforcement',async t=>{
 const mf=await getPlatformProxy({configPath:'mate/service/wrangler.test.jsonc',persist:false})
 t.after(()=>mf.dispose())
 const DB=mf.env.DB
 for(const sql of schema.trim().split(/;\s*(?=CREATE|INSERT OR IGNORE)/))await DB.prepare(sql).run()
 const opts={DB,FREE_AI_ENABLED:'yes',PARALLEL:2}
 const issue=async()=>{
   const code=randomBytes(32).toString('base64url')
   await DB.prepare('INSERT INTO invites VALUES (?,?)').bind(createHash('sha256').update(code).digest('hex'),Date.now()+800000).run()
   return code
 }
 const a=await issue(),b=await issue()
 let hits=0
 const answer=async(url,options)=>{
   hits++
   assert.equal(url,'@cf/meta/llama-3.1-8b-instruct-fp8-fast')
   assert.equal(options.response_format.type,'json_schema')
   return {response:{f0:'주소'},usage:{prompt_tokens:100,completion_tokens:20}}
 }
 const call=async(token,id=1,extra={},settings={},fn=answer)=>{
   const body=JSON.stringify({pages:1,bytes:50000,fields:[{id:1,kind:'표',label:'거주지',near:['이름'],ref:'0'.repeat(16)}],...extra})
   const request=new Request('https://example.org/mate-ai/v1/'+(id?'jobs/'+String(id).padStart(64,'0'):'session'),{
    method:id?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))},body:id?body:undefined})
   const result=await serve(request,{...opts,...settings,AI:{run:fn}})
   return {status:result.status,...await result.json()}
 }
 assert.equal((await call(a,0)).left,3)
 assert.equal((await call('x',0)).status,401)
 assert.equal((await call(a,0,{},{FREE_AI_ENABLED:''})).status,503)
 for(const bad of [{pages:4},{bytes:10485761}])assert.equal((await call(a,1,bad)).status,413)
 const together=await Promise.all(Array.from({length:8},()=>call(a)))
 console.log('race states',together.map(r=>r.state||r.status))
 assert.equal(hits,1)
 assert.equal((await call(a)).state,'done')
 assert.equal((await call(a,1,{bytes:11})).status,409)
 assert.equal((await call(b,0)).left,3)
 assert.equal((await call(b,1,{},{DAILY_JOBS:1})).status,429)
 assert.equal((await call(b,1,{},{INPUT_TOKENS:1000})).status,413)
 let release,ready
 const hold=new Promise(resolve=>release=resolve),begun=new Promise(resolve=>ready=resolve)
 const slow=call(a,2,{}, {},async()=>{ready();await hold;throw Error('timeout')})
 await begun
 assert.equal((await call(b,1,{},{PARALLEL:1})).status,429)
 assert.equal((await call(a,2)).state,'running')
 release();assert.equal((await slow).state,'unknown')
 assert.equal((await call(a,2)).state,'unknown')
 assert.equal((await call(a,3)).left,0)
 assert.equal((await call(a,4)).status,429)
 const reserved=async()=>Number((await DB.prepare("SELECT reserved FROM ledger").first()).reserved)
 const before=await reserved()
 const charge=Math.ceil((100*4119+20*34868)/1000)
 const reserve=Math.ceil((12000*4119+150*34868)/1000)
 assert.equal(before,reserve+charge*2)
 const race=await Promise.all([1,2,3,4].map(i=>call(b,i,{}, {DAILY_NEURONS:Math.ceil((before+reserve)/1000)})))
 assert.equal(race.filter(r=>r.state==='done').length,1)
 assert.equal(await reserved(),before+charge)
 assert.equal(hits,3)
 const c=await issue()
 assert.equal((await call(c,1,{}, {},async()=>{throw new Error('429 Neuron quota exceeded')})).state,'unknown')
 assert.equal((await call(c,2)).status,429)
 assert.equal((await call(a,1)).state,'done')
 assert.equal(hits,3)
 await DB.prepare('UPDATE pauses SET day=0').run()
 await DB.prepare('UPDATE jobs SET created=0').run()
 assert.equal((await call(c,2,{},{DAILY_NEURONS:55})).state,'done')
 assert.equal((await call(a,4)).status,429)
 const scheduled=await issue()
 const hash=createHash('sha256').update(scheduled).digest('hex')
 const update=sql=>DB.prepare(sql).bind(hash).run()
 await DB.prepare("INSERT INTO invite_rules(uid,batch,ordinal,starts,max_uses) VALUES (?,'demo',1,?,1)").bind(hash,Date.now()+60000).run()
 assert.equal((await call(scheduled,0)).status,425)
 assert.equal((await call(scheduled)).status,425)
 await update('UPDATE invite_rules SET starts=0 WHERE uid=?')
 assert.equal((await call(scheduled,0)).left,1)
 assert.equal((await call(scheduled)).state,'done')
 assert.equal((await call(scheduled,2)).status,429)
 assert.equal((await call(scheduled)).left,0)
 await update('UPDATE invite_rules SET revoked=1 WHERE uid=?')
 assert.equal((await call(scheduled,0)).status,401)
 assert.equal((await call(scheduled)).status,401)
 await update('UPDATE invites SET expires=0 WHERE uid=?')
 assert.equal((await call(scheduled,0)).status,401)
 console.log('PASS scheduled start, per-invite lower limit, revocation and replay')
 console.log('PASS concurrent attempts',together.length,'one call per job, one final budget reservation, unknown retains full cost')
})
