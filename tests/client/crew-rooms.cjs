// Isolated accounts only. Exercise persisted selection and touch navigation.
const {chromium}=require('playwright-core'),assert=require('assert/strict'),fs=require('fs'),{randomUUID}=require('crypto')
const base='http://127.0.0.1:18390',dir=process.env.ATELIER?'work/figure22':'../crew-review',results=[]
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:120000})
 try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2})
 p.setDefaultTimeout(90000)
 const errors=[];p.on('pageerror',e=>errors.push(e.message))
 const req=p.context().request,csrf=(await (await req.get(base+'/api/v1/auth/csrf')).json()).token
 const account=await req.post(base+'/api/v1/auth/signup',{headers:{'X-CSRF-TOKEN':csrf,'Idempotency-Key':randomUUID()},data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:'동행'+randomUUID().slice(0,5)}})
 assert(account.ok())
 const wait=t=>p.waitForTimeout(t),snap=n=>p.screenshot({path:dir+'/'+n+'.jpg',quality:87}),btn=name=>p.getByRole('button',{name,exact:true})
 // Observe the rendered actor and first stall door only in this test browser.
 await p.route(/\/scene\.ts(?:\?|$)/,async route=>{
   const r=await route.fetch(),src=await r.text(),i=src.lastIndexOf('renderer.render(scene, camera)')
   assert(i>0)
   await route.fulfill({response:r,body:src.slice(0,i)+`{
     const a=avatars.get(selfId),b=booths.get('seat_001')
     if(a)(window.motion??=[]).push({p:a.model.position.toArray(),door:b?.door?.rotation.y})
   }\n`+src.slice(i)})
 })
 const dev=await p.context().newCDPSession(p)
 const touch=(type,x,y)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
 for(const [k,n] of Object.entries(process.env.ATELIER?{hamster:'햄스터',beagle:'비글'}:{girl:'이솔',giraffe:'기린',sheep:'모리',boy:'하루'})){
   await p.goto(base+'/#/avatar-studio')
   const item=p.locator('.crew button.item').filter({hasText:n})
   await p.locator('button.apply').waitFor()
   await p.locator('.orbit[aria-busy=false]').waitFor()
   await item.tap()
   await p.locator('.crew button[aria-pressed=true]').filter({hasText:n}).waitFor()
   await p.locator('.orbit[aria-busy=false]').waitFor()
   if(process.env.ATELIER)await btn('스터디').tap()
   const saved=p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='PUT')
   await btn('저장하기').tap()
   assert.equal((await (await saved).json()).outfit.kind,k)
   await p.reload()
   await p.locator('.crew button[aria-pressed=true]').filter({hasText:n}).waitFor()
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   await p.evaluate(()=>scrollTo(0,0));await wait(1000);await snap('mobile-'+k)
   await p.goto(base+'/#/rooms/hangang-sunset?preview=1')
   const joy=p.locator('.joystick');await joy.waitFor();await p.locator('.room-loading').waitFor({state:'hidden'})
   const box=await joy.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
   await p.evaluate(()=>window.motion=[])
   await touch('touchStart',x,y);await touch('touchMove',x+10,y-30);await wait(1250);await touch('touchEnd')
   await wait(500);await snap('cafe-'+k)
   const moved=await p.evaluate(()=>Math.hypot(...motion[0].p.map((v,i)=>v-motion.at(-1).p[i])))
   assert(moved>.1,'joystick must translate the actor')
   await btn('좌석 목록').tap();await p.locator('.seat-grid button').first().tap()
   await btn('시점 나가기').waitFor();await wait(1800);await snap('chair-'+k)
   await btn('시점 나가기').tap();await joy.waitFor()
   await p.goto(base+'/#/rooms/louvre-secret-study?preview=1')
   await joy.waitFor();await p.locator('.room-loading').waitFor({state:'hidden'})
   await btn('좌석 목록').tap();await p.evaluate(()=>window.motion=[])
   await p.locator('.seat-grid button').first().tap();await btn('시점 나가기').waitFor()
   await wait(3200);await snap('booth-'+k)
   await btn('시점 나가기').tap();await joy.waitFor();await wait(3100)
   const door=await p.evaluate(()=>{
     const a=motion.filter(s=>Number.isFinite(s.door)),closed=a[0].door
     let opens=0,open=false
     for(const s of a){
       const angle=Math.abs(s.door-closed)
       if(angle>1&&!open){opens++;open=true}
       if(angle<.1)open=false
     }
     return {opens,closed:!open,travel:Math.max(...a.map(s=>Math.hypot(...s.p.map((v,i)=>v-a.at(-1).p[i]))))}
   })
   assert(door.opens===2&&door.closed&&door.travel>.4,JSON.stringify(door))
   results.push({kind:k,saved:true,reloaded:true,moved,seatAndReturn:true,door})
   fs.writeFileSync(dir+'/rooms.json',JSON.stringify({results,errors},null,2));console.log(k)
 }
 assert.deepEqual(errors,[])
 }catch(e){const p=b.contexts()[0]?.pages()[0];await p?.screenshot({path:dir+'/room-error.png'}).catch(()=>{});throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
