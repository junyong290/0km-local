// Isolated Chrome review. A synthetic public URL and picker keep invitations local.
const {chromium}=require('playwright-core')
const {randomUUID}=require('node:crypto'),fs=require('fs'),assert=require('assert/strict')
const base='http://127.0.0.1:18390',out='work/invite-review/'
fs.mkdirSync(out,{recursive:true})
const wait=t=>new Promise(r=>setTimeout(r,t))
async function account(b,nickname,mobile=false){
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1344,height:920},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,locale:'ko-KR',timezoneId:'Asia/Seoul',colorScheme:'light'})
 const req=p.context().request,api=base+'/api/v1/auth/'
 const token=(await (await req.get(api+'csrf')).json()).token
 const res=await req.post(api+'signup',{headers:{'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID()},data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:nickname+randomUUID().slice(0,4)}})
 assert.ok(res.ok(),'test registration '+res.status());return p
}
const shot=async(p,name)=>{await p.evaluate(()=>document.fonts.ready.then(()=>true));await wait(550);await p.screenshot({path:out+name+'.png'})}
const btn=(p,name)=>p.getByRole('button',{name,exact:true})
async function api(p,path,body){
 const request=p.context().request,root=base+'/api/v1'
 const headers={}
 if(body){headers['Idempotency-Key']=randomUUID();headers['X-CSRF-TOKEN']=(await(await request.get(root+'/auth/csrf')).json()).token}
 const r=await request.fetch(root+path,{method:body?'POST':'GET',data:body,headers})
 assert.ok(r.ok(),'test API status '+r.status());return r.status()===204?null:r.json()
}
function slot(ms){return require('./study-slot.cjs')(ms+9*3600000)}
async function shareSandbox(p){
 // Simulate only the public host and Kakao picker, leaving invite validation to the server.
 await p.addInitScript(()=>{
   window.Kakao={init:()=>{},isInitialized:()=>true,Share:{sendDefault:payload=>{window.payload=payload;window.calls=(window.calls||0)+1;if(window.fail)throw Error();return new Promise(resolve=>setTimeout(resolve,450))}}}
   const clipboard={}
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{clipboard.value=value},readText:async()=>clipboard.value}})
 })
 await p.route('**/*',async route=>{
   const u=new URL(route.request().url())
   if(u.origin!==base)return route.abort()
   if(u.pathname.endsWith('/studyKakao.ts')){
     const response=await route.fetch()
     return route.fulfill({response,body:(await response.text()).replace(/const key = [^;]+;/,'const key = "00000000000000000000000000000000";')})
   }
   if(u.pathname.startsWith('/api/v1/study-flights/')&&!u.pathname.endsWith('/clock')){
     const response=await route.fetch()
     if(response.ok()){
       const data=await response.json()
       if(data.inviteToken){
         assert(!data.shareUrl,'use unconfigured test server')
         data.shareUrl='https://studio.example.org/api/v1/study-invites/'+data.inviteToken
         return route.fulfill({response,json:data})
       }
     }
     return route.fulfill({response})
   }
   return route.continue()
 })
}
async function theme(p,value){
 if(await p.locator('html').getAttribute('data-theme')===value)return
 await p.locator('.topbar .theme-switch').first().click()
 await p.waitForFunction(t=>document.documentElement.dataset.theme===t&&!document.documentElement.dataset.themeChanging,value)
 await wait(200)
}
const stage='after'
const yellow='rgb(254, 229, 0)'
async function review(p,isMobile){
 const route=(await api(p,'/routes')).find(r=>r.arrivalAirport==='PVG')||(await api(p,'/routes'))[0]
 const f=await api(p,'/study-flights',{name:'저녁 집중 비행',zone:'Asia/Seoul',local:slot(Date.now()+5400000),capacity:4,routeId:route.id,routeVersion:route.routeVersion})
 const room='/study-flights/'+f.id
 const name=stage+(isMobile?'-mobile':'')
 const k=p.locator('.sf-kakao')
 const info=()=>k.evaluate(b=>{const css=getComputedStyle(b)
   return [css.backgroundColor,css.color,b.offsetWidth,b.offsetHeight]})
 try{
  await shareSandbox(p)
  await p.goto(base+'/#'+room)
  await p.waitForSelector('.sf-kakao:enabled')
  for(const mode of ['dark','light']){
    await theme(p,mode)
    await p.evaluate(()=>window.scrollTo(0,0))
    await shot(p,name+'-'+mode)
    await p.locator('.sf-pass').screenshot({path:out+name+'-'+mode+'-ticket.png'})
    const status=await info()
    assert.deepEqual(status.slice(0,2),[yellow,'rgb(25, 25, 25)'])
    assert.equal(await p.locator('.sf-sheet button:not(.sf-kakao)').evaluateAll((list,color)=>list.some(b=>getComputedStyle(b).backgroundColor===color),yellow),false)
    console.log(name,mode,status)
  }
  await theme(p,'dark')
  if(isMobile)await k.tap()
  else await k.dblclick()
  await p.waitForSelector('.sf-kakao:enabled')
  await wait(250)
  assert.equal(await p.evaluate(()=>window.calls),1)
  assert.match(await p.locator('.sf-feedback').innerText(),/전송 여부/)
  assert.doesNotMatch(await p.locator('body').innerText(),/전송 완료|전송했어요/)
  await p.locator('.sf-share').screenshot({path:out+name+'-requested.png'})
  await verify(p,isMobile,await api(p,room),name)
 }finally{await p.goto('about:blank');await p.unrouteAll({behavior:'wait'});await api(p,room+'/cancel',{revision:f.revision||1})}
}
async function verify(p,mobile,f,name){
 const k=p.locator('.sf-kakao')
 await btn(p,'안내 닫기').click()
 const guide=p.locator('.sf-guide summary')
 await guide.focus()
 await p.keyboard.press('Tab')
 assert(await k.evaluate(b=>b===document.activeElement&&getComputedStyle(b).outlineStyle!=='none'))
 await p.locator('.sf-share').screenshot({path:out+name+'-focus.png'})
 if(!mobile){
   await k.hover();await wait(290)
   assert.notEqual(await k.evaluate(b=>getComputedStyle(b).backgroundColor),yellow)
   await p.mouse.move(0,0)
 }
 await btn(p,'초대 링크 복사').click()
 await p.getByText('초대 주소를 복사했어요.').waitFor()
 const link=await p.evaluate(()=>navigator.clipboard.readText())
 assert(await p.evaluate(value=>window.payload.buttons[0].link.webUrl===value&&window.payload.content.link.mobileWebUrl===value,link))
 assert.match(new URL(link).pathname,/^\/api\/v1\/study-invites\/[a-f0-9]{64}$/)
 const qr=btn(p,'QR')
 await qr.click()
 assert.equal(await qr.getAttribute('aria-expanded'),'true')
 assert(await p.locator('.sf-qr img').evaluate(async img=>{await img.decode();return img.naturalWidth>0}))
 assert(await p.locator('.sf-qr input').inputValue()===link)
 await qr.click()
 const [download]=await Promise.all([p.waitForEvent('download'),btn(p,'캘린더 추가').click()])
 const ics=fs.readFileSync(await download.path(),'utf8')
 assert.match(ics,/BEGIN:VCALENDAR/)
 assert.match(ics,/TRIGGER:-PT10M/)
 assert(!ics.includes(new URL(link).pathname))
 assert(ics.includes('DTSTART:'+new Date(f.departure).toISOString().replace(/[-:]/g,'').replace('.000Z','Z')))
 await download.delete()
 console.log('Picker, one call, link, QR and calendar OK')
 for(const summary of await p.locator('.sf-pass summary').all()){
   await summary.focus()
   await p.keyboard.press('Enter')
   await wait(260)
   assert(await summary.evaluate(el=>el.parentElement.open))
   if(await summary.innerText()==='초대 탑승권 미리보기')await p.locator('.sf-fold img').evaluate(i=>i.decode())
   await p.keyboard.press('Space')
   await wait(260)
   assert(await summary.evaluate(el=>!el.parentElement.open))
 }
 await guide.click()
 await theme(p,'light')
 assert(await guide.evaluate(el=>el.parentElement.open))
 await guide.click()
 await theme(p,'dark')
 await p.evaluate(()=>{window.fail=true})
 await k.click()
 await p.getByText(/카카오 공유를 열지 못했어요/).waitFor()
 await p.reload()
 await p.waitForSelector('.sf-kakao:enabled')
 await wait(300)
 assert.equal(await p.locator('html').getAttribute('data-theme'),'dark')
 assert.equal(await k.evaluate(b=>getComputedStyle(b).backgroundColor),yellow)
 if(!mobile){
   await btn(p,'일정 변경').click()
   await p.locator('.sf-pass form').waitFor()
   await btn(p,'초대 링크 재발급').click()
   await btn(p,'새 링크 발급 확정').waitFor()
   await btn(p,'돌아가기').click()
   await btn(p,'비행 취소').click()
   await btn(p,'모두의 비행 취소 확정').waitFor()
   await btn(p,'돌아가기').click()
 }
 for(const width of mobile?[320,360,390,430]:[768,841,960,1100,1190,1280,1440]){
   await p.setViewportSize({width,height:mobile?844:920});await wait(260)
   const valid=await p.evaluate(()=>{
     const list=[...document.querySelectorAll('.sf-share-buttons button')]
     const rects=list.map(b=>b.getBoundingClientRect())
     return document.documentElement.scrollWidth<=innerWidth&&rects.length===4&&rects.every((r,i)=>
       r.height>=44&&r.height===rects[0].height&&r.x>=0&&r.right<=innerWidth&&list[i].scrollWidth<=list[i].clientWidth&&
       rects.slice(i+1).every(t=>t.left>=r.right||t.top>=r.bottom))
   })
   assert(valid,'layout at '+width)
 }
 console.log('Keyboard, disclosures, error, theme, reload, widths OK')
 await p.setViewportSize({width:mobile?390:1344,height:mobile?844:920})
 await p.unrouteAll({behavior:'wait'})
 await p.reload()
 await p.waitForSelector('.sf-kakao:disabled')
 assert(await k.getAttribute('aria-describedby'))
 await p.getByText(/공개 주소/).first().waitFor()
 assert.notEqual(await k.evaluate(b=>getComputedStyle(b).backgroundColor),yellow)
 await p.locator('.sf-share').screenshot({path:out+name+'-disabled.png'})
 console.log('Unconfigured state OK')
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:60000})
 try{
  console.log(b.version())
  const errors=[]
  for(const mobile of [false,true]){
   const p=await account(b,'하늘',mobile)
   p.setDefaultTimeout(16000)
   p.on('pageerror',e=>errors.push(e.name))
   try{await review(p,mobile)}
   catch(e){await p.screenshot({path:out+'failure.png'}).catch(()=>{});throw e}
   finally{await p.context().close()}
  }
  assert.deepEqual(errors,[])
 }finally{await b.close()}
}
main().catch(e=>{console.error(String(e.stack).replace(/[a-f0-9]{32,}/gi,'[redacted]').slice(0,710));process.exitCode=1})
