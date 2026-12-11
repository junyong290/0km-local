// Run from the repository root. Uses the guest preview only.
const {chromium}=require('playwright-core'), fs=require('fs'),path=require('path')
const tag=process.argv[2]||'after', out=path.resolve('../cabin-review',tag)
fs.mkdirSync(out,{recursive:true})
async function main(){
 const browser=await chromium.launch({channel:'chrome',timeout:120000,args:['--enable-precise-memory-info','--disable-background-timer-throttling']})
 const p=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1,timezoneId:'Asia/Seoul'})
 const errors=[],runs=[],report={chrome:browser.version(),errors,runs}
 const save=()=>fs.writeFileSync(path.join(out,'measure.json'),JSON.stringify(report,null,2))
 p.setDefaultTimeout(60000)
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().split('?')[0])})
 const btn=name=>p.getByRole('button',{name,exact:true}), click=name=>btn(name).click(), wait=t=>p.waitForTimeout(t)
 const mode=m=>p.locator('[data-camera="'+m+'"] canvas').first().waitFor()
 const shot=name=>p.screenshot({path:path.join(out,name+'.jpg'),quality:94})
 try{
 if(tag==='pilot') await p.route(/aircraft-cabin-(premium|studio)\.(json|glb)(\?|$)/,r=>r.fulfill({path:path.resolve('../../work/cabin-pilot/models','aircraft-cabin-premium'+path.extname(new URL(r.request().url()).pathname))}))
 await p.addInitScript(()=>{window.starts=[];window.blocks=[];new PerformanceObserver(q=>{for(let x of q.getEntries())blocks.push([x.startTime,x.duration])}).observe({type:'longtask',buffered:true})
 const loop=t=>{starts.push(t);requestAnimationFrame(loop)};requestAnimationFrame(loop)
 document.addEventListener('click',()=>window.clicked=performance.now(),true)})
 await p.goto((process.env.REVIEW_URL||'http://127.0.0.1:18388')+'/#/flight')
 await click('항공기 미리보기');await mode('exterior');await p.locator('.boarding-status').waitFor({state:'hidden',timeout:180000});await wait(500);await click('객실 단면 보기');await mode('cutaway');await wait(400);await shot('cutaway')
 report.gpu=await p.evaluate(()=>{let c=document.querySelector('.boarding-canvas canvas'),g=c.getContext('webgl2');return [g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),c.width,c.height,devicePixelRatio]})
 for(let id of tag==='pilot'?['08A','08A']:['08A','08A','01A','03A','08A']){
 await click('좌석표');await click(id);await mode('seated');await wait(450)
 let result=await p.evaluate(()=>{let t=clicked,end=performance.now(),a=starts.filter(x=>x>=t&&x<=end),ds=a.map((x,i)=>x-(a[i-1]??t)).sort((a,b)=>a-b)
 return {elapsed:end-t,frames:a.length,fps:1000*a.length/(end-t),p95:ds[Math.floor(ds.length*.95)],max:ds.at(-1),over50:ds.filter(d=>d>50).length,heapMB:performance.memory.usedJSHeapSize/1048576,longTasks:blocks.filter(x=>x[0]>=t),deltas:ds}})
 runs.push({id,...result});save();console.log(id,result.fps,result.max,result.heapMB)
 if(runs.filter(r=>r.id===id).length===1){
 await shot(id+'-entry')
 const menu=p.locator('details.personal summary').first()
 await menu.click();await click('창밖 보기');if(await btn('창밖 보기').isVisible())await menu.click();await wait(800);await shot(id+'-window')
 if(id==='08A' && tag!=='before'){
   await p.mouse.click(641,401);await mode('seated')
   for(const sky of ['day','night','sunset']){
     await menu.click();await p.getByLabel('객실 빛',{exact:true}).selectOption(sky);await menu.click();await wait(350);await shot(id+'-'+sky)
   }
 }
 await menu.click();await click('책상 보기');if(await btn('책상 보기').isVisible())await menu.click();await wait(800)
 await p.mouse.move(815,400);await p.mouse.down();await p.mouse.move(565,456,{steps:20});await p.mouse.up();await wait(850);await shot(id+'-aisle')
 }
 await click('객실 전체 보기');await mode('cutaway');await wait(300)
 }
 }catch(e){console.log((await p.locator('body').innerText()).slice(-700));await shot('error');throw e}finally{save();await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
