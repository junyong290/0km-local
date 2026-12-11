// Run on the local guest preview. No reservation or account mutations.
const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),assert=require('assert/strict')
const phase=process.argv[2]||'after',before=phase==='before',out=path.resolve(process.env.ZERO_REVIEW||'../glass-boarding-review',phase)
fs.mkdirSync(out,{recursive:true})
async function main(){
 const browser=await chromium.launch({channel:'chrome',timeout:120000})
 const ctx=await browser.newContext({viewport:{width:1366,height:768},deviceScaleFactor:1})
 const p=await ctx.newPage();p.setDefaultTimeout(100000)
 // Optional asset-only comparison: both runs use today's camera and lighting.
 if(phase==='matched-old'){
   const source=path.resolve(out,'../source')
   await p.route(/\/models\/aircraft-cabin-studio\.(glb|json)(\?.*)?$/,r=>r.fulfill({path:path.join(source,path.basename(new URL(r.request().url()).pathname))}))
 }
 if(phase==='pilot')await p.route(/\/models\/aircraft-cabin-studio\.(glb|json)(\?.*)?$/,r=>r.fulfill({path:out+new URL(r.request().url()).pathname}))
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))})
 const result={browser:browser.version(),viewport:'1366×768 DPR 1',errors:[],samples:[]}
 const save=()=>fs.writeFileSync(out+'/timing.json',JSON.stringify(result,null,2))
 p.on('pageerror',e=>result.errors.push(e.message))
 const btn=n=>p.getByRole('button',{name:n,exact:true}).first()
 const click=n=>btn(n).click(),wait=n=>p.waitForTimeout(n),shot=n=>p.screenshot({path:out+'/'+n+'.png'})
 const mode=n=>p.locator('[data-scene-status="ready"] [data-camera-mode="'+n+'"]').waitFor()
 await p.addInitScript(()=>{
   localStorage.setItem('0km-hud','contrast')
   if(location.search.includes('baseline'))localStorage.setItem('0km-hud','glass')
   window.framesAt=[];window.stalls=[]
   const tick=t=>{framesAt.push(t);requestAnimationFrame(tick)};requestAnimationFrame(tick)
   new PerformanceObserver(l=>stalls.push(...l.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:'longtask'})
 })
 async function sample(name,fn){
   const start=await p.evaluate(()=>performance.now());await fn()
   const m=await p.evaluate(start=>{
     const end=performance.now(),t=framesAt.filter(x=>x>=start&&x<=end),d=t.slice(1).map((x,i)=>x-t[i]).sort((a,b)=>a-b)
     const canvas=document.querySelector('.boarding-viewport canvas')
     return {ms:Math.round(end-start),fps:+(1000*d.length/(t.at(-1)-t[0])).toFixed(1),p95:d[Math.floor(d.length*.95)],max:d.at(-1),over100:d.filter(x=>x>=100).length,longTasks:stalls.filter(x=>x[0]>=start&&x[0]<end).map(x=>x[1]),canvas:[canvas?.width,canvas?.height],heapMiB:Math.round(performance.memory.usedJSHeapSize/1048576)}
   },start)
   result.marks=await p.evaluate(()=>performance.getEntriesByType('mark').filter(x=>x.name.startsWith('boarding.')).map(x=>[x.name,Math.round(x.startTime)]))
   result.samples.push({name,...m});save();console.log(name,m.ms,m.fps,m.max)
 }
 try{
   p.on('response',async r=>{
     if(r.url().endsWith('/models/aircraft-cabin-studio.glb'))result.servedSha256=require('crypto').createHash('sha256').update(await r.body()).digest('hex')
   })
   await p.goto((process.env.STUDIO_URL||'http://127.0.0.1:18388/')+(before?'?baseline':'')+'#/flight')
   await btn('항공기 미리보기').waitFor();await shot('routes')
   for(let cycle=0;cycle<(phase==='matched-old'?1:2);cycle++){
     await sample('entry'+cycle,async()=>{await click('항공기 미리보기');await mode('exterior')})
     if(!cycle)await shot('exterior')
     await sample('open'+cycle,async()=>{const open=btn('객실 단면 보기')
       // The automatic reveal may remove the button between visibility and click.
       if(await open.isVisible())await open.click({timeout:1400}).catch(async err=>{
         if(await open.isVisible())throw err
       })
       await mode('cutaway')})
     if(!cycle)await shot('cutaway')
     for(const [id,k] of (cycle?[['01A','First']]:[['01A','First'],['02A','Business'],['08A','Economy']])){
       if(!before){
         await sample('class-'+k+cycle,async()=>{
           await p.locator('[data-class="'+k+'"]').click()
           await p.locator('[data-zone="'+k+'"][data-arrived="true"]').waitFor()
         })
         if(!cycle)await shot(k+'-zone')
       }
       await click('좌석표')
       await sample('seat-'+k+cycle,async()=>{await click(id);await mode('seated')})
       await wait(420)
       if(!cycle)await shot(k+'-seat')
       if(!cycle && phase==='after'){
         // Reproduce the original eye vector with normal mouse input, to within one pixel.
         const s=require('../../client/public/models/aircraft-cabin-studio.json').seats.find(s=>s.seatId===id)
         const [x,y,z]=s.look.map((v,i)=>v-s.camera[i])
         const dx=Math.round((1.14-Math.atan2(-x,-z))/.005)
         const dy=Math.round((-.085-Math.atan2(y,Math.hypot(x,z)))/.004)
         await p.mouse.move(660,405);await p.mouse.down()
         await p.mouse.move(660-dx,405-dy,{steps:20});await p.mouse.up()
         await wait(900);await shot(k+'-matched')
       }
       if(['pilot','profile'].includes(phase))return
       await click('객실 전체 보기');await mode('cutaway')
     }
     await p.locator('button[aria-label="노선 목록"]').click()
   }
   if(phase==='after'){
     await click('항공기 미리보기');await mode('cutaway')
     for(const k of ['First','Business','Economy']){
       await p.locator('[data-class="'+k+'"]').click()
       await p.locator('.class-intro').waitFor();await wait(255);await shot(k+'-intro')
       await p.locator('[data-zone="'+k+'"][data-arrived="true"]').waitFor()
       await click('객실 전체 보기');await p.locator('.journey-prep:not([data-zone])[data-camera=cutaway]').waitFor()
     }
   }
   result.legacy=await p.evaluate(()=>localStorage.getItem('0km-hud'));save()
 }catch(e){console.log(await p.locator('body').innerText().then(t=>t.slice(-600)),result.errors);await shot('failure');throw e}
 finally{save();await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
