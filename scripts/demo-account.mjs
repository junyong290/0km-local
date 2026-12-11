// Disposable accounts only. Display credentials once in the local launcher.
import {randomUUID} from 'node:crypto'
const origin='http://127.0.0.1:18390'
async function create(label){
  const csrf=await fetch(origin+'/api/v1/auth/csrf',{redirect:'error'})
  if(!csrf.ok)throw Error('Check CSRF unavailable')
  const cookie=csrf.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
  if(!cookie.includes('STUDIO_CHECK_SID='))throw Error('Wrong server. Expected isolated check session.')
  const email='demo-'+randomUUID().slice(0,10)+'@example.invalid',password=randomUUID()
  const r=await fetch(origin+'/api/v1/auth/signup',{method:'POST',redirect:'error',
    headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-CSRF-TOKEN':(await csrf.json()).token,'Idempotency-Key':randomUUID()},
    body:JSON.stringify({email,password,nickname:label+randomUUID().slice(0,5)})})
  if(!r.ok)throw Error('Check signup failed '+r.status)
  console.log(label,email,password)
}
console.log('Local demo only. Keep this window private. Use separate Chrome profiles.')
await create('Pilot')
await create('Guest')
