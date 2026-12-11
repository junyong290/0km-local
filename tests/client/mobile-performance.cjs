// Read-only previews on the comparison server. CDP touch input, no account.
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const origin=process.env.CAMERA_ORIGIN
assert.equal(origin,'http://127.0.0.1:18446')
const out='../final-review/mobile-'+process.argv[2]
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:120000})
 try{
 const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})
 const dev=await p.context().newCDPSession(p),stats={chrome:browser.version(),errors:[]}
 p.setDefaultTimeout(90000)
 p.on('pageerror',e=>{stats.errors.push(e.message);console.log(e.message.slice(0,150))})
 p.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname.slice(0,70))})
 p.on('framenavigated',f=>console.log('view',f.url().split('#').pop().slice(0,65)))
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,130))})
 await p.addInitScript(()=>{window.frames75=[];function f(t){frames75.push(t);requestAnimationFrame(f)}requestAnimationFrame(f)})
 const wait=t=>p.waitForTimeout(t),btn=name=>p.getByRole('button',{name,exact:true}),snap=name=>p.screenshot({path:out+'/'+name+'.png'})
 const save=()=>fs.writeFileSync(out+'/stats.json',JSON.stringify(stats,null,2))
 async function measure(name,fn){
   const start=await p.evaluate(()=>{frames75=[];return performance.now()})
   await fn()
   stats[name]=await p.evaluate(start=>{
     const t=frames75,d=t.slice(1).map((v,i)=>v-t[i]).sort((a,b)=>a-b),tail=d.slice(-Math.ceil(d.length*.01))
     return {ms:performance.now()-start,fps:1000*d.length/(t.at(-1)-t[0]),low1:1000*tail.length/tail.reduce((a,b)=>a+b,0),p95:d[Math.floor(.95*d.length)],max:d.at(-1),canvas:Array.from(document.querySelectorAll('canvas')).map(c=>[c.width,c.height])}
   },start)
   save();console.log(name,Math.round(stats[name].ms))
 }
 const touch=(type,x,y)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
 await p.goto(origin+'/#/explore')
 // The shared nav mounts before the lazy initial route resolves. Wait for
 // that route to commit so it cannot replace the measured hash navigation.
 await p.locator('.wrap.explore').waitFor()
 await dev.send('Network.enable')
 await dev.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1250000,uploadThroughput:625000})
 await measure('room',async()=>{
   await p.evaluate(()=>location.hash='/rooms/hangang-sunset?preview=1')
   await p.locator('.viewport canvas').waitFor()
   await p.locator('.room-loading').waitFor({state:'hidden'})
   await p.locator('.joystick').waitFor()
   // Include the initial draw (and shader preparation) for both revisions.
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
 })
 stats.models=await p.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('.glb')).map(e=>[new URL(e.name).pathname,e.encodedBodySize,e.decodedBodySize,e.duration]))
 await dev.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
 await wait(1000);await snap('room')
 const box=await p.locator('.joystick').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
 await measure('walk',async()=>{
   for(const d of [-1,1]){await touch('touchStart',x,y);await touch('touchMove',x+10,y+d*30);await wait(1750);await touch('touchEnd');await wait(180)}
 })
 await snap('walk')
 await btn('좌석 목록').tap()
 await measure('chair',async()=>{await p.locator('.seat-grid button').first().tap();await btn('시점 나가기').waitFor();await wait(2100)})
 await snap('chair')
 await btn('시점 나가기').tap()
 await p.locator('.joystick').waitFor()
 await p.goto(origin+'/#/flight')
 await btn('항공기 미리보기').tap()
 await btn('객실 단면 보기').waitFor()
 await measure('cutaway',async()=>{await btn('객실 단면 보기').tap();await p.locator('[data-camera="cutaway"]').waitFor()})
 await btn('좌석표').tap()
 await measure('seat',async()=>{await btn('01A').tap();await p.locator('[data-camera="seated"]').waitFor()})
 await snap('seat')
 await measure('look',async()=>{await touch('touchStart',265,390);for(let i=0;i<70;i++){await touch('touchMove',265-i*2,390);await wait(12)}await touch('touchEnd');await wait(350)})
 await snap('look')
 save();assert.deepEqual(stats.errors,[])
 }catch(e){
   const page=browser.contexts()[0]?.pages()[0]
   if(page){console.error((await page.locator('body').innerText()).slice(0,250));await page.screenshot({path:out+'/failure.png',timeout:5000}).catch(()=>{})}
   throw e
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
