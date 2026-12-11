// Windows Chrome, isolated -Check database only. Synthetic accounts, real departure clock.
const {chromium}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),
 assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const origin='http://127.0.0.1:18390',out=path.resolve(process.argv[2]),ff=process.argv[3]||'ffmpeg'
const report={steps:[],errors:[],peer:[],passed:false}
fs.mkdirSync(out,{recursive:true})
const put=(n,v)=>fs.writeFileSync(path.join(out,n),v)
function mark(s){console.log(new Date().toISOString(),s);report.steps.push(s);save()}
function save(){put('exit.json',JSON.stringify(report,null,2))}
async function api(p,url,body){
 const req=p.context().request,headers={}
 if(body){headers['X-CSRF-TOKEN']=(await (await req.get(origin+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(origin+'/api/v1'+url,{method:body?'POST':'GET',headers,data:body})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status()+' '+(await r.text()).slice(0,100))
 return (await r.text())?r.json():null
}
const wait=n=>new Promise(r=>setTimeout(r,n))
async function record(p){
 const dir=path.join(out,'frames');fs.mkdirSync(dir,{recursive:true})
 const c=await p.context().newCDPSession(p),frames=[]
 c.on('Page.screencastFrame',f=>{
   c.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
   const t=f.metadata.timestamp
   if(frames.length&&t-frames.at(-1).t<.051)return
   const name=frames.length+'.jpg';fs.writeFileSync(path.join(dir,name),Buffer.from(f.data,'base64'));frames.push({name,t})
 })
 await c.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:1360,maxHeight:850,everyNthFrame:1})
 return async()=>{
   await c.send('Page.stopScreencast');await c.detach()
   if(frames.length<2)return
   const list=frames.map((f,i)=>"file '"+f.name+"'\nduration "+Math.max(.01,(frames[i+1]?.t??f.t+.8)-f.t)).join('\n')
   fs.writeFileSync(path.join(dir,'times.txt'),list+"\nfile '"+frames.at(-1).name+"'\n")
   execFileSync(ff,['-loglevel','error','-y','-threads','1','-f','concat','-safe','0','-i',path.join(dir,'times.txt'),'-fps_mode','vfr','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'exit.mp4')])
   report.recordedFrames=frames.length
 }
}
async function run(){
 const b=await chromium.launch({channel:'chrome',headless:false,timeout:120000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--autoplay-policy=no-user-gesture-required']})
 report.chrome=b.version()
 const pages=[],shot=(p,n)=>p.screenshot({path:path.join(out,n+'.png'),timeout:50000})
 let stop,room,login
 try{
 for(const nick of ['하늘','노을']){
   const p=await b.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1,timezoneId:'Asia/Seoul'})
   pages.push(p);p.setDefaultTimeout(46000)
   p.on('pageerror',e=>report.errors.push(e.message))
   p.on('response',async r=>{
     if(!r.url().endsWith('/cabin'))return
     if(!r.ok()){report.errors.push('cabin '+r.status());return}
     try{
       const peer=(await r.json()).people[0]
       if(!peer)return
       if(nick==='노을' && peer.outfit?.color)report.peerColor=peer.outfit.color;const {seat,motion,z}=peer,last=report.peer.findLast(v=>v.viewer===nick)
       if(!last||last.motion!==motion||Math.abs(last.z-z)>.3)report.peer.push({viewer:nick,seat,motion,z})
     }catch{}
   })
   const id=randomUUID().slice(0,7)
   const user={email:id+'@test.invalid',nickname:nick+id,password:randomUUID()};login??=user;await api(p,'/auth/signup',user)
 }
 const [a,g]=pages

 const button=(p,name)=>p.getByRole('button',{name,exact:true})
 const go=async(p,path)=>{await p.goto(origin+'/#'+path);await p.bringToFront()}
 await go(a,'/avatar-studio')
 await a.locator('.atelier .items .item').first().waitFor()
 const original=await api(a,'/me/wardrobe')
 await button(a,'상의 색').click()
 const items=a.locator('.items .item:not(:disabled)')
 await items.nth(1).click();await items.nth(3).click();await button(a,'취소').click()
 assert.deepEqual((await api(a,'/me/wardrobe')).outfit,original.outfit)
 await items.nth(1).click();await items.nth(3).click()
 await a.route('**/me/wardrobe',rt=>rt.request().method()==='PUT'?rt.fulfill({status:503,json:{code:'OFFLINE'}}):rt.continue(),{times:1})
 await button(a,'저장하기').click();await wait(600)
 assert.equal(await items.nth(3).getAttribute('aria-pressed'),'true')
 assert.deepEqual((await api(a,'/me/wardrobe')).outfit,original.outfit)
 await button(a,'저장하기').click();await a.getByText(/저장했습니다. 입장한/).waitFor()
 const saved=(await api(a,'/me/wardrobe')).outfit
 assert.notEqual(saved.color,original.outfit.color)
 await button(a,'확대').click();await button(a,'정면으로').click()
 await a.evaluate(()=>window.scrollTo(0,0));await wait(1200);await shot(a,'studio')
 const layers=require('./study-layers.cjs')
 put('header.html',await layers(a,'.topbar'))
 put('studio.html',await layers(a,'.atelier','data:image/png;base64,'+(await a.locator('.orbit canvas').screenshot()).toString('base64')))
 await api(a,'/auth/logout',{});await api(a,'/auth/login',login)
 await a.reload();await button(a,'상의 색').click()
 await a.locator('.items .item[aria-pressed=true]').waitFor()
 assert.deepEqual((await api(a,'/me/wardrobe')).outfit,saved)
 await go(a,'/mypage');await a.locator('.identity canvas').waitFor();await wait(1000);await shot(a,'profile')
 await a.setViewportSize({width:390,height:844});await a.locator('.identity a').first().click()
 await a.locator('.atelier canvas').waitFor();await a.locator('.nav-toggle').click()
 assert(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot(a,'mobile')
 await a.setViewportSize({width:1360,height:850})
 mark('스튜디오 취소, 503 후 재저장, 재로그인, 프로필, 모바일 메뉴')
 const route=(await api(a,'/routes')).find(x=>x.arrivalAirport==='CJU')
 const t=Date.now()+24000
 const flight=await api(a,'/study-flights',{name:'노을을 함께 건너는 시간',zone:'UTC',local:new Date(t).toISOString().slice(0,19),capacity:2,routeId:route.id,routeVersion:route.routeVersion})
 room='/study-flights/'+flight.id
 const info=await api(a,room)
 await api(g,room+'/accept',{revision:1,invite:info.inviteToken})
 const hostSeat='03C'
 for(const [p,seat] of [[a,hostSeat],[g,'03D']]){
   const seatInfo=await api(p,room+'/seat',{revision:1,seat,layoutVersion:'6.0.0'})
   const ready=await api(p,room+'/ready',{revision:1,ticket:seatInfo.mine.ticket})
   assert.equal(ready.phase,'SCHEDULED');assert(!ready.mine.journeyId)
   await p.goto(origin+'/#'+room)
 }
 mark('두 좌석 준비 완료. 서버 예약 시각 대기')
 for(const p of pages)await p.locator('.sf-companions').waitFor({timeout:350000})
 const active=p=>api(p,'/me/active-state')
 const [aa,gg]=await Promise.all(pages.map(active))
 assert.equal(aa.journey.startedMs,gg.journey.startedMs);assert.equal(aa.journey.startedMs,info.departure)
 report.departure=info.departure
 mark('두 계정의 출발 시각 일치')
 await a.bringToFront()

 for(const p of [g,a]){
   await p.bringToFront();await p.locator('.air-switch').click()
   await p.locator('[data-companions="1"]').waitFor()
 }
 await button(a,'휴식하며 둘러보기').click({timeout:70000})
 await a.locator('[data-walk="aisle"]').waitFor()
 await wait(700)
 const paused=await active(a);assert.equal(paused.focus.state,'PAUSED')
 await button(a,'영상 설정').click()
 await a.locator('.air-wardrobe').click()
 await button(a,'상의 색').click();await items.nth(1).click();await button(a,'저장하기').click()
 await a.getByText(/저장했습니다. 입장한/).waitFor()
 const changed=(await api(a,'/me/wardrobe')).outfit
 await a.getByText(/진행 중인 비행으로 돌아가기/).click()
 await a.locator('[data-walk="aisle"]').waitFor()
 for(let i=0;i<50&&report.peerColor!==changed.color;i++)await wait(200)
 assert.equal(report.peerColor,changed.color)
 mark('기내 편집 후 통로 위치 유지 및 친구 의상 수신')
 await g.bringToFront();await g.mouse.move(710,420);await g.mouse.down();await g.mouse.move(885,420,{steps:12});await g.mouse.up();await wait(700);await shot(g,'peer')
 await a.bringToFront()
 await button(a,'비행 나가기').click();await button(a,'계속 비행하기').click()
 assert.equal((await active(a)).journey.id,aa.journey.id)
 stop=await record(a)
 await a.keyboard.down('w')
 try{await a.locator('.exit-hint').waitFor({timeout:27000});await wait(950)}finally{await a.keyboard.up('w')}
 await wait(500);await shot(a,'door')
 await wait(650);await a.keyboard.press('e');await button(a,'계속 비행하기').waitFor();await button(a,'계속 비행하기').click();await a.locator('.exit-hint').click();await button(a,'계속 비행하기').waitFor();await shot(a,'confirm');put('confirm.html',await layers(a,'dialog[open]'));await wait(700)
 const endpoint='/journeys/'+aa.journey.id,leave=endpoint+'/exit'
 await a.route('**'+leave,async rt=>{const res=await rt.fetch();assert(res.ok());await wait(240);await rt.abort('failed')},{times:1})
 await button(a,'기록 저장하고 나가기').dblclick({delay:55})
 await a.locator('.descent .ready').waitFor({timeout:16000});await wait(1750);await shot(a,'descent')
 await a.getByText('이번 비행의 집중 기록').waitFor();await wait(1000);await shot(a,'summary');put('summary.html',await layers(a,'.summary'))
 await stop();stop=undefined
 const [one,two]=await Promise.all([api(a,leave,{}),api(a,leave,{})])
 assert.equal(one.state,'LEFT');assert.equal(one.leftMs,two.leftMs);assert.equal(one.focusedMs,two.focusedMs)
 assert.equal(Math.floor(one.focusedMs/1000),paused.focus.focusedSeconds)
 assert.deepEqual(one.exitOutfit,changed)
 await a.reload();await a.getByText('이번 비행의 집중 기록').waitFor();await wait(350)
 assert.equal(await a.locator('video,audio,canvas').count(),0)
 const hist=(await api(a,'/me/travel-records')).filter(t=>t.id===one.id)
 assert.equal(hist.length,1);assert.equal(hist[0].state,'LEFT');assert.equal(hist[0].seat,hostSeat)
 const survivor=await api(g,room),other=await active(g)
 assert(survivor.host&&survivor.count===1&&survivor.arrival===info.arrival)
 assert.equal(other.journey.id,gg.journey.id);assert.equal(other.focus.state,'FOCUS')
 assert(other.focus.focusedSeconds>gg.focus.focusedSeconds)
 assert(!(await active(a)).journey);assert(!(await active(a)).focus)
 await g.bringToFront();await wait(1200);await shot(g,'survivor')
 report.host={state:one.state,pausedSeconds:paused.focus.focusedSeconds,storedMs:one.focusedMs,rows:hist.length,seat:hist[0].seat}
 report.friend={state:other.focus.state,before:gg.focus.focusedSeconds,after:other.focus.focusedSeconds,host:survivor.host,sameArrival:true}
 mark('방장 휴식 퇴장, 응답 유실, 중복 요청, 새로고침, 동행 집중과 위임')
 await g.locator('.air-switch').click()
 await button(g,'비행 나가기').click();await button(g,'기록 저장하고 나가기').click()
 await button(g,'연출 건너뛰기 →').click();await g.getByText('이번 비행의 집중 기록').waitFor()
 const last=await api(g,'/journeys/'+gg.journey.id)
 assert.equal(last.state,'LEFT');assert(last.focusedMs>=other.focus.focusedSeconds*1000)
 assert.equal((await api(g,'/study-flights')).length,0)
 report.lastMs=last.focusedMs;mark('영상 HUD에서 집중 중 종료, 건너뛰기, 마지막 방 정리')
 await a.bringToFront()
 mark('친구의 개인 종료 완료')
 const replay=async()=>{
   await a.evaluate(id=>history.replaceState({...history.state,descent:id},''),one.id)
   await a.reload()
 }
 await a.emulateMedia({reducedMotion:'reduce'});await replay()
 await a.locator('.summary').waitFor();assert.equal(await a.locator('.descent').count(),0)
 await a.emulateMedia({reducedMotion:'no-preference'})
 await a.route('**/media/manifest.json',r=>r.fulfill({json:{assets:[{role:'descent-background',status:'READY',usageRightsConfirmed:true,path:'/media/missing-background.mp4'}],scenes:{descent:{status:'READY'}}}}))
 await a.route('**/media/missing-background.mp4',r=>r.fulfill({status:503}))
 await replay();await a.locator('.descent .ready').waitFor();await a.locator('.summary').waitFor()
 await a.route('**/models/descent.glb',r=>r.abort())
 await replay();await a.locator('.summary').waitFor()
 assert.equal((await api(a,endpoint)).leftMs,one.leftMs)
 mark('같은 종료 영수증 재표시로 동작 줄이기, 배경 영상 503, GLB 실패 확인')
 await go(a,'/journal');await a.getByText('여행 기록',{exact:true}).first().click()
 await a.getByText(/중도 종료/).first().waitFor();await shot(a,'journal')
 await g.close();const cdp=await a.context().newCDPSession(a)
 report.resources=[]
 for(let i=0;i<3;i++){
   await go(a,'/avatar-studio');await a.locator('.atelier canvas').waitFor();await wait(500)
   await go(a,'/journal');await a.getByText('여행 기록',{exact:true}).first().waitFor();await wait(300)
   await cdp.send('HeapProfiler.collectGarbage')
   const sample=await a.evaluate(()=>({media:document.querySelectorAll('canvas,video,audio').length}))
   sample.heap=(await cdp.send('Runtime.getHeapUsage')).usedSize
   sample.listeners=(await cdp.send('Memory.getDOMCounters')).jsEventListeners
   assert.equal(sample.media,0);report.resources.push(sample)
 }
 await cdp.detach();mark('스튜디오 세 차례 재진입 후 미디어와 힙 측정')
 const spaces=await api(a,'/spaces'),cafe=spaces.find(s=>s.ready && !/louvre/i.test(s.slug))
 await go(a,'/spaces/'+cafe.slug)
 await button(a,'공간 입장').click()
 await a.locator('.room canvas').first().waitFor()
 const membership=(await active(a)).membership
 const snapshot=await api(a,'/rooms/'+membership.roomId+'/snapshot')
 const actor=snapshot.members.find(m=>m.id===membership.id)
 assert.equal(JSON.parse(actor.outfit).color,changed.color)
 await wait(2200);await a.keyboard.down('w');await wait(1900);await a.keyboard.up('w');await wait(650);await shot(a,'cafe')
 await a.locator('.room-atelier').click();await a.getByText(/공간으로 돌아가기/).click()
 await a.locator('.room canvas').first().waitFor()
 assert.equal((await active(a)).membership.id,membership.id)
 await a.getByRole('button',{name:'공간 나가기'}).click()
 report.cafe=cafe.slug;report.passed=true;mark('카페 저장 외형 및 옷장 왕복 후 같은 입장 유지')
 }catch(e){for(const [i,p] of pages.entries()){if(p.isClosed())continue;console.log(p.url().split('?')[0],(await p.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-280));await shot(p,'failure'+i).catch(()=>{})}throw e}
 finally{if(stop)await stop().catch(()=>{});save();await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
