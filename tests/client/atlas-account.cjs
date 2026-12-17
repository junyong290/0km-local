// Only for the disposable Start-Studio.ps1 -Check environment.
// No outbound sharing. Synthetic emails and invite credentials never enter evidence.
const {chromium}=require('playwright-core')
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const origin='http://127.0.0.1:18390'
const out=path.resolve(process.argv[2] || '../shared-flight-review')
fs.mkdirSync(out,{recursive:true})
const checks=[]
const save=step=>{checks.push(step);console.log(step);fs.writeFileSync(path.join(out,'account-checks.json'),JSON.stringify(checks,null,2))}
const user=prefix=>({email:'atlas-'+crypto.randomUUID()+'@example.invalid',nickname:prefix+crypto.randomBytes(2).toString('hex'),password:crypto.randomUUID()})
async function api(c,route,data) {
 const headers={'Idempotency-Key':crypto.randomUUID()}
 if(data) headers['X-CSRF-TOKEN']=(await (await c.request.get(origin+'/api/v1/auth/csrf')).json()).token
 const r=await c.request.fetch(origin+'/api/v1'+route,{headers,method:data?'POST':'GET',data})
 if(!r.ok()) throw Error('API '+r.status()+' '+route.split('/').slice(0,2).join('/'))
 return r.status()===204?null:r.json()
}
async function shot(p,name) {
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+name)
 await p.screenshot({path:path.join(out,name+'.png'),fullPage:true,mask:[p.locator('.identity p,input[type=email],input[type=password],.sf-share img,.sf-share input')],maskColor:'#24594d'})
}
async function login(p,account) {
 await p.locator('input[type=email]').fill(account.email)
 await p.locator('input[type=password]').fill(account.password)
 await p.locator('form button.btn.dark').click()
}
async function snapshot(p) {
 const html=await p.evaluate(()=>{
   const root=document.querySelector('#app').cloneNode(true)
   root.querySelectorAll('script,img,video,canvas,.skip,.study-alerts').forEach(e=>e.remove())
   root.querySelector('.identity p').textContent='회원 이메일'
   root.querySelectorAll('[href]').forEach(e=>e.removeAttribute('href'))
   const name=root.querySelector('.identity h2').textContent
   root.querySelector('.identity h2').textContent='하늘'
   root.querySelectorAll('input').forEach(e=>{e.removeAttribute('value');if(e.hasAttribute('minlength'))e.setAttribute('value','하늘')})
   const css=Array.from(document.styleSheets).flatMap(s=>Array.from(s.cssRules).map(r=>r.cssText)).join('\n').replace(/url\((["']?)\//g,'url($1http://127.0.0.1:18388/')
   return ('<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>0km · 마이페이지</title><style>'+css+
    'body{width:1360px;margin:0}*,*:after,*:before{animation:none!important;transition:none!important}.topbar{position:absolute!important;width:1360px}</style></head><body>'+root.outerHTML+'</body></html>').replaceAll(name,'하늘').replace(/[\w.+-]+@example\.invalid/gi,'회원 이메일')
 })
 assert(!/example\.invalid|[a-f0-9]{64}|invite=|<script/i.test(html))
 fs.writeFileSync(path.join(out,'my-page.html'),html)
}
async function run(){
 const b=await chromium.launch({channel:'chrome',timeout:120000,args:['--disable-webgl']})
 const a=await b.newContext({viewport:{width:1360,height:850}}),g=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 const guest=user('구름'),host=user('하늘')
 let room=''
 try {
   const routes=await api(a,'/routes')
   const r=routes.find(x=>x.arrivalAirport==='CJU')
   assert(r)
   await api(a,'/auth/signup',host)
   await api(g,'/auth/signup',guest)
   const f=await api(a,'/study-flights',{name:'함께 떠나는 제주 공부 여행',routeId:r.id,routeVersion:r.routeVersion,capacity:4,local:require('./study-slot.cjs')(Date.now()+86400000),zone:'UTC'})
   room='/study-flights/'+f.id
   const info=await api(a,room)
   assert(info.inviteToken)
   await api(a,'/auth/logout',{})
   await api(g,'/auth/logout',{})
   const p=await g.newPage()
   p.setDefaultTimeout(65000)
   await p.goto(origin+'/api/v1/study-invites/'+info.inviteToken)
   await p.getByRole('heading',{name:'스터디 비행 초대장'}).waitFor()
   assert.equal(await p.locator('.opening-mark').count(),0)
   assert.equal((await api(a,room+'?invite='+info.inviteToken)).count,1)
   await shot(p,'mobile-invite')
   save('Chrome 390 × 844 touch emulation on isolated 18390 opened the server invitation directly, without home intro or automatic registration.')
   await p.getByRole('link',{name:'로그인하고 참여하기'}).click()
   await login(p,guest)
   await p.getByRole('button',{name:'함께 비행하기'}).waitFor()
   assert(p.url()===origin+'/#'+room+'?invite='+info.inviteToken,'wrong invitation after login')
   await shot(p,'mobile-accept')
   await p.getByRole('button',{name:'함께 비행하기'}).click()
   await p.locator('[data-stage="cutaway"], [data-camera="cutaway"]').first().waitFor({timeout:60000})
   await p.goto(origin+'/#'+room)
   await p.getByRole('heading',{name:'탑승 대기실'}).waitFor()
   const joined=await api(g,room)
   assert.equal(joined.id,info.id);assert.equal(joined.count,2)
   await shot(p,'mobile-joined')
   save('Login restored the same invitation. Explicit acceptance joined the original room with two members. All three mobile screens fit without horizontal overflow.')
   await p.getByRole('link',{name:'마이페이지',exact:true}).click()
   await p.locator('.booking').waitFor()
   await shot(p,'mobile-my-page')
   await p.close()
   const d=await a.newPage()
   d.setDefaultTimeout(65000)
   await d.goto(origin+'/#/mypage')
   await login(d,host)
   await d.locator('.booking').waitFor()
   assert(d.url()===origin+'/#/mypage')
   await d.evaluate(()=>document.fonts.ready)
   await shot(d,'my-page')
   await snapshot(d)
   await d.locator('.booking').click()
   await d.locator('[data-camera="cutaway"]').first().waitFor()
   assert.equal(new URLSearchParams(d.url().split('?')[1]).get('party'),info.id)
   save('Desktop 1360 × 850 guest My Page returned after login. Host and guest saw their booking. Host resumed seat selection for the original booking.')
   await d.goto(origin+'/#/mypage')
   const wardrobe=d.waitForResponse(r=>r.url().endsWith('/api/v1/me/wardrobe'))
   await d.getByRole('link',{name:'내 캐릭터 꾸미기'}).click()
   assert((await wardrobe).ok())
   await d.waitForURL(origin+'/#/avatar-studio')
   await d.getByRole('heading',{name:'아바타 스튜디오'}).waitFor()
   assert(d.url()===origin+'/#/avatar-studio')
   save('Wardrobe navigation and authenticated outfit API passed. WebGL preview intentionally excluded from this check.')
   await d.getByRole('link',{name:'내 기록',exact:true}).click()
   const records=d.waitForResponse(r=>r.url().endsWith('/api/v1/me/travel-records'))
   await d.getByRole('button',{name:'기록·통계'}).click()
   const response=await records
   assert(response.ok(),'travel history '+response.status())
   assert.equal((await response.json()).length,0)
   await d.getByText('아직 탑승한 비행이 없습니다.').waitFor()
   await shot(d,'travel-journal')
   save('Journal travel history API and empty list passed for a fresh account. Invitation acceptance did not create a journey.')
 } finally {
   try {
     const me=await a.request.get(origin+'/api/v1/me')
     if(me.status()===401) await api(a,'/auth/login',{email:host.email,password:host.password})
     if(room){const f=await api(a,room);if(f.host&&f.phase==='SCHEDULED')await api(a,room+'/cancel',{revision:f.revision})}
   } finally {await b.close()}
 }
}
run().catch(e=>{console.error(String(e).replace(/[a-f0-9]{64}/gi,'[redacted]'));process.exitCode=1})
