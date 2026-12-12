import {limits,validate,requireThat,number} from './contract.mjs'

import {prepare,classify} from './cloudflare.mjs'

const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('')
const send=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
// The only transition permitting an outbound call is the row returned by the winning INSERT.
// D1 serializes writes. Guard predicates, increment trigger and PK share one SQL statement.
const reserveSQL="INSERT INTO jobs(uid,job,digest,state,charge,created) "+
  "SELECT ?1,?2,?3,'running',?4,?5 WHERE "+
  "EXISTS(SELECT 1 FROM invites WHERE uid=?1 AND expires>?5) "+
  "AND NOT EXISTS (SELECT 1 FROM pauses WHERE day=?8) AND (SELECT COALESCE(SUM(charge),0) FROM jobs WHERE created>=?8)+?4<=?6 "+
  "AND NOT EXISTS (SELECT 1 FROM invite_rules WHERE uid=?1 AND (revoked IS NOT NULL OR starts>?5)) "+
  "AND (SELECT count(*) FROM jobs WHERE uid=?1)<min(?7,COALESCE((SELECT max_uses FROM invite_rules WHERE uid=?1),?7)) "+
  "AND (SELECT count(*) FROM jobs WHERE created>=?8)<?9 "+
  "AND (SELECT count(*) FROM jobs WHERE state='running' AND created>?5-90000)<?10 "+
  "ON CONFLICT(uid,job) DO NOTHING RETURNING job"
export async function serve(request,env){
  try{
    const lim=limits(env)
    const enabled=()=>requireThat(env.FREE_AI_ENABLED==='yes'&&typeof env.AI?.run==='function',503)
    const raw=/^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization')||'')
    requireThat(raw,401)
    const uid=await hash(raw[1])
    const query=(sql,...args)=>env.DB.prepare(sql).bind(...args)
    const account=await query('SELECT expires,starts,max_uses,revoked,(SELECT model FROM test_models WHERE uid=invites.uid) test_model FROM invites LEFT JOIN invite_rules USING(uid) WHERE invites.uid=?',uid).first()
    requireThat(account?.expires>Date.now()&&account.revoked==null,401)
    requireThat((account.starts??0)<=Date.now(),425)
    lim.uses=Math.min(lim.uses,account.max_uses??lim.uses)
    const model=account.test_model||env.AI_MODEL||'llama'
    const daily=Number(env.DAILY_NEURONS??8000)
    requireThat(number(daily,8000),503)
    const left=async()=>Math.max(0,lim.uses-(await query('SELECT COUNT(*) n FROM jobs WHERE uid=?',uid).first()).n)
    const path=new URL(request.url).pathname
    if(path==='/mate-ai/v1/session'&&request.method==='GET'){
      enabled()
      const day=Math.floor(Date.now()/86400000)*86400000
      requireThat(!(await query('SELECT day FROM pauses WHERE day=?',day).first()),429)
      return send(200,{pages:lim.pages,bytes:lim.bytes,left:await left()})
    }
    const job=/^\/mate-ai\/v1\/jobs\/([0-9a-f]{64})$/.exec(path)?.[1]
    requireThat(job,404)
    const lookup=()=>query("SELECT * FROM jobs WHERE uid=? AND job=?",uid,job).first()
    async function reply(row){
      requireThat(row,404)
      const state=row.state==='running'&&Date.now()-row.created>90000?'unknown':row.state
      return send(state==='running'?202:200,{state,left:await left(),matches:JSON.parse(row.result||'[]'),
        ms:row.elapsed,input:row.prompt,output:row.completion,milliNeurons:row.charge,reservationOnly:row.prompt==null})
    }
    if(request.method==='GET')return await reply(await lookup())
    requireThat(request.method==='POST'&&request.headers.get('Content-Type')==='application/json',415)
    const length=Number(request.headers.get('Content-Length'))
    requireThat(number(length,lim.body),413)
    const buf=await request.arrayBuffer()
    requireThat(buf.byteLength===length,413)
    let x
    try{x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf))}catch{requireThat(false)}
    validate(x,lim)
    const digest=await hash(JSON.stringify(x))
    const old=await lookup()
    if(old){requireThat(old.digest===digest,409);return await reply(old)}
    enabled()
    const plan=prepare(x.fields,lim,model)
    const {reserve}=plan
    const start=Date.now()
    const result=await query(reserveSQL,uid,job,digest,reserve,start,daily*1000,lim.uses,
      Math.floor(start/86400000)*86400000,lim.daily,lim.concurrency).first()
    if(!result || result.job!==job){
      const existing=await lookup()
      requireThat(existing,429)
      requireThat(existing.digest===digest,409)
      return await reply(existing)
    }
    try{
      const {matches:valid,i,o,charge}=await classify(env.AI,model,x.fields,plan,lim)
      requireThat(charge<=reserve,502)
      await query("UPDATE jobs SET state='done',charge=?,elapsed=?,prompt=?,completion=?,result=? WHERE uid=? AND job=? AND state='running'",
        charge,Date.now()-start,i,o,JSON.stringify(valid),uid,job).run()
    }catch(e){
      // Retain the full reservation on inconclusive outcomes. Never retry or send to another provider.
      if(/neuron|quota|exceed|rate limit|429|4006|daily limit/i.test(String(e?.message))){
        await query('INSERT OR IGNORE INTO pauses(day) VALUES (?)',Math.floor(Date.now()/86400000)*86400000).run()
      }
      await query("UPDATE jobs SET state='unknown',elapsed=? WHERE uid=? AND job=? AND state='running'",Date.now()-start,uid,job).run()
    }
    return await reply(await lookup())
  }catch(e){return send([400,401,404,409,413,415,425,429,503].includes(e.status)?e.status:503,{error:'not_completed'})}
}
export default {fetch(request,env){return serve(request,env)}}
