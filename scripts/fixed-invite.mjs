// Opt-in only. Funnel configuration is deliberately separate from this worker.
import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {gateway} from './invite-gateway.mjs'
const dir=fileURLToPath(new URL('../server/.runtime/studio/',import.meta.url))
const config=dir+'fixed-invite.txt',lease=dir+'invite-origin.properties'
const valid=/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/
const current=()=>fs.existsSync(config)?fs.readFileSync(config,'utf8').trim():''
function log(msg){fs.appendFileSync(dir+'fixed-invite.log',new Date().toISOString()+' '+msg+'\n')}
const mode=process.argv[2]
if(mode==='disable'){
  fs.rmSync(config,{force:true})
  console.log('Local opt-in removed. Turn off the dedicated Funnel mapping too: tailscale funnel --https=443 off')
  process.exit()
}
if(mode==='address'||mode==='enable'){
  const status=JSON.parse(execFileSync('tailscale.exe',['status','--json'],{windowsHide:true,encoding:'utf8'}))
  const origin='https://'+status.Self.DNSName.replace(/\.$/,'')
  if(status.BackendState!=='Running'||!valid.test(origin))throw Error('Sign in to Tailscale first')
  console.log('Web domain and JS SDK domain: '+origin+'\nREST callback: '+origin+'/api/v1/auth/kakao/callback')
  if(mode==='address')process.exit()
  if(process.argv[3]!=='--allow-public-invitations'||process.argv[4]!==origin)throw Error('Explicit approval for this exact address required')
  if(fs.existsSync(dir+'invite-tunnel.pid'))throw Error('Stop the temporary tunnel before switching')
  fs.writeFileSync(config,origin+'\n',{flag:'wx'})
  console.log('Open Start-0km.cmd. Verify fixed-invite.log after configuring the dedicated Funnel.')
  process.exit()
}
const origin=current()
if(mode!=='serve'||!valid.test(origin))throw Error('No approved fixed address')
const proof=randomBytes(32).toString('hex')
const server=gateway({origin,proof})
server.listen(18440,'127.0.0.1')
await once(server,'listening')
log('Loopback gateway ready. Checking '+origin)
let last=''
async function renew(){
  // Verify in parallel. A slow first TLS handshake must not consume the
  // local health budget. A failed probe never extends the previous lease.
  await Promise.all([
    fetch('http://127.0.0.1:18387/api/v1/health',{redirect:'error',signal:AbortSignal.timeout(4500)})
      .then(async r=>{if(!r.ok||(await r.json()).database!=='zkm_v5_studio')throw Error('API')}),
    fetch(origin+'/invite-probe',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9500)})
      .then(async r=>{if(!r.ok||await r.text()!==proof)throw Error('HTTPS')})
  ])
  if(current()!==origin)return
  const tmp=lease+'.fixed.tmp'
  fs.writeFileSync(tmp,'ZKM_STUDY_PUBLIC_ORIGIN='+origin+'\nexpires='+(Date.now()+29000)+'\n')
  fs.renameSync(tmp,lease)
}
while(current()===origin){
  let status='HTTPS and API verified'
  try{await renew()}catch(e){status='Not ready, retrying. Check API, DNS, Funnel and port 18440. '+(e.code||e.cause?.code||e.name)}
  if(status!==last){log(status);last=status}
  await sleep(status==='HTTPS and API verified'?5000:1500)
}
log('Disabled. Last lease expires within 29 seconds.')
process.exit()
