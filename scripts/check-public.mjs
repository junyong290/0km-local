// Read-only. Use environment variables so invitation tokens stay out of shell history.
import assert from 'node:assert/strict'
const origin=process.env.ZKM_STUDY_PUBLIC_ORIGIN
async function check(){
 const u=new URL(origin)
 assert(u.protocol==='https:'&&u.origin===origin&&u.hostname.includes('.')&&!/^(127\.|localhost)/.test(u.hostname))
 const get=async(path,type)=>{
   const res=await fetch(new URL(path,u),{redirect:'error',signal:AbortSignal.timeout(10000)})
   assert(res.ok && res.headers.get('content-type')?.includes(type))
   return res
 }
 await get('/','text/html')
 await get('/api/v1/health','json')
 await get('/api/v1/auth/csrf','json')
 console.log('HTTPS, API, CSRF endpoints responded')
 const token=process.env.STUDIO_PROBE_INVITE
 if(token){
   assert(/^[a-f0-9]{64}$/.test(token))
   const page=await (await get('/api/v1/study-invites/'+token,'text/html')).text()
   assert(page.includes('property="og:url" content="'+origin+'/api/v1/study-invites/'+token+'"'))
   assert(page.includes('/#/study-flights/')&&page.includes('?invite='+token))
   const image=new URL(page.match(/property="og:image" content="([^"]+)"/)[1])
   assert.equal(image.origin,origin)
   await get(image,'image/png')
   console.log('Invitation and card image responded. No membership was created.')
 }else console.log('Invite check skipped. Set STUDIO_PROBE_INVITE to a temporary valid token.')
 console.log('Check authenticated WebSocket, delivery and acceptance separately in two browsers.')
}
check().catch(()=>{console.error('Public preflight failed. Check DNS, TLS, proxy routes, approved origin and invitation expiry.');process.exitCode=1})
