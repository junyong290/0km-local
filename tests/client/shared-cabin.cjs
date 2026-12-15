// Windows Chrome, isolated -Check database only. Synthetic accounts, real departure clock.
const {chromium}=require('playwright-core'),fs=require('node:fs'),path=require('node:path'),
 assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const origin='http://127.0.0.1:18390',out=path.resolve(process.argv[2]),ff=process.argv[3]||'ffmpeg'
const parallelTest=process.env.AISLE_TEST==='1'
const samples=[]
const report={steps:[],errors:[],peer:[],passed:false}
fs.mkdirSync(out,{recursive:true})
const put=(n,v)=>fs.writeFileSync(path.join(out,n),v)
function mark(s){console.log(new Date().toISOString(),s);report.steps.push(s);save()}
function save(){put('walk.json',JSON.stringify(report,null,2))}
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
   execFileSync(ff,['-loglevel','error','-y','-threads','1','-f','concat','-safe','0','-i',path.join(dir,'times.txt'),'-fps_mode','vfr','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'walk.mp4')])
   report.recordedFrames=frames.length
 }
}
async function run(){
 const b=await chromium.launch({channel:'chrome',headless:parallelTest,timeout:120000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--autoplay-policy=no-user-gesture-required']})
 report.chrome=b.version()
 // Fit both clients side by side on a single test PC. Never change the
 // renderer, DPR, interaction timing, or assertions to accommodate slower runs.
 const compact=parallelTest && process.env.AISLE_COMPACT==='1'
 const viewport=report.viewport=compact?{width:828,height:532}:{width:1360,height:850}
 const pages=[],shot=(p,n)=>p.screenshot({path:path.join(out,n+'.png'),timeout:50000})
 let stop,room
 try{
 for(const nick of ['하늘','노을']){
   const p=await b.newPage({viewport,deviceScaleFactor:1,timezoneId:'Asia/Seoul'})
   pages.push(p);p.setDefaultTimeout(85000)
   p.on('pageerror',e=>report.errors.push(e.message))
   p.on('response',async r=>{
     if(!r.url().endsWith('/cabin'))return
     if(!r.ok()){report.errors.push('cabin '+r.status());return}
     try{
       const reply=await r.json(),peer=reply.people[0]
       if(parallelTest&&peer){
         const me=r.request().postDataJSON()
         samples.push({at:Date.now(),nick,place:reply.aislePlace,waiting:reply.aisleWaiting,
           motion:me.motion,x:me.x,z:me.z,jump:me.jump??-1,peer:peer.motion,otherX:peer.x,otherZ:peer.z,peerJump:peer.jump??-1})
       }
       if(!peer)return
       if(parallelTest&&peer.outfit){
         const look=typeof peer.outfit==='string'?JSON.parse(peer.outfit):peer.outfit
         if(look.eyes==='reader'&&look.bag==='college'&&look.top==='hood'&&look.kind===(nick==='하늘'?'beagle':'snow'))(report.looks??={})[nick]=look.kind
       }
       const {seat,motion,z}=peer,last=report.peer.findLast(v=>v.viewer===nick)
       if(!last||last.motion!==motion||Math.abs(last.z-z)>.3)report.peer.push({viewer:nick,seat,motion,z})
     }catch{}
   })
   const id=randomUUID().slice(0,7)
   await api(p,'/auth/signup',{email:id+'@test.invalid',nickname:nick+id,password:randomUUID()})
 }
 const [a,g]=pages
 if(parallelTest)for(const [p,name] of [[a,'백호'],[g,'비글']]){
   const loaded=p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='GET')
   await p.goto(origin+'/#/avatar-studio');await loaded
   await p.locator('.fitting button.apply').waitFor()
   await p.locator('.crew .item').filter({hasText:name}).click()
   const saved=p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='PUT')
   await p.getByRole('button',{name:'스터디',exact:true}).click()
   await p.locator('button.apply').click()
   const response=await saved
   assert.equal(response.status(),200)
   assert.equal((await response.json()).outfit.kind,p===a?'snow':'beagle')
   await wait(1100);await shot(p,p===a?'studio-snow':'studio-beagle')
   // Drop the test-only studio context before loading two complete aircraft.
   // The saved look must be restored from the server on a fresh page.
   if(compact)await p.goto('about:blank')
 }
 const route=(await api(a,'/routes')).find(x=>x.arrivalAirport==='CJU')
 const t=Date.now()+45000
 const flight=await api(a,'/study-flights',{name:'노을을 함께 건너는 시간',zone:'UTC',local:require('./study-slot.cjs')(t),capacity:2,routeId:route.id,routeVersion:route.routeVersion})
 room='/study-flights/'+flight.id
 const info=await api(a,room)
 await api(g,room+'/accept',{revision:1,invite:info.inviteToken})
 const hostSeat=parallelTest?'01A':process.env.SIDE_VIEW==='1'?'10D':'08C'
 for(const [p,seat] of [[a,hostSeat],[g,'10C']]){
   const seatInfo=await api(p,room+'/seat',{revision:1,seat,layoutVersion:'6.0.0'})
   const ready=await api(p,room+'/ready',{revision:1,ticket:seatInfo.mine.ticket})
   assert.equal(ready.phase,'SCHEDULED');assert(!ready.mine.journeyId)
   await p.goto(origin+'/#'+room)
 }
 mark('두 좌석 준비 완료. 서버 예약 시각 대기')
 for(const p of pages)await p.locator('.sf-companions').waitFor({timeout:420000})
 const active=p=>api(p,'/me/active-state')
 const [aa,gg]=await Promise.all(pages.map(active))
 assert.equal(aa.journey.startedMs,gg.journey.startedMs);assert.equal(aa.journey.startedMs,info.departure)
 report.departure=info.departure
 mark('두 계정의 출발 시각 일치')
 await a.bringToFront()
 if(process.env.CHECK_LOOP==='1'){
   report.loop=await a.evaluate(()=>new Promise((resolve,reject)=>{
     const t=performance.now(),timer=setInterval(()=>{
       if(performance.now()-t>175000){clearInterval(timer);reject(Error('cruise loop timeout'));return}
       for(const v of document.querySelectorAll('video')){
         if(v.duration<60||!Number.isFinite(v.duration)||v.paused)continue
         const n=v.currentTime
         if(n<3&&high>62){clearInterval(timer);resolve({first,high,after:n,width:v.videoWidth,duration:v.duration,rate:v.playbackRate,frames:v.getVideoPlaybackQuality().totalVideoFrames});return}
         first??=n;high=Math.max(high,n)
       }
     },120);let first,high=0
   }))
   const after=await active(a);assert.equal(after.focus.id,aa.focus.id);assert(after.focus.focusedSeconds>aa.focus.focusedSeconds);assert.equal(after.journey.id,aa.journey.id)
   report.focusAfterLoop=after.focus.focusedSeconds;mark('순항 영상 전체 반복 후 동일 비행과 집중 기록 확인')
 }
 await wait(Math.max(0,info.departure+23000-Date.now()))
 for(const p of [g,a]){
   await p.bringToFront()
   const sw=p.locator('.air-switch')
   if(await sw.isVisible())await sw.click()
   else if(await p.getByRole('button',{name:'기내 시점'}).isVisible())await p.getByRole('button',{name:'기내 시점'}).click()
   else await p.locator('select[aria-label="시점"]').selectOption('cabin',{force:true})
   await p.locator('[data-companions="1"]').waitFor()
 }
 mark('두 화면에서 상대 좌석과 캐릭터 수신')
 // Turn the seated observer towards the aisle so the seatback doesn't hide the walker.
 await g.bringToFront()
 const cx=viewport.width/2,cy=viewport.height/2
 await g.mouse.move(cx+55,cy+2);await g.mouse.down();await g.mouse.move(cx+(hostSeat==='10D'?-129:-10),cy,{steps:10});await g.mouse.up()
 await wait(700);if(!compact)await shot(g,'friend-seated')
 await a.bringToFront()
 const button=(p,name)=>p.getByRole('button',{name})
 if(parallelTest){
   const state=(p,s)=>p.locator('[data-walk="'+s+'"]').waitFor({timeout:30000})
   await Promise.all(pages.map(p=>p.locator('.walk-start').click()))
   const both=fn=>Promise.all(pages.map(fn))
   await both(p=>state(p,'aisle'))
   for(const v of await both(active))assert.equal(v.focus.state,'PAUSED')
   mark('두 이용자 동시에 통로 진입, 개인 집중 정지')
   const until=async(test,ms)=>{
     const end=Date.now()+ms
     do{
       const left=samples.findLast(s=>s.nick==='하늘'),right=samples.findLast(s=>s.nick==='노을')
       if(left&&right&&test(left,right))return
       await wait(100)
     }while(Date.now()<end)
     assert.fail('통로 교행 중 시간 초과')
   }
   const cross=async(key,run)=>{
     if(run)await both(p=>p.keyboard.down('Shift'))
     await both(p=>p.keyboard.down(key))
     try{
       if(run){
         await wait(360)
         await both(p=>p.keyboard.press('Space'))
       }
       await until((a,g)=>Math.abs(a.z-g.z)<1.6,45000)
       await until((a,g)=>run ? a.z<g.z-1.4 : a.z>g.z+2.5,20000)
     }finally{
       await both(p=>p.keyboard.up(key))
       if(run)await both(p=>p.keyboard.up('Shift'))
     }
     await wait(500)
     await shot(a,run?'parallel-run':'parallel-walk')
   }
   await cross('w',false)
   await cross('s',true)
   for(const nick of ['하늘','노을']){
     const own=samples.filter(s=>s.nick===nick)
     for(const motion of ['walk','run']){
       assert(own.some(s=>s.motion===motion&&s.place===1))
       assert(own.some(s=>s.peer===motion))
     }
     assert(own.some(s=>s.jump>=0))
     assert(own.some(s=>s.peerJump>=0))
   }
   assert(!samples.some(s=>s.place>1||s.waiting))
   assert(samples.every(s=>!['idle','walk','run'].includes(s.motion)||Math.abs(s.x)<=.511))
   mark('두 화면에 걷기, 달리기, 점프 수신, 양방향 교행')
   for(const p of pages){
     await p.locator('.walk-pad .front-view').click()
     await state(p,'seated')
     if(p===a)await state(g,'aisle')
   }
   assert.equal((await api(a,room)).mine.seat,hostSeat)
   assert.equal((await api(g,room)).mine.seat,'10C')
   assert.deepEqual(report.looks,{'하늘':'beagle','노을':'snow'});assert.deepEqual(report.errors,[])
   report.samples=samples.length;report.passed=true
   mark('통로 동시 이용 후 양쪽 예약 좌석 유지')
   return
 }
 const walk=button(a,'휴식하며 둘러보기')
 await walk.waitFor()
 stop=await record(a);await wait(850);await walk.click()
 await a.locator('[data-walk="aisle"]').waitFor()
 await wait(1500);await shot(a,'aisle')
 await g.bringToFront();await wait(1600);await shot(g,'friend-standing')
 await a.bringToFront()
 await a.keyboard.down('w');await wait(1600);await a.keyboard.up('w')
 await a.keyboard.down('d');await wait(220);await a.keyboard.up('d')
 await a.mouse.move(674,410);await a.mouse.down();await a.mouse.move(452,487,{steps:20});await wait(520);await a.mouse.up();await wait(900)
 await a.keyboard.down('s');await wait(950);await a.keyboard.up('s')
 const paused=await active(a),other=await active(g)
 assert.equal(paused.focus.state,'PAUSED');assert.equal(other.focus.state,'FOCUS')
 await shot(g,'friend-view');await shot(a,'walking')
 await button(a,'내 좌석으로').click()
 await a.locator('[data-walk="seated"]').waitFor();await wait(1400)
 await shot(a,'returned')
 assert.equal((await active(a)).focus.state,'PAUSED')
 await stop();stop=undefined
 assert(report.peer.some(p=>p.viewer==='노을'&&p.seat===hostSeat&&p.motion==='walk'))
 assert(report.peer.some(p=>p.viewer==='하늘'&&p.seat==='10C'&&p.motion==='seated'))
 mark('친구가 보행을 수신. 복귀 후에도 본인만 휴식 유지')
 await a.reload()
 await button(a,'집중 계속하기').waitFor()
 const resumed=await active(a)
 assert.equal(resumed.journey.id,aa.journey.id);assert.equal(resumed.focus.id,aa.focus.id);assert.equal(resumed.focus.state,'PAUSED')
 assert.equal((await api(a,room)).mine.seat,hostSeat)
 await button(a,'집중 계속하기').click();await button(a,'집중 일시정지').waitFor()
 assert.equal((await active(a)).focus.state,'FOCUS')
 assert((await active(g)).focus.focusedSeconds>gg.focus.focusedSeconds)
 mark('재접속 후 같은 기록·좌석 복구 및 수동 집중 재개')
 assert.deepEqual(report.errors,[]);report.passed=true
 }catch(e){
   report.failure=e.message;console.error(e);process.exitCode=1
   for(const [i,p] of pages.entries())await shot(p,'error'+i).catch(()=>{})
 }finally{
   if(stop)await stop().catch(e=>console.error(e))
   save()
   if(parallelTest)put('samples.json',JSON.stringify(samples,null,2))
   for(const p of pages){
     try{const s=await api(p,'/me/active-state')
       if(s.journey)await api(p,'/journeys/'+s.journey.id+'/cancel',{expectedVersion:s.journey.version})
       const remaining=(await api(p,'/me/active-state')).focus
       if(remaining)await api(p,'/focus-sessions/'+remaining.id+'/end',{expectedVersion:remaining.version})
     }catch(e){console.error('synthetic cleanup',e.message)}
   }
   await b.close()
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
