// Real Chrome on disposable check databases only. No private profile or OAuth secrets.
const fs=require('fs'),path=require('path'),{randomUUID}=require('crypto')
const {chromium,request}=require('playwright-core'),assert=require('node:assert/strict')
const base='http://127.0.0.1:18390',out='work/service/journey'
fs.mkdirSync(out+'/frames',{recursive:true})
const report={errors:[],widths:{},mobile:{}}
const data={nickname:'창가여행자'+randomUUID().slice(0,5),email:randomUUID().slice(0,8)+'@example.invalid',password:randomUUID()}
const persist=()=>fs.writeFileSync(out+'/checks.json',JSON.stringify(report,null,2))
;(async()=>{
 const api=await request.newContext()
 const csrf=(await(await api.get(base+'/api/v1/auth/csrf')).json()).token
 const start=await api.post(base+'/api/v1/auth/signup',{headers:{'X-CSRF-TOKEN':csrf,'Idempotency-Key':randomUUID()},data})
 assert(start.ok())
 const id=(await start.json()).id;await api.dispose()
 let b=await chromium.launch({channel:'chrome',timeout:90000})
 let p=await b.newPage({viewport:{width:1366,height:840},locale:'ko-KR',colorScheme:'light'})
 const frames=[]
 let c,recording=false
 const end=async()=>{
   if(!recording)return
   recording=false
   await c.send('Page.stopScreencast').catch(()=>{})
   fs.writeFileSync(out+'/frames.txt',frames.map(({file,t},i)=>"file '"+file+"'\nduration "+Math.max(.016,(frames[i+1]?.t??t+.75)-t)).join('\n')+'\n')
   report.frames=frames.length
 }
 const sleep=ms=>p.waitForTimeout(ms)
 const snap=async name=>{
   await sleep(280)
   report.widths[name]=await p.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth))
   await p.screenshot({path:out+'/'+name+'.jpg',quality:91})
   persist()
 }
 const button=name=>p.getByRole('button',{name,exact:true})
 const go=async (slug,selector)=>{
   const at=await p.evaluate(slug=>{location.hash='/'+slug;return performance.now()},slug)
   await p.locator(selector).first().waitFor()
   const ms=await p.evaluate(async()=>{
     const i=document.querySelector('.edition-photo,.hero-img')
     if(i)await i.decode()
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
     return performance.now()
   })
   await sleep(420)
   return Math.round(ms-at)
 }
 try{
   p.setDefaultTimeout(40000)
   p.on('pageerror',e=>report.errors.push(e.name))
   p.on('response',r=>{if(r.url().includes('tile.openstreetmap.org'))(report.tiles??={})[r.status()]=(report.tiles[r.status()]||0)+1})
   await p.goto(base+'/#/auth?next=/landmarks')
   await p.locator('input[type=email]').waitFor()
   c=await p.context().newCDPSession(p)
   c.on('Page.screencastFrame',e=>{
     c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
     if(!recording || (frames.length&&e.metadata.timestamp-frames.at(-1).t<.09))return
     const file='frames/'+frames.length+'.jpg'
     fs.writeFileSync(out+'/'+file,Buffer.from(e.data,'base64'));frames.push({file,t:e.metadata.timestamp})
   })
   recording=true
   await c.send('Page.startScreencast',{format:'jpeg',quality:83,maxWidth:1280,maxHeight:800,everyNthFrame:2})
   await sleep(600)
   await p.locator('input[type=email]').fill(data.email)
   await p.locator('input[type=password]').fill(data.password)
   await p.getByRole('checkbox',{name:'로그인 상태 유지'}).check()
   await sleep(600)
   await p.locator('form button.btn.dark').click()
   await p.locator('.source-grid article').waitFor()
   report.sameAccount=(await(await p.request.get(base+'/api/v1/me')).json()).id===id
   await sleep(700);await button('부산').click()
   await p.getByLabel('랜드마크 검색').fill('광안리')
   const link=p.locator('a.post-row[href*="gwangalli"]')
   await link.waitFor()
   await p.locator('.source-map').scrollIntoViewIfNeeded()
   await sleep(1400)
   try{
     const map=p.locator('.source-map')
     const box=await map.boundingBox()
     const before=await map.screenshot()
     await p.mouse.click(box.x+box.width-24,box.y+24);await sleep(1000)
     const zoom=await map.screenshot()
     await p.mouse.move(box.x+120,box.y+145);await p.mouse.down()
     await p.mouse.move(box.x+210,box.y+180,{steps:14});await p.mouse.up();await sleep(750)
     report.map={zoomed:!before.equals(zoom),moved:!zoom.equals(await map.screenshot())}
   } catch(e){report.map={issue:e.message.slice(0,95)}}
   await snap('map');console.log('map',report.map,report.tiles)
   await link.click();await p.locator('.detail-panel').waitFor()
   await sleep(1050);await p.locator('.detail-panel .btn.dark').click()
   await button('좌석 목록').waitFor();await p.locator('.room-loading').waitFor({state:'hidden'})
   await sleep(1200);await p.keyboard.down('w');await sleep(800);await p.keyboard.up('w')
   await button('좌석 목록').click();await p.locator('.room-stage button[aria-label^=seat_]:enabled,button[aria-label^=seat_]:enabled').first().click()
   await button('일어나기').waitFor()
   await sleep(1300);await button('집중 시작').click()
   await button('일시정지').waitFor()
   await p.mouse.move(980,440);await p.mouse.down();await p.mouse.move(760,417,{steps:18});await p.mouse.up()
   await sleep(1200);await snap('sitting')
   await button('일시정지').click();await button('재개').waitFor();await button('재개').click()
   await button('일시정지').waitFor();await sleep(1050)
   await button('종료').click()
   await button('집중 시작').waitFor({timeout:5000}).catch(()=>{})
   report.focus=await button('집중 시작').isVisible()
   await button('일어나기').click();await sleep(1000)
   await go('explore','.hero-img')
   for(let i=0;i<4;i++){await snap('space'+i);await button('다음 공간').click();await sleep(500)}
   for(const [k,sel] of Object.entries({flight:'.destination-board button',community:'.salon-search',journal:'.focus-summary','avatar-studio':'.orbit[aria-busy=false]',mate:'.mate-steps',mypage:'.identity'})){
     await go(k,sel)
     const toggle=p.locator('.topbar .theme-switch')
     await toggle.click();await sleep(880)
     await snap(k+'-dark')
     await toggle.click();await sleep(730)
     await snap(k+'-light')
   }
   await end()
   const cookies=(await p.context().cookies()).filter(c=>c.expires>Date.now()/1000)
   await b.close()
   b=await chromium.launch({channel:'chrome',timeout:90000})
   p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'ko-KR',colorScheme:'dark'})
   await p.context().addCookies(cookies)
   await p.goto(base+'/#/mypage')
   await sleep(1200)
   const me=await p.request.get(base+'/api/v1/me')
   report.restart=me.ok()&&(await me.json()).id===id
   console.log('restart, persistent cookies only',report.restart)
   for(const [slug,selector] of Object.entries({explore:'.hero-img',flight:'.destination-board button',community:'.salon-search',journal:'.edition-journal','avatar-studio':'.orbit[aria-busy=false]',mate:'.mate-steps',landmarks:'.source-grid article'})){
     report.mobile[slug]=await go(slug,selector)
     await snap(slug+'-mobile')
   }
   await go('mypage','.identity');await button('로그아웃').click();await sleep(800)
   report.logout=(await p.request.get(base+'/api/v1/me')).status()===401
   await go('auth','button.kakao')
   await snap('auth-night')
   report.kakao=await p.locator('.kakao').evaluate(e=>getComputedStyle(e).backgroundColor)
   console.log('width issues',Object.entries(report.widths).filter(x=>x[1]),report.kakao,report.errors)
 }catch(e){
   console.log(e.message.slice(0,290));await snap('failure').catch(()=>{});process.exitCode=1
 }finally{await end();persist();await b.close()}
})().catch(e=>{console.log(e.name);process.exitCode=1})
