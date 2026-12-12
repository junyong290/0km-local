// Node 22.13+ and a durable SQLite volume. Only the TLS proxy is public.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {pathToFileURL} from 'node:url'
const hash = s => createHash('sha256').update(s).digest('hex')
import {limits,validate,readMatches,plan,settlement,requireThat,number} from './contract.mjs'
export function createGateway(file, env=process.env, transport=fetch) {
  const db=new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000; PRAGMA synchronous=FULL;')
  db.exec('CREATE TABLE IF NOT EXISTS invites(uid TEXT PRIMARY KEY, expires INTEGER);'+
    'CREATE TABLE IF NOT EXISTS jobs(uid TEXT,job TEXT,digest TEXT,state TEXT,charge INTEGER,created INTEGER,elapsed INTEGER,prompt INTEGER,completion INTEGER,result TEXT,PRIMARY KEY(uid,job));')
  const get=(sql,...params)=>db.prepare(sql).get(...params)
  const run=(sql,...params)=>db.prepare(sql).run(...params)
  const lim=limits(env)
  const available=()=>!!env.OPENAI_API_KEY&&env.PROVIDER_HARD_LIMIT_CONFIRMED==='yes'
  const left=uid=>Math.max(0,lim.uses-get('SELECT count(*) n FROM jobs WHERE uid=?',uid).n)
  function issue(){
    const token=randomBytes(32).toString('base64url')
    run('INSERT INTO invites VALUES(?,?)',hash(token),Date.now()+7*86400000)
    return token
  }
  function state(uid,job) {
    const row=get('SELECT state,result,elapsed,prompt,completion,charge FROM jobs WHERE uid=? AND job=?',uid,job)
    requireThat(row,404)
    return {state:row.state,left:left(uid),matches:JSON.parse(row.result||'[]'),ms:row.elapsed,
      input:row.prompt,output:row.completion,microUSD:row.prompt==null?null:row.charge}
  }
  async function submit(uid,job,x){
    validate(x,lim)
    const digest=hash(JSON.stringify(x))
    const {body,reserve}=plan(x.fields,lim)
    const started=Date.now()
    db.exec('BEGIN IMMEDIATE')
    try{
      run("UPDATE jobs SET state='unknown' WHERE state='running' AND created<?",started-90000)
      const old=get('SELECT digest FROM jobs WHERE uid=? AND job=?',uid,job)
      if(old){
        requireThat(old.digest===digest,409)
        const reply=state(uid,job)
        db.exec('COMMIT')
        return reply
      }
      requireThat(available(),503)
      requireThat(left(uid)>0,429)
      requireThat(get('SELECT count(*) n FROM jobs WHERE created>=?',Math.floor(started/86400000)*86400000).n<lim.daily,429)
      requireThat(get('SELECT coalesce(sum(charge),0) total FROM jobs').total+reserve<=lim.budget,429)
      requireThat(get("SELECT count(*) n FROM jobs WHERE state='running'").n<lim.concurrency,409)
      run("INSERT INTO jobs(uid,job,digest,state,charge,created) VALUES(?,?,?,'running',?,?)",uid,job,digest,reserve,started)
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    try{
      // One attempt, no retries even if the peer disconnects. Keep ambiguous charges reserved.
      const resp=await transport('https://api.openai.com/v1/chat/completions',{method:'POST',redirect:'error',body,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.OPENAI_API_KEY},signal:AbortSignal.timeout(lim.timeout)})
      requireThat(resp.ok,502)
      const json=await resp.json()
      const matches=readMatches(json,x.fields)
      const {i,o,charge}=settlement(json,lim)
      run("UPDATE jobs SET state='done',result=?,charge=?,elapsed=?,prompt=?,completion=? WHERE uid=? AND job=?",
        JSON.stringify(matches),charge,Date.now()-started,i,o,uid,job)
    }catch{
      run("UPDATE jobs SET state='unknown',elapsed=? WHERE uid=? AND job=?",Date.now()-started,uid,job)
    }
    return state(uid,job)
  }
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:4096},async(req,res)=>{
    const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
    try{
      const raw=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization||'')
      requireThat(raw,401)
      const uid=hash(raw[1])
      requireThat(get('SELECT expires FROM invites WHERE uid=?',uid)?.expires>Date.now(),401)
      if(req.method==='GET'&&req.url==='/mate-ai/v1/session'){
        requireThat(available(),503)
        return send(200,{pages:lim.pages,bytes:lim.bytes,left:left(uid)})
      }
      const job=/^\/mate-ai\/v1\/jobs\/([a-f0-9]{64})$/.exec(req.url)?.[1]
      requireThat(job,404)
      if(req.method==='GET')return send(200,state(uid,job))
      requireThat(req.method==='POST'&&req.headers['content-type']==='application/json',415)
      requireThat(number(Number(req.headers['content-length']),lim.body),413)
      let size=0,buf=[]
      for await(const b of req){size+=b.length;requireThat(size<=lim.body,413);buf.push(b)}
      const reply=await submit(uid,job,JSON.parse(Buffer.concat(buf)))
      send(reply.state==='running'?202:200,reply)
    }catch(e){send(e.status||400,{error:'not_completed'})}
  })
  return {server,issue,close:()=>db.close(),summary:()=>db.prepare('SELECT state,count(*) jobs,sum(prompt) input,sum(completion) output,sum(charge) reservedOrBilledMicroUSD,avg(elapsed) avgMs FROM jobs GROUP BY state').all()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const path=process.env.MATE_DB
  if(!path||path===':memory:')throw Error('Set a persistent MATE_DB path')
  const gateway=createGateway(path)
  if(process.argv[2]==='invite'){
    const host=process.env.MATE_HOST||''
    if(!/^[a-z0-9.-]+\.[a-z]{2,24}$/.test(host))throw Error('Set MATE_HOST to the public TLS hostname')
    if(!process.stdout.isTTY)throw Error('Issue invitations in a private interactive terminal')
    process.stdout.write(host+'#'+gateway.issue()+'\n')
    gateway.close()
  }else if(process.argv[2]==='usage'){console.table(gateway.summary());gateway.close()}
  else gateway.server.listen(18471,'127.0.0.1')
}
