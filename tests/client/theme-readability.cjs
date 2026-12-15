// Run against Start-Studio.ps1 -Check -ServeOnly only. Chrome, real GL and isolated DB.
// node tests/client/theme-readability.cjs desktop|mobile pages|flight|room|bubble [before|after]
const {chromium}=require('playwright-core'),{randomUUID}=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390',mobile=process.argv[2]==='mobile'
const section=process.argv[3]||'pages',stage=process.argv[4]||'after'
const dir='work/contrast/'+stage+'-'+(mobile?'mobile':'desktop')+'/'
fs.mkdirSync(dir,{recursive:true})
const wait=t=>new Promise(r=>setTimeout(r,t))
const previous=dir+section+'.json'
const report=process.argv.length>5&&fs.existsSync(previous)?JSON.parse(fs.readFileSync(previous)):{},errors=[]
async function register(p){
 const req=p.context().request,api=base+'/api/v1/auth/'
 const token=(await (await req.get(api+'csrf')).json()).token
 const result=await req.post(api+'signup',{headers:{'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID()},
  data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:'노을'+randomUUID().slice(0,5)}})
 assert.ok(result.ok(),'test registration '+result.status())
}
// Sample the actual pixels under text, including transparent glass, the cabin and imagery.
// Keep layout unchanged while taking the background sample. Only report selectors and colors.
async function measure(p,area,frame=null){
 const doc=frame?await frame.contentFrame():p
 const offset=frame?await frame.boundingBox():{x:0,y:0}
 const nodes=await doc.evaluate(area=>{
   const items=[]
   for(const el of document.querySelectorAll(area+' :is(*),'+area)){
     const tag=el.localName
     if(['option','style','script','noscript'].includes(tag))continue
     const input=el.matches('input:not([type=range],[type=checkbox],[type=radio],[type=color]),textarea')
     const placeholder=input&&!el.value&&el.placeholder
     const label=Array.from(el.childNodes).find(t=>t.nodeType===3&&t.textContent.trim())
     if(!label&&!(input&&(placeholder||el.value))&&tag!=='select')continue
     const style=getComputedStyle(el,placeholder?'::placeholder':null)
     if(style.visibility!=='visible')continue
     let rect=el.getBoundingClientRect()
     if(label&&tag!=='textarea'){
       const r=document.createRange();r.selectNodeContents(label)
       rect=Array.from(r.getClientRects()).find(r=>r.width>2&&r.top>0&&r.bottom<innerHeight)||rect
     }
     const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2)
     if(!rect.width||!rect.height||x<=0||y<=0||x>=innerWidth||y>=innerHeight)continue
     const cover=document.elementFromPoint(x,y)
     if(!cover)continue
     if(!el.contains(cover)&&!cover.contains(el)){
       // Ignore labels hidden by a sticky toolbar, even for click-through overlays.
       let layer=el
       while(layer&&getComputedStyle(layer).pointerEvents==='none')layer=layer.parentElement
       if(layer===el||!layer?.contains(cover))continue
     }
     let a=el,alpha=placeholder?+style.opacity:1
     while(a){alpha*=Number(getComputedStyle(a).opacity);a=a.parentElement}
     if(alpha<.05)continue
     const path=e=>e?e.localName+(e.classList.length?'.'+[...e.classList].slice(0,2).join('.'):''):''
     const large=parseFloat(style.fontSize)>=(parseFloat(style.fontWeight)>=700?18.67:24)
     // The route map paints white SVG labels over an opaque dark outline.
     // CSS text fill does not describe these glyphs or mask them in the screenshot.
     const svg=el instanceof SVGTextElement
     const outline=svg&&style.paintOrder.startsWith('stroke')&&style.stroke!=='none'&&parseFloat(style.strokeWidth)>0?style.stroke:null
     items.push({x,y,alpha,large,outline,fg:svg?style.fill:style.webkitTextFillColor==='currentcolor'?style.color:style.webkitTextFillColor||style.color,
       key:[path(el.parentElement?.parentElement),path(el.parentElement),path(el)].join(' ')+(placeholder?'::placeholder':'')})
   }
   return items
 },area)
 for(const n of nodes){n.x+=Math.round(offset.x);n.y+=Math.round(offset.y)}
 const viewport=p.viewportSize()
 const visible=nodes.filter(n=>n.x>0&&n.x<viewport.width&&n.y>0&&n.y<viewport.height)
 // SVG labels use fill and stroke instead of the CSS text fill. Sample the background under them too.
 const style=await doc.addStyleTag({content:'svg text,svg text *{fill:transparent!important;stroke:transparent!important} *{ -webkit-text-fill-color: transparent !important; text-shadow:none!important; caret-color:transparent!important } *::placeholder{-webkit-text-fill-color:transparent!important}'})
 let png
 try{png=await p.screenshot({type:'png',scale:'css',timeout:45000})}
 finally{await style.evaluate(s=>s.remove())}
 return p.evaluate(async({src,nodes})=>{
   const img=new Image();img.src=src;await img.decode()
   const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height
   const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0)
   const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
     .reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
   const hex=arr=>arr.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('')
   const data={}
   for(const {x,y,alpha,fg,key,large,outline} of nodes){
     ctx.fillStyle=fg;ctx.fillRect(0,0,1,1)
     const rgb=Array.from(ctx.getImageData(0,0,1,1).data)
     ctx.clearRect(0,0,1,1)
     if(outline){ctx.fillStyle=outline;ctx.fillRect(0,0,1,1)}
     const bg=Array.from(ctx.getImageData(outline?0:x,outline?0:y,1,1).data)
     ctx.clearRect(0,0,1,1)
     const f=lum(rgb.map((v,i)=>bg[i]+(v-bg[i])*alpha*rgb[3]/255)),b=lum(bg)
     const ratio=+((Math.max(f,b)+.05)/(Math.min(f,b)+.05)).toFixed(2)
     if(!data[key]||data[key].ratio>ratio)data[key]={ratio,...outline?{outline:true}:{},fg:hex(rgb),bg:hex(bg),large,x,y}
   }
   return data
 },{src:'data:image/png;base64,'+png.toString('base64'),nodes:visible})
}
async function run(b,p){
 const heap=await p.context().newCDPSession(p)
 const btn=name=>p.getByRole('button',{name,exact:true}).first()
 const at=sel=>p.locator(sel).first()
 const open=async path=>{await p.goto(base+'/#/'+path,{waitUntil:'domcontentloaded'});await wait(420)}
 async function mode(value,control='.topbar .theme-switch'){
   if(await p.locator('html').getAttribute('data-theme')===value)return
   const sw=at(control)
   const clicked=await sw.isVisible()&&await sw.evaluate(n=>n.getBoundingClientRect().y>=0&&n.checkVisibility())&&
     await sw.click({timeout:1800}).then(()=>true,()=>false)
   if(control.includes('look-settings'))assert(clicked,'switch unavailable')
   // A fullscreen flight or native modal can hide the header switch.
   if(!clicked)await p.evaluate(async()=>{const {flip}=await import('/src/appearance.ts');flip()})
   await p.waitForFunction(t=>document.documentElement.dataset.theme===t&&!document.documentElement.dataset.themeChanging,value,{timeout:9000})
   await wait(260)
 }
 async function capture(name,area='body',save=true){
   await p.evaluate(()=>document.fonts.ready.then(()=>true));await wait(270)
   const key=name+'-'+await p.locator('html').getAttribute('data-theme')
   if(save)await p.screenshot({path:dir+key+'.jpg',quality:93})
   const data=await measure(p,area)
   if(name==='mail'){
     const frame=await at('.mail-stage iframe').elementHandle()
     const demo=await measure(p,'body',frame)
     assert(Object.keys(demo).length,'empty MATE sample')
     Object.assign(data,demo)
   }
   report[key]=data
   fs.writeFileSync(dir+section+'.json',JSON.stringify(report))
   const low=Object.values(data).filter(v=>v.ratio<(v.large?3:4.5)).length
   console.log(key,Object.keys(data).length,low)
   if(section!=='pages')await heap.send('HeapProfiler.collectGarbage')
 }
 async function both(name,area,save=true){
   for(const value of ['dark','light']){
     await mode(value)
     await capture(name,area,save)
   }
 }
 async function look(prefix){
   const panel=at('.look-settings fieldset'),toggle=at('.look-toggle')
   await toggle.click();await panel.waitFor()
   const check=panel.locator('input[type=checkbox]').first(),slider=panel.locator('input[type=range]')
   await check.check();await slider.press('Home')
   const ref=await p.locator('.boarding-canvas canvas,.viewport canvas').first().elementHandle()
   for(const value of ['dark','light','dark']){
     await mode(value,'.look-settings .theme-switch')
     await panel.waitFor({timeout:3000})
     assert.equal(await slider.inputValue(),'0.4');assert(await check.isChecked())
     assert(await ref.evaluate(n=>n.isConnected))
     await capture(prefix+'-look','.look-settings fieldset')
     await panel.screenshot({path:dir+prefix+'-panel-'+value+'.png'})
     await at('.look-close').click()
     await toggle.click()
     assert.equal(await slider.inputValue(),'0.4')
     if(stage==='after'){
       const rows=Object.values(report[prefix+'-look-'+value])
       assert(rows.length>=4&&rows.every(r=>r.ratio>=4.5),'look contrast '+JSON.stringify(rows))
     }
   }
   await at('.look-close').click()
 }
 if(section==='flight'){
   await register(p);await open('flight');await at('.destination-board button').waitFor()
   await at('.destination-board button').click()
   const stageReady=async m=>at('[data-camera-mode="'+m+'"]:not(:has(.boarding-status))').waitFor({timeout:90000})
   // First entry auto-opens the cabin after 2.6 s. Return via the UI so the
   // same control is under the probe during both screenshots.
   await stageReady('exterior')
   await stageReady('cutaway')
   await btn('기체 외관').click();await stageReady('exterior')
   await both('exterior')
   if(process.argv.includes('exterior-only'))return
   await btn('객실 단면 보기').click()
   await stageReady('cutaway')
   await at('.boarding-effects summary').click()
   await both('effects')
   await at('.boarding-effects summary').click()
   await p.getByRole('button',{name:/집중 계획/}).first().click()
   await both('plan')
   await btn('계획 닫기').click()
   const zone=at('button[data-class]')
   if(await zone.isVisible()){await zone.click();await at('[data-arrived=true]').waitFor()}
   await btn('좌석표').click();await at('.plane-seats button').waitFor()
   await both('seats')
   await at('.plane-seats button').click();await stageReady('seated')
   await look('flight')
   await p.getByRole('button',{name:/좌석 확정/}).click()
   await at('[data-ticket-ready=true]').waitFor();await both('ticket')
   await at('.ticket-mix summary').click();await both('ticket-sound');await at('.ticket-mix summary').click()
   await btn('탑승권 절취 · 출발').click()
   await at('.air-player').waitFor({timeout:65000})
   if(await btn('직접 재생').isVisible())await btn('직접 재생').click()
   await p.waitForFunction(()=>[...document.querySelectorAll('.air-player video')].some(v=>!v.paused&&v.currentTime>0),null,{timeout:35000})
   const playing=await p.evaluateHandle(()=>[...document.querySelectorAll('.air-player video')].find(v=>!v.paused&&v.currentTime>0))
   const source=await playing.evaluate(v=>[v.currentSrc,v.currentTime])
   await btn('영상 설정').click();await both('video-settings')
   assert(await playing.evaluate((v,[src,t])=>v.isConnected&&v.currentSrc===src&&v.currentTime>t,source),'video reset')
   await btn('영상 설정').click()
   await btn('개인 환경음').click();await both('audio');await btn('개인 환경음').click()
   if(await btn('지도 확대').isVisible()){
     await btn('지도 확대').click();await both('route-map');await btn('축소').click()
   }
   await at('.air-exit').click();await at('dialog[open]').waitFor();await both('leave');await btn('계속 비행하기').click()
   await at('.air-switch').click();await stageReady('seated')
   await look('inflight')
   await at('.air-exit').click()
   await at('dialog input[type=checkbox]').check()
   await btn('기록 저장하고 나가기').click()
   await at('.summary article').waitFor()
   await both('flight-summary')
 }
 if(section==='room'){
   await register(p);await open('spaces/hangang-sunset')
   await at('.detail-panel').waitFor()
   await both('detail')
   await btn('공간 입장').click();await btn('좌석 목록').waitFor()
   await at('.room-loading').waitFor({state:'hidden',timeout:75000});await at('.viewport canvas').waitFor()
   await look('cafe')
   await btn('환경음 음량').click();await both('ambience')
   await btn('패널 닫기').click()
   await p.getByRole('button',{name:/\/ 30/}).click();await both('members');await btn('패널 닫기').click()
   await btn('좌석 목록').click();await both('cafe-seats')
   await at('.seat-grid button:enabled').click();await btn('일어나기').waitFor()
   await btn('집중 시작').click();await btn('일시정지').waitFor()
   await btn('채팅').click()
   const input=at('.space-chat textarea')
   await input.fill('노을이 참 예쁘네요');await both('chat-writing')
   await input.press('Enter');await at('.chat-line.mine').waitFor()
   await both('chat')
   await btn('패널 닫기').click()
   await btn('일시정지').click();await btn('종료').click()
 }
 if(section==='bubble'){
   await register(p);await open('spaces/hangang-sunset')
   await btn('공간 입장').click();await btn('좌석 목록').waitFor()
   await at('.room-loading').waitFor({state:'hidden',timeout:75000});await at('.viewport canvas').waitFor()
   const a=await b.newPage({viewport:{width:820,height:620}})
   await register(a);await a.goto(base+'/#/spaces/hangang-sunset')
   await a.getByRole('button',{name:'평면도로 입장',exact:true}).click()
   const chat=a.getByRole('button',{name:'채팅',exact:true})
   await chat.waitFor();await wait(1700)
   const walk=async(page,ms)=>{await page.keyboard.down('KeyW');await wait(ms);await page.keyboard.up('KeyW');await wait(480)}
   await walk(a,1750);await walk(p,1130)
   await at('.head-tag:not(.own):visible').waitFor({timeout:12000})
   await chat.click();await p.bringToFront()
   for(const t of ['dark','light']){
     await mode(t)
     const edit=a.locator('.space-chat textarea')
     const message=t==='dark'?'오늘도 같이 공부할까요?':'창가에서 만나요!'
     await edit.fill(message);await edit.press('Enter')
     await p.locator('.head-tag:not(.own) .speech:visible').filter({hasText:message}).first().waitFor({timeout:5000})
     await wait(320);await capture('bubble');await wait(700)
   }
   await a.close()
 }
 if(section==='pages'){
   if(process.argv.length<=5||process.argv.includes('auth')){
   await open('auth');await at('.form-card').waitFor()
   await both('login')
   for(const [title,key] of [['아이디 찾기','find'],['비밀번호 찾기','reset'],['회원가입','signup']]){
     await btn(title).click();await both(key)
     if(key==='signup'){
       await at('.form-card input[maxlength="20"]').fill('하늘')
       await at('.form-card input[type=email]').fill('sample@example.invalid')
       const fields=p.locator('.form-card input[type=password]')
       await fields.nth(0).fill(randomUUID());await fields.nth(1).fill(randomUUID())
       await btn('가입하기').click();await at('.form-card [role=alert]').waitFor()
       await both('validation')
     }
     await p.reload();await at('.form-card input').waitFor()
   }
   }
   await p.goto('about:blank')
   await register(p)
   const routes={explore:'.hero-img',landmarks:'.source-grid article',flight:'.destination-board button',
     'study-flights':'.sf-sheet',community:'.salon-search',journal:'.focus-summary',
     mypage:'.account-grid',mate:'.mail-tools','avatar-studio':'.orbit[aria-busy=false]',home:'.landing-hero'}
   for(const [name,sel] of Object.entries(routes)){
     if(process.argv.length>5&&!process.argv.slice(5).includes(name))continue
     await open(name==='home'?'':name)
     await at(sel).waitFor({timeout:60000})
     if(name==='home')await at('.overture').waitFor({state:'detached'})
     await wait(500);await both(name)
     const focus=async selector=>{await at(selector).evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await wait(300)}
     if(name==='explore'){
       await focus('.space-card');await both('cards')
       if(mobile){await at('.nav-toggle').click();await both('navigation');await at('.nav-toggle').click()}
     }
     if(name==='landmarks'){
       await btn('부산').click();await wait(550)
       const map=btn('지도 열기')
       if(await map.isVisible())await map.click()
       await at('.source-map').waitFor();await focus('.map-actions');await both('map')
     }
     if(name==='flight'){await focus('.destination-plan');await both('route-options')}
     if(name==='community'){
       await btn('글쓰기').click();await at('textarea').fill('다음 비행도 함께해요')
       await both('editor')
     }
     if(name==='journal'){
       for(const [label,id] of [['집중 기록','stats'],['여행 기록','travel'],['찜한 공간','saved']]){
         await btn(label).click();await focus('.journal-nav');await both(id)
       }
     }
     if(name==='mypage'){await focus('.security');await both('security')}
     if(name==='mate'){
       await focus('.mail-stage');await both('mail');await focus('.mate-install');await both('install')}
     if(name==='avatar-studio'){
       await focus('.studio');await both('model')
       for(const [label,id] of [['꾸미기','clothes'],['보관함','inventory'],['상점','shop'],['프리셋','looks']]){
         await btn(label).click();await focus('.shelf');await both(id)
       }
     }
     if(name==='home'){await p.evaluate(()=>scrollTo(0,innerHeight*1.35));await wait(900);await both('home-scroll');await focus('.flight-chapter');await both('home-flight')}
   }
 }
}
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1120,height:720},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,colorScheme:'dark',locale:'ko-KR'})
 p.setDefaultTimeout(35000)
 p.on('pageerror',e=>errors.push(e.message.slice(0,130)))
 try{await run(b,p);assert.deepEqual(errors,[])}
 catch(e){
   if(!p.isClosed())console.error(await p.locator('button:visible').allTextContents().then(a=>a.map(s=>s.trim().slice(0,18)).slice(0,15)))
   await p.screenshot({path:dir+section+'-failure.jpg'}).catch(()=>{});throw e
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack.slice(0,700));process.exitCode=1})
