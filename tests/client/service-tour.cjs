// Run from repo root against the separate check DB. Never use personal cookies.
const {chromium}=require('playwright-core'),fs=require('fs'),{randomUUID}=require('crypto'),assert=require('node:assert/strict')
const base='http://127.0.0.1:18390',out='work/service/'+(process.argv[2]||'after')
fs.mkdirSync(out,{recursive:true})
const data={pages:{},entries:[],errors:[]}
const save=()=>fs.writeFileSync(out+'/timing.json',JSON.stringify(data,null,2))
function observe(src){
 src=src.replace('model = main.value.scene;', 'window.parsed=performance.now();model = main.value.scene;')
   .replace('await renderer.compileAsync(scene, camera);','{window.compiling=performance.now();await renderer.compileAsync(scene, camera);window.compiled=performance.now()}')
 const start=src.lastIndexOf('renderer.render(scene, camera)')
 assert(start>0)
 return src.slice(0,start)+`
 window.probe={scene,layout,renderer,camera,avatars,selfId,THREE};
 const t=window.times??={frames:[]};t.drawStart??=performance.now()
 renderer.render(scene,camera)
 t.drawEnd??=performance.now()
 if(avatars.get(selfId)) t.actor??=performance.now()
 if(t.actor)t.frames.push(performance.now())
 `+src.slice(start+'renderer.render(scene, camera)'.length)
}
;(async()=>{
const b=await chromium.launch({channel:'chrome',timeout:90000})
const p=await b.newPage({viewport:{width:1366,height:800},colorScheme:'light',locale:'ko-KR'})
p.setDefaultTimeout(35000)
const shot=name=>p.screenshot({path:out+'/'+name+'.jpg',quality:91}),wait=n=>p.waitForTimeout(n),cdp=await p.context().newCDPSession(p)
try{
 await cdp.send('Performance.enable')
 const req=p.request,csrf=(await(await req.get(base+'/api/v1/auth/csrf')).json()).token
 const r=await req.post(base+'/api/v1/auth/signup',{headers:{'X-CSRF-TOKEN':csrf,'Idempotency-Key':randomUUID()},data:{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:'여행자'+randomUUID().slice(0,4)}})
 assert(r.ok(),'check signup '+r.status())
 p.on('pageerror',e=>data.errors.push(e.name))
 p.on('requestfailed',r=>{if(/models\//.test(r.url()))data.errors.push(new URL(r.url()).pathname)})
 await p.goto(base+'/#/',{waitUntil:'domcontentloaded'})
 await p.locator('.landing-hero').waitFor({state:'attached'})
 data.home=await p.evaluate(()=>Math.round(performance.now()))
 await p.locator('.overture').waitFor({state:'detached'})
 await wait(550)
 await shot('home')
 const now=()=>p.evaluate(()=>performance.now())
 const go=async (path,selector,label=path)=>{
 const t=await now()
 await p.evaluate(s=>location.hash='/'+s,path)
 await p.locator(selector).first().waitFor()
 const dom=await now()
 const banner=await p.evaluate(async selector=>{
 const im=document.querySelector('.edition img,.hero-img,.detail-art img,.mate-hero img')
 if(!im)return null
 await im.decode().catch(()=>{})
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
 return Math.round(performance.now())
 },selector)
 data.pages[label]={dom:Math.round(dom-t),image:banner?Math.round(banner-t):null}
 await wait(600);await shot(label);save()
 }
 if(!process.env.ENTRY_ONLY){
 for(const [key,selector] of Object.entries({community:'.salon-search',journal:'.focus-summary',mate:'.mate-wrap','avatar-studio':'.orbit[aria-busy=false]',flight:'.destination-picker',landmarks:'.source-grid article'})){
 await go(key,selector);console.log(key,data.pages[key])
 }
 }
 await go('explore','.space-card a.cardimage')
 const route=/\/scene\.ts(?:\?|$)/
 await p.route(route,async r=>{let v=await r.fetch();await r.fulfill({response:v,body:observe(await v.text())})})
 for(const mode of ['cold','warm']){
 if(mode==='warm')await go('explore','.space-card a.cardimage','return')
 await p.evaluate(()=>{window.times=undefined;window.probe=undefined;performance.clearResourceTimings()})
 const a=p.locator('.cardimage[href*="gwangalli"]')
 await a.scrollIntoViewIfNeeded()
 const t=await now();await a.click()
 const enter=p.locator('.detail-panel .btn.dark')
 await enter.waitFor()
 const detail=await now()
 await wait(900);await shot(mode+'-detail')
 await enter.hover();const click=await now();await enter.click()
 await p.waitForFunction(()=>window.times?.actor)
 if(mode==='cold')await p.unroute(route)
 const entry=await p.evaluate(({click,t,detail})=>{
 const {actor,drawStart,drawEnd}=window.times
 return {glbParsed:Math.round(window.parsed-click),compileMs:Math.round(window.compiled-window.compiling),detail:Math.round(detail-t),reading:Math.round(click-detail),drawStart:Math.round(drawStart-click),first:Math.round(drawEnd-click),actor:Math.round(actor-click),requests:performance.getEntriesByType('resource').filter(x=>/api\/v1|\.glb|models.*json/.test(x.name)).map(x=>[new URL(x.name).pathname.split('/').pop(),Math.round(x.startTime-click),Math.round(x.duration),x.transferSize])}
 },{click,t,detail})
 data.entries.push(entry);console.log(mode,JSON.stringify(entry));save()
 const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
 const m=await metrics();await p.evaluate(()=>window.times.frames=[])
 await p.keyboard.down('w');await wait(1100);await p.keyboard.up('w');await wait(2500)
 const n=await metrics()
 Object.assign(entry,await p.evaluate(()=>{
 const f=window.times.frames,d=f.slice(1).map((x,i)=>x-f[i]).sort((a,b)=>a-b)
 const {renderer}=window.probe
 return {fps:+(1000*d.length/(f.at(-1)-f[0])).toFixed(1),p95:Math.round(d[Math.floor(d.length*.95)]),worst:Math.round(d.at(-1)),over50:d.filter(v=>v>50).length,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,gpuBuffers:renderer.info.memory}
 }),{mainThreadPct:Math.round(100*(n.TaskDuration-m.TaskDuration)/(n.Timestamp-m.Timestamp)),heapMB:Math.round(n.JSHeapUsedSize/1048576)})
 save();await shot(mode+'-walk')
 if(mode==='cold'){
 await p.getByRole('button',{name:'좌석 목록'}).click()
 let s=await now();await p.getByLabel('seat_001 좌석',{exact:true}).click()
 await p.getByRole('button',{name:'일어나기'}).waitFor()
 entry.walkAndSit=Math.round(await now()-s);save()
 await wait(1600);await shot('seat')
 await p.getByRole('button',{name:'일어나기'}).click();await wait(1400)
 }
 }
 console.log(data.errors)
} catch(e){console.log(e.message.slice(0,360),p.url().split('#')[1]?.split('?')[0]);await shot('error');process.exitCode=1}finally{save();await b.close()}
})().catch(e=>{console.log(e.name);process.exitCode=1})
