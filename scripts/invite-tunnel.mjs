import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {fileURLToPath} from 'node:url'
import {gateway} from './invite-gateway.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const runtime=path.join(root,'server/.runtime'),state=path.join(runtime,'studio')
const file=name=>path.join(state,name)
const lock=file('invite-tunnel.pid'),stop=file('invite-tunnel.stop'),lease=file('invite-origin.properties')
if(process.argv[2]==='stop'){
  if(fs.existsSync(lock))fs.writeFileSync(stop,fs.readFileSync(lock))
  console.log('Stop requested. Check invite-tunnel.log.')
  process.exit(0)
}
if(process.argv[2]!=='--publish-for-6h')throw Error('Explicit publication consent required')
if(fs.existsSync(file('fixed-invite.txt')))throw Error('Fixed gateway configured')
if(!fs.existsSync(path.join(root,'client/dist/index.html')))throw Error('Build client first')
if(!(await fetch('http://127.0.0.1:18387/api/v1/auth/csrf')).ok)throw Error('Start 0km first')
if(fs.existsSync(lock)){
  const pid=Number(fs.readFileSync(lock,'utf8'))
  let alive=true
  try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')alive=false}
  if(alive)throw Error('Already started. See invite-tunnel.log')
  fs.unlinkSync(lock)
}
fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
const log=line=>{
  fs.appendFileSync(file('invite-tunnel.log'),new Date().toISOString()+' '+line+'\n')
  console.log(line)
}
let child,service,origin,healthy=0,closing=false
const started=Date.now()
function end(reason){
  if(closing)return
  closing=true
  service=null
  if(child?.exitCode===null)child.kill()
  fs.rmSync(lease,{force:true})
  fs.rmSync(lock,{force:true})
  log('Stopped: '+reason)
  process.exit(reason==='requested'||reason==='expired'?0:1)
}
process.on('uncaughtException',e=>end(e.code||'runtime error'))
process.on('SIGINT',()=>end('requested'))
process.on('SIGTERM',()=>end('requested'))
// Bind a fresh loopback port before launching the connector. Fail closed until
// the official process provides the exact host. Never forward to Vite or MySQL.
const edge=http.createServer((req,res)=>{
  if(!service){res.writeHead(503);return res.end()}
  service.emit('request',req,res)
})
edge.on('upgrade',(...args)=>service?service.emit('upgrade',...args):args[1].destroy())
await new Promise(resolve=>edge.listen(0,'127.0.0.1',resolve))
const target='http://127.0.0.1:'+edge.address().port
child=spawn(path.join(runtime,'cloudflared.exe'),['tunnel','--no-autoupdate','--protocol','http2','--url',target],{windowsHide:true,stdio:['ignore','pipe','pipe']})
child.on('exit',code=>end('connector exit '+code))
log('Starting 6-hour invitation trial. Connector PID '+child.pid)
let buffer=''
function output(data){
  buffer=(buffer+data).slice(-8192)
  if(!origin){
    const m=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s)/)
    if(m){
      origin=m[0]
      service=gateway({origin})
      log('Register this exact Kakao web domain: '+origin)
      log('Expires by '+new Date(started+21600000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST')
    }
  }
  // Drop request logs, credentials and URLs. Keep only actionable transport errors.
  if(/failed to request quick tunnel|error parsing quick tunnel|failed to connect to edge|failed to dial|Unable to reach/.test(String(data)))
    log('Connector network failure. Check outbound HTTPS, DNS and TCP 7844.')
}
child.stdout.on('data',output);child.stderr.on('data',output)
let checking=false
async function probe(){
  if(!origin||checking)return
  checking=true
  try{
    const r=await fetch(origin+'/invite-health',{redirect:'error',signal:AbortSignal.timeout(7500)})
    if(r.ok && await r.text()==='0km invite'){
      if(!healthy)log('HTTPS verified. Sharing origin enabled.')
      healthy=Date.now()
    }
  }catch{}finally{checking=false}
}
setInterval(probe,10000)
setInterval(()=>{
  const now=Date.now()
  if(fs.existsSync(stop)&&fs.readFileSync(stop,'utf8')===String(process.pid))return end('requested')
  if(now-started>=21600000)return end('expired')
  if(now-(healthy||started)>180000)return end('public HTTPS unavailable')
  if(healthy && now-healthy<30000){
    // This lease has the same semantics as the permanent environment variable.
    // The running API reads it per response, including after URL changes.
    process.env.ZKM_STUDY_PUBLIC_ORIGIN=origin
    try{
      fs.writeFileSync(lease+'.tmp','ZKM_STUDY_PUBLIC_ORIGIN='+origin+'\nexpires='+(now+15000)+'\n')
      fs.renameSync(lease+'.tmp',lease)
    }catch(e){log('Lease renewal will retry: '+e.code)}
  }
},3000)
