const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('assert/strict')
const mode=process.argv[2],out='../final-review/'+(process.env.CAMERA_SET||'')+mode
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:process.env.CAMERA_HEADLESS==='1',timeout:120000,args:['--disable-features=CalculateNativeWinOcclusion','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']})
 try{
 const p=await b.newPage({viewport:{width:1366,height:768},deviceScaleFactor:1})
 p.setDefaultTimeout(120000)
 const errors=[],stats={},btn=name=>p.getByRole('button',{name,exact:true}),click=name=>btn(name).click(),wait=t=>p.waitForTimeout(t)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error'&&/shader|WebGLProgram/i.test(m.text()))errors.push(m.text().slice(0,500))})
 await p.addInitScript(()=>{window.times=[];window.calls=[];let count=0;for(const key of ["drawArrays","drawElements","drawArraysInstanced","drawElementsInstanced"]){const orig=WebGL2RenderingContext.prototype[key];WebGL2RenderingContext.prototype[key]=function(...a){count++;return orig.apply(this,a)}}function f(t){times.push(t);calls.push(count);count=0;requestAnimationFrame(f)}requestAnimationFrame(f)})
 const origin=process.env.CAMERA_ORIGIN||'http://127.0.0.1:18388'
 await p.bringToFront()
 stats.headless=process.env.CAMERA_HEADLESS==='1'
 stats.asset=(await (await p.request.get(origin+'/models/aircraft-cabin-studio.json')).json()).assetVersion
 await p.goto(origin+'/#/flight',{timeout:120000})
 const cam=x=>p.locator('[data-camera="'+x+'"]').waitFor()
 const snap=async n=>{await wait(600);await p.screenshot({path:out+'/'+n+'.png'})}
 const measure=async(n,fn)=>{
   const start=await p.evaluate(()=>{times=[];calls=[];return performance.now()})
   await fn()
   stats[n]=await p.evaluate(start=>{
    const ms=performance.now()-start,d=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
    const slow=d.slice(-Math.ceil(d.length*.01));return {ms,frames:d.length,draws:calls.reduce((a,b)=>a+b,0)/calls.length,low1:1000*slow.length/slow.reduce((a,b)=>a+b,0),mean:d.reduce((a,b)=>a+b,0)/d.length,heap:performance.memory?.usedJSHeapSize,fps:1000*d.length/(times.at(-1)-times[0]),max:d.at(-1),p95:d[Math.floor(d.length*.95)],over50:d.filter(x=>x>50).length}
   },start)
   console.log(n,stats[n])
 }
 let c,frames=[]
 if(mode==='film'){
   c=await p.context().newCDPSession(p)
   c.on('Page.screencastFrame',e=>{c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});let name=frames.length+'.jpg';fs.writeFileSync(out+'/'+name,Buffer.from(e.data,'base64'));frames.push({name,t:e.metadata.timestamp})})
   await c.send('Page.startScreencast',{format:'jpeg',quality:90})
 }
 const enter=async()=>{await click('항공기 미리보기');await cam('exterior');await btn('객실 단면 보기').waitFor();await p.locator('.boarding-route').first().click({timeout:3000}).catch(()=>{})}
 await measure('first',enter)
 await snap('exterior')
 stats.canvas=await p.locator('.boarding-canvas canvas').first().evaluate(el=>[el.width,el.height,el.clientWidth,el.clientHeight,devicePixelRatio])
 await measure('cutaway',async()=>{if(await btn('객실 단면 보기').isVisible())await btn('객실 단면 보기').click({timeout:8000}).catch(()=>{});await cam('cutaway')})
 await snap('cutaway')
 await p.locator('[data-class=Economy]').hover();await snap('zone-hover')
 await p.mouse.move(6,6)
 const dev=await p.context().newCDPSession(p)
 stats.gpu=await p.locator('.boarding-canvas canvas').first().evaluate(el=>{const g=el.getContext('webgl2');return g.getParameter(g.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL||g.RENDERER)})
 await measure('overview',()=>wait(4300))
 for(const k of ['Economy','Business','First']){
   await measure(k,async()=>{await p.locator('[data-class='+k+']').click();await p.locator('[data-zone='+k+'][data-arrived=true]').waitFor()})
   await wait(1200);await snap(k);for(const [x,y] of [[683,382],[630,350],[745,410],[710,295],[592,420],[800,380],[550,335],[810,310]]){
     await p.mouse.move(x,y);await wait(100)
     if(await p.locator('.seat-pin').isVisible())break
   }
   stats[k].hover=await p.locator('.seat-pin').first().textContent({timeout:500}).catch(()=>null)
   await snap(k+'-hover');await p.mouse.move(6,6)
 }
 await click('좌석표')
 await measure('seat',async()=>{await click('01A');await cam('seated')})
 await snap('window')
 await measure('cabin',()=>wait(3000))
 const profile={},done=new Promise(r=>dev.once('Tracing.tracingComplete',r))
 dev.on('Tracing.dataCollected',({value})=>{for(const e of value)if(e.dur>0){const v=profile[e.name]??={count:0,ms:0,max:0};v.count++;v.ms+=e.dur/1000;v.max=Math.max(v.max,e.dur/1000)}})
 await dev.send('Tracing.start',{categories:'devtools.timeline,gpu,blink.user_timing,v8,disabled-by-default-devtools.timeline.frame',transferMode:'ReportEvents'})
 await p.mouse.move(665,390);await p.mouse.down();await p.mouse.move(530,390,{steps:36});await p.mouse.move(665,390,{steps:36});await p.mouse.up();await dev.send('Tracing.end');await done
 fs.writeFileSync(out+'/trace-summary.json',JSON.stringify(profile,null,2))
 await p.mouse.move(663,393);await p.mouse.down();await p.mouse.move(850,384,{steps:44});await p.mouse.up()
 await snap('detail')
 await measure('look',async()=>{await p.mouse.move(770,390);await p.mouse.down();await p.mouse.move(510,395,{steps:100});await p.mouse.move(770,390,{steps:100});await p.mouse.up()})
 if(c){await c.send('Page.stopScreencast');fs.writeFileSync(out+'/frames.txt',frames.map((f,i)=>"file '"+f.name+"'\noption framerate 1000\nduration "+Math.max(.001,(frames[i+1]?.t??f.t+.05)-f.t)).join('\n'))}
 await btn('노선 목록').click()
 await measure('reentry',enter)
 for(const seat of ['02A','08A']){
   await p.goto(origin+'/#/flight?preview=1&view=seated&seat='+seat)
   await cam('seated');await wait(1300);await snap('window-'+seat)
   await p.mouse.move(665,390);await p.mouse.down();await p.mouse.move(909,390,{steps:40});await p.mouse.up();await snap('aisle-'+seat)
 }
 stats.errors=errors;stats.chrome=b.version()
 stats.media=await p.evaluate(()=>Array.from(document.querySelectorAll('video'),v=>({paused:v.paused,width:v.videoWidth})))
 await dev.send('HeapProfiler.collectGarbage')
 stats.postGC=await dev.send('Runtime.getHeapUsage')
 fs.writeFileSync(out+'/stats.json',JSON.stringify(stats,null,2));assert.deepEqual(errors,[])
 }catch(e){const p=b.contexts()[0]?.pages()[0];console.log(await p?.locator('body').innerText());await p?.screenshot({path:out+'/error.png'});throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
