// Read-only rehearsal. Checks the already configured origin, never starts a tunnel.
import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
const runtime=new URL('../server/.runtime/studio/',import.meta.url)
const read=name=>readFile(new URL(name,runtime),'utf8').then(v=>v.trim())
const origin=await read('fixed-invite.txt')
assert(/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(origin),'Check fixed-invite.txt')
async function request(base,route,status){
  const response=await fetch(base+route,{redirect:'manual',signal:AbortSignal.timeout(16000)})
  assert.equal(response.status,status,route+' HTTP '+response.status)
  console.log(route,response.status)
  return response
}
for(const port of [18387,18388]){
  const health=await (await request('http://127.0.0.1:'+port,'/api/v1/health',200)).json()
  assert.equal(health.status,'UP')
  assert.equal(health.database,'zkm_v5_studio')
}
assert.equal(await (await request(origin,'/invite-health',200)).text(),'0km invite')
const entry=await request(origin,'/join',200)
assert.match(await entry.text(),/name="code"/)
const active=await read('beta-pass.json').then(v=>JSON.parse(v).enabled,()=>false)
const gate=await request(origin,'/',active?200:403)
if(active)assert.match(await gate.text(),/name="beta"/)
for(const path of ['/beta-media/home/intro-flight.mp4','/api/v1/me','/api/v1/study-invites/entry','/media/departure.mp4']){
  await (await request(origin,path,403)).body?.cancel()
}
const lease=await read('invite-origin.properties')
assert(lease.includes('ZKM_STUDY_PUBLIC_ORIGIN='+origin+'\n')&&Number(/expires=(\d+)/.exec(lease)?.[1])>Date.now(),'Check fixed-invite.log')
console.log('Verified invitation entry on this device',origin+'/join')
