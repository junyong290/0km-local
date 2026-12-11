// Empty Chrome profile. Never print provider URLs, credentials or page contents.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
 const chrome=await chromium.launch({channel:'chrome',headless:false})
 try{
  const p=await chrome.newPage({viewport:{width:1366,height:900}})
  await p.goto('http://127.0.0.1:18388/#/auth',{timeout:90000})
  const button=p.getByRole('button',{name:'카카오로 로그인'})
  await button.waitFor();await p.waitForFunction(()=>!document.querySelector('.kakao')?.disabled)
  await p.waitForTimeout(700)
  await p.screenshot({path:'../access-sky/login-enabled.png',fullPage:true})
  const request=p.waitForRequest(r=>new URL(r.url()).origin==='https://kauth.kakao.com')
  await button.click()
  const url=new URL((await request).url())
  assert.equal(url.pathname,'/oauth/authorize')
  assert.equal(url.searchParams.get('redirect_uri'),'http://127.0.0.1:18388/api/v1/auth/kakao/callback')
  assert(/^[a-f0-9]{64}$/.test(url.searchParams.get('state')))
  assert(!url.searchParams.has('client_secret'))
  console.log('Official authorization request, callback, state and secret exclusion verified')
  await p.waitForTimeout(3000)
  const hostname=new URL(p.url()).hostname
  const code=(await p.locator('body').innerText()).match(/KOE[0-9]+/g)||[]
  console.log({hostname,code,loginInput:await p.locator('input[type=password]').count()})
  if(code.length||hostname!=='accounts.kakao.com')process.exitCode=2
 }finally{await chrome.close()}
})().catch(e=>{console.error('Authorization check stopped',e.name);process.exitCode=1})
