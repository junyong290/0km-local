// Matched Chrome runs. Old source is read in memory, never checked out over user files.
const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process')
const origin=process.env.REVIEW_URL||'http://127.0.0.1:18390',before=process.argv[2]==='before'
const out=path.resolve('../cabin-review',before?'matched-before':'matched-after')
fs.mkdirSync(out,{recursive:true})
async function reference(p){
 const ts=require('../../client/node_modules/typescript')
 const files=['boardingScene','cabinLight','cabinWorld','daylight','seatRadiance','aircraftSeats']
 for(const name of files){
  let src=execFileSync('git',['show','015cce7:client/src/'+name+'.ts'],{encoding:'utf8'})
  let js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
  await p.route(new RegExp('/src/'+name+'[.]ts([?].*)?$'),async r=>{
   const live=await (await r.fetch()).text(),urls=Array.from(live.matchAll(/from\s*["']([^"']+)["']/g),m=>m[1])
   let body=js.replace(/from\s*["']([^"']+)["']/g,(all,k)=>{
     const token=k.startsWith('.')?k.slice(2)+'.ts':k.replaceAll('/','_').replace('.js','')
     const url=urls.find(x=>x.split('?')[0].endsWith('/'+token+(k.startsWith('.')?'':'.js')))||urls.find(x=>x.includes(token))
     return 'from '+JSON.stringify(url||k)
   })
   await r.fulfill({contentType:'text/javascript',body})
  })
 }
 await p.route(/\/models\/aircraft-cabin-studio\.(glb|json)/,r=>r.fulfill({path:path.resolve('client/public/models/aircraft-cabin-premium.'+new URL(r.request().url()).pathname.split('.').pop())}))
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:150000,args:['--enable-precise-memory-info']})
 const p=await b.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1})
 p.setDefaultTimeout(150000)
 const c=await p.context().newCDPSession(p),data={chrome:b.version(),before,errors:[],runs:[]}
 const save=()=>fs.writeFileSync(out+'/metrics.json',JSON.stringify(data,null,2))
 p.on('pageerror',e=>{data.errors.push(e.message);console.error(e.message)})
 p.on('console',m=>{if(m.type()==='error'&&m.text().includes('Shader'))data.errors.push(m.text().slice(0,400))})
 const btn=name=>p.getByRole('button',{name,exact:true}),click=name=>btn(name).click(),wait=t=>p.waitForTimeout(t)
 const mode=m=>p.locator('[data-camera="'+m+'"] canvas').first().waitFor()
 try{
 if(before)await reference(p)
 await p.addInitScript(()=>{
  window.framesSeen=[];window.eventsSeen=[]
  requestAnimationFrame(function loop(t){framesSeen.push(t);requestAnimationFrame(loop)})
  new MutationObserver(()=>{const v=document.querySelector('[data-camera]')?.dataset.camera;if(v!==eventsSeen.at(-1)?.[0])eventsSeen.push([v,performance.now()])}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-camera']})
  document.addEventListener('click',()=>window.clicked=performance.now(),true)
  window.stats=(start,end)=>{let a=framesSeen.filter(t=>t>=start&&t<=end),ds=[...a,end].map((x,i)=>x-(a[i-1]??start)).sort((a,b)=>a-b);return {ms:end-start,fps:1000*a.length/(end-start),p95:ds[Math.floor(ds.length*.95)],max:ds.at(-1),over50:ds.filter(d=>d>50).length}}
 })
 await p.goto(origin+'/#/flight');await click('항공기 미리보기');await p.locator('.boarding-status').waitFor({state:'hidden'});await mode('exterior')
 data.readyMs=await p.evaluate(()=>performance.now()-clicked)
 await click('객실 단면 보기');await mode('cutaway')
 data.device=await p.evaluate(()=>{let cv=document.querySelector('.boarding-canvas canvas'),g=cv.getContext('webgl2');return [g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),cv.width,cv.height,devicePixelRatio]})
 for(let i=0;i<4;i++){
  await click('좌석표');await click('08A');await mode('seated');await wait(800)
  let run=await p.evaluate(()=>{let end=eventsSeen.filter(e=>e[0]==='seated').at(-1)[1];return {travel:stats(clicked,end),settle:stats(end,end+650),heap:performance.memory.usedJSHeapSize}})
  data.runs.push(run);save();console.log(i,run.travel,run.settle)
  if(i===1){
    data.pan=[]
    for(const style of ['plain','glass','glass','plain']){
      await p.locator('.boarding-bar select[aria-label="정보창 표시"]').selectOption(style)
      await wait(300)
      let start=await p.evaluate(()=>performance.now())
      await p.mouse.move(650,410);await p.mouse.down()
      for(let j=0;j<100;j++){await p.mouse.move(650+195*Math.sin(j*.08),410+35*Math.sin(j*.12));await wait(10)}
      await p.mouse.up();await wait(250)
      data.pan.push({style,...await p.evaluate(t=>stats(t,performance.now()),start)})
      save()
    }
  }
  await c.send('HeapProfiler.collectGarbage')
  run.retained=await c.send('Runtime.getHeapUsage');run.dom=await c.send('Memory.getDOMCounters');save()
  await click('객실 전체 보기');await mode('cutaway');await wait(300)
 }
 }finally{save();await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
