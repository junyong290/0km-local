// Run only one capture at a time. No app edits, accounts, writes to the API,
// browser performance flags, screen video, tracing, or unbounded event buffers.
const {chromium}=require('playwright-core')
const fs=require('node:fs'), path=require('node:path'), http=require('node:http')
const crypto=require('node:crypto'), assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..'),client=path.join(root,'client')
const tag=process.argv[2],baseline=tag==='before'
if(!['before','after'].includes(tag))throw Error('Use before or after')
const run=process.argv.includes('--photos-only')?'photos':process.argv.includes('--natural')?'natural':process.argv.includes('--reentry-only')?'reentry':'measure'
const origin='http://127.0.0.1:18388'
const parent=path.resolve(root,'../cabin-v8-review')
const repeat=process.argv.includes('--repeat')
if(repeat && process.argv.includes('--copy-dist'))throw Error('Repeat uses the archived build')
const out=repeat?path.join(parent,'rechecks',tag+'-'+Date.now()):path.join(parent,tag)
const input=path.join(parent,'builds',tag),descriptor=path.join(input,'source.json')
const reportPath=path.join(out,run+'.json')
fs.mkdirSync(out,{recursive:true})
function hashFile(file){
  const hash=crypto.createHash('sha256'),fd=fs.openSync(file,'r'),buf=Buffer.alloc(65536)
  try{for(;;){const n=fs.readSync(fd,buf);if(!n)break;hash.update(buf.subarray(0,n))}}finally{fs.closeSync(fd)}
  return hash.digest('hex')
}
function write(file,payload,append=false){
  for(let n=0;n<4;n++){
    try{if(append)fs.appendFileSync(file,payload);else fs.writeFileSync(file,payload);return true}
    catch(e){
      if(n===3){console.error('write failed',file,e.code);return false}
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,250*(n+1))
    }
  }
}
function freeze(){
  if(baseline)throw Error('Use the already frozen b976189 baseline. Do not replace it with the current dist.')
  fs.mkdirSync(input,{recursive:true})
  const built=path.join(input,'dist-copy-'+Date.now())
  fs.cpSync(path.join(client,'dist'),built,{recursive:true,filter:f=>!/[.](mp4|webm|mov)$/i.test(f)})
  assert(write(descriptor,JSON.stringify({commit:'current production build',baseline,built,source:'provided production dist',lockSha256:hashFile(path.join(client,'package-lock.json'))})))
}
// Stream frozen static files directly to Chrome. Playwright fulfill(path)
// expands binary GLBs into base64 and keeps an extra copy in the test process.
// The isolated loopback origin forwards only read-only guest GET/HEAD requests.
async function serve(data){
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav'}
 const server=http.createServer((req,res)=>{
   try{
     const u=new URL(req.url,origin),key=decodeURIComponent(u.pathname).slice(1)||'index.html'
     if(!['GET','HEAD'].includes(req.method)||key.includes('..')||key.includes('\\')){data.blocked.push([req.method,u.pathname]);res.writeHead(403);res.end();return}
     if(key.startsWith('api/v1/') || (key.startsWith('media/')&&/[.](mp4|webm|mov)$/.test(key))){
       const headers={accept:req.headers.accept||'*/*'}
       if(req.headers.range)headers.range=req.headers.range
       const upstream=http.request(origin+u.pathname+u.search,{method:req.method,headers},r=>{
         const h={...r.headers};delete h['set-cookie']
         if(r.statusCode>=300&&r.statusCode<400){res.writeHead(403);res.end();r.resume();return}
         res.writeHead(r.statusCode,h);r.pipe(res)
       })
       upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()})
       res.on('close',()=>upstream.destroy());upstream.end();return
     }
     const file=path.join(data.built,key)
     if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
     const bytes=fs.statSync(file).size
     if(!data.assets[key])data.assets[key]={sha256:hashFile(file),bytes}
     res.writeHead(200,{'Content-Length':bytes,'Content-Type':types[path.extname(file)]||'application/octet-stream',
       'Cache-Control':'private, max-age=600','Content-Security-Policy':"connect-src 'self' data: blob:; form-action 'none'"})
     if(req.method==='HEAD')res.end()
     else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
   }catch{res.writeHead(400);res.end()}
 })
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
 return server
}
function instrument(){
  const d=window.bench={ticks:[],draws:[],blocks:[],modes:[],made:{},freed:{},renderers:[],frames:[],clicks:[]}
  // Three exposes a devtools observer. Keep weak references so QA cannot
  // retain a renderer after leaving and re-entering the preview.
  window.__THREE_DEVTOOLS__=new EventTarget()
  window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
    if(e.detail?.isWebGLRenderer)d.renderers.push(new WeakRef(e.detail))
  })
  let tick=0,last=-1,count=0
  function frame(t){tick=t;d.ticks.push(t);requestAnimationFrame(frame)}
  requestAnimationFrame(frame)
  for(const proto of [WebGL2RenderingContext.prototype,WebGLRenderingContext.prototype]){
    for(const kind of ['Buffer','Texture','Program','Framebuffer','Renderbuffer','VertexArray']){
      for(const [prefix,field] of [['create','made'],['delete','freed']]){
        const fn=proto[prefix+kind];if(!fn)continue
        proto[prefix+kind]=function(...a){const v=fn.apply(this,a);if(prefix==='create'?v:a[0])d[field][kind]=(d[field][kind]||0)+1;return v}
      }
    }
    for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
      const fn=proto[name];if(!fn)continue
      proto[name]=function(...a){
        if(last!==tick){last=tick;d.draws.push([performance.now(),1]);count=d.draws.length-1}
        else d.draws[count][1]++
        return fn.apply(this,a)
      }
    }
  }
  new PerformanceObserver(list=>{for(const e of list.getEntries())d.blocks.push([e.startTime,e.duration])}).observe({type:'longtask',buffered:true})
  document.addEventListener('click',e=>d.clicks.push([performance.now(),e.target.closest('button')?.textContent?.trim()]),true)
  new MutationObserver(records=>{for(const x of records)d.modes.push([performance.now(),x.target.getAttribute('data-camera')])})
    .observe(document,{subtree:true,attributes:true,attributeFilter:['data-camera']})
}
const rnd=n=>Math.round(n*100)/100
function stats(times,start,end){
  const t=times.filter(x=>x>=start&&x<=end)
  const gaps=t.map((x,i)=>x-(t[i-1]??start))
  if(t.length)gaps.push(end-t.at(-1))
  const sorted=[...gaps].sort((a,b)=>a-b),p=q=>rnd(sorted[Math.max(0,Math.ceil(q*sorted.length)-1)]||0)
  return {frames:t.length,fps:rnd(1000*t.length/(end-start)),p50:p(.5),p95:p(.95),max:p(1),over50:gaps.filter(n=>n>50).length,gaps:gaps.map(rnd)}
}

async function main(){
 if(process.argv.includes('--copy-dist'))freeze()
 const {manifest,...src}=JSON.parse(fs.readFileSync(descriptor))
 if(baseline)assert.equal(src.commit,'b9761898d33fd7898beea0787d5031ba2d58bb64')
 const freeMiB=()=>Math.round(require('node:os').freemem()/1048576)
 const data={...src,tag,run,origin,assets:{},errors:[],blocked:[],memory:[],samples:[],photos:[],start:new Date().toISOString(),freeMiBAtStart:freeMiB()}
 console.log(reportPath)
 const log=path.join(out,run+'-'+Date.now()+'.ndjson')
 function record(kind,value){
   const line=JSON.stringify({kind,value})+'\n'
   if(!write(log,line,true))console.log('RECOVER_ROW',line)
 }
 function save(){data.freeMiBAtSave=freeMiB();return write(reportPath,JSON.stringify(data))}
 function mark(x){data.step=x;console.log(new Date().toISOString(),x);record('step',x)}
 const server=await serve(data)
 let b
 try{
   const local='http://127.0.0.1:'+server.address().port
   b=await chromium.launch({channel:'chrome',headless:true,timeout:180000})
   const p=await b.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1,timezoneId:'Asia/Seoul',serviceWorkers:'block'})
   p.setDefaultTimeout(120000);data.chrome=b.version();record('environment',{...src,chrome:data.chrome,origin})
   p.on('pageerror',e=>data.errors.push(String(e)))
   p.on('console',m=>{if(m.type()==='error'&&/Shader|WebGL.*lost/i.test(m.text()))data.errors.push(m.text().slice(0,500))})
   p.on('response',r=>{if(r.status()>=400&&r.status()!==401&&!r.url().endsWith('favicon.ico'))data.errors.push([r.status(),r.url().split('?')[0]])})
   const c=await p.context().newCDPSession(p)
   if(run!=='photos' && run!=='natural')await p.addInitScript(instrument)
   const status=await p.request.get(local+'/api/v1/health')
   assert(status.ok(),'Start the existing personal server on 18388 first')
 const wait=ms=>p.waitForTimeout(ms),btn=name=>p.getByRole('button',{name,exact:true}),click=name=>btn(name).click()
 const mode=m=>p.locator('[data-camera="'+m+'"] canvas').first().waitFor()
 const snap=async name=>{await wait(420);await p.screenshot({path:path.join(out,name+'.png'),timeout:90000});data.photos.push(name);record("photo",{name,quality:await quality()})}
 const canvas=p.locator('.boarding-canvas canvas').first()
 const quality=()=>canvas.evaluate(cv=>{
   const gl=cv.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
   return {gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),width:cv.width,height:cv.height,
     viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,antialias:gl.getContextAttributes()?.antialias,hud:document.documentElement.dataset.hud,
     sky:document.querySelector('select[aria-label="객실 빛"]')?.value,video:[...document.querySelectorAll('video')].map(v=>[v.videoWidth,v.videoHeight])}
 })
 async function memory(name){
   const before=await c.send('Runtime.getHeapUsage')
   await c.send('HeapProfiler.collectGarbage')
   const retained=await c.send('Runtime.getHeapUsage'),dom=await c.send('Memory.getDOMCounters')
   const gl=await p.evaluate(()=>{
     const d=window.bench
     return {made:d.made,deleted:d.freed,net:Object.fromEntries(Object.keys(d.made).map(k=>[k,d.made[k]-(d.freed[k]||0)])),
       renderers:d.renderers.map(w=>w.deref()?.info).filter(Boolean).map(i=>({memory:{...i.memory},programs:i.programs.length,render:{...i.render}}))}
   })
   const m={name,before,retained,dom,gl};data.memory.push(m);record("memory",m)
 }
 async function sample(name,start,end){
   assert(end>start,'empty timing window '+name)
   const raw=await p.evaluate(([a,b])=>{const d=window.bench;return {ticks:d.ticks.filter(t=>t>=a&&t<=b),draws:d.draws.filter(([t])=>t>=a&&t<=b),blocks:d.blocks.filter(([t,n])=>t+n>=a&&t<=b),modes:d.modes.filter(([t])=>t>=a&&t<=b)}},[start,end])
   const row={name,start,end,ms:rnd(end-start),raf:stats(raw.ticks,start,end),webgl:stats(raw.draws.map(x=>x[0]),start,end),drawCalls:raw.draws.reduce((n,d)=>n+d[1],0),longTasks:raw.blocks,modes:raw.modes,quality:await quality()}
   data.samples.push(row);record("sample",row);console.log(name,row.webgl.fps,row.webgl.p95,row.webgl.max)
 }
 const time=()=>p.evaluate(()=>performance.now())
 async function enter(){
   const t=Date.now()
   await click('항공기 미리보기')
   await p.locator('.boarding-status').waitFor({state:'hidden',timeout:240000})
   await mode('exterior')
   ;(data.previewReadyMs??=[]).push(Date.now()-t)
   await wait(600)
 }
 async function cut(){await click('객실 단면 보기');await mode('cutaway');await wait(350)}
 async function sit(id){await click('좌석표');await click(id);await mode('seated');await wait(760)}
 async function back(){await click('객실 전체 보기');await mode('cutaway');await wait(400)}
 async function view(name,sky){
   const menu=p.locator('details.personal summary').first()
   await menu.click()
   if(sky)await p.locator('select[aria-label="객실 빛"]').selectOption(sky)
   await click(name)
   if(await btn(name).isVisible())await menu.click()
   await wait(850)
 }
 async function pan(style,round){
   const select=p.locator('.boarding-bar select[aria-label="정보창 표시"]').first()
   await select.selectOption(style)
   await wait(400)
   assert.equal(await p.evaluate(()=>document.documentElement.dataset.hud),style)
   const t=await time()
   await p.mouse.move(650,410);await p.mouse.down()
   const at=Date.now()
   while(Date.now()-at<4400){
     const phase=(Date.now()-at)/2200*Math.PI*2
     await p.mouse.move(650+193*Math.sin(phase),410+35*Math.sin(phase*2))
     await wait(8)
   }
   await p.mouse.move(650,410);await p.mouse.up()
   await sample('pan-'+style+'-'+round,t,await time())
   await wait(400);await memory('pan-'+style+'-'+round)
 }
 try{
   mark('guest preview')
   await p.goto(local+'/#/flight',{waitUntil:'domcontentloaded'})
   await enter()
   if(run==='measure'||run==='reentry')await memory('exterior-cold')
   if(run==='photos'){
     await snap('exterior')
     if(!baseline){
       await click('창문 배열 보기');await mode('exterior');await snap('windows')
       await click('기본 각도');await mode('exterior')
     }
   }
   await cut()
   data.gpu=await quality();record('quality',data.gpu)
   if(run==='natural'){
     await canvas.evaluate(el=>{el.dataset.previewProbe='original'})
     // Independently check real navigation without a forced GC, CDP heap
     // snapshots or WebGL instrumentation. Keep each completed step on disk.
     data.cycles=[]
     for(let i=1;i<=3;i++){
       mark('natural exit '+i)
       await sit('08A');await back()
       const start=Date.now()
       await p.locator('button[aria-label="노선 목록"]').click()
       await btn('항공기 미리보기').waitFor()
       const exitMs=Date.now()-start
       record('routesVisible',{i,exitMs})
       mark('natural return '+i)
       await enter();await cut();await sit('08A')
       const reused=await canvas.evaluate(el=>el.dataset.previewProbe==='original')
       const cycle={i,exitMs,totalMs:Date.now()-start,reused}
       data.cycles.push(cycle);record('seatedAgain',cycle);save()
       if(!baseline)assert(reused,'Expected one retained preview canvas')
       if(i<3)await back()
     }
   }
   if(run==='measure'){
     for(let i=1;i<=4;i++){
       mark('08A entry '+i)
       await sit('08A')
       const [start,end]=await p.evaluate(()=>[window.bench.clicks.filter(x=>x[1]==='08A').at(-1)?.[0],window.bench.modes.filter(x=>x[1]==='seated').at(-1)?.[0]])
       await sample('08A-entry-'+i,start,end)
       await sample('08A-settle-'+i,end,end+650)
       await memory('08A-entry-'+i)
       if(i===2){
         await view('창밖 보기','day')
         const t=await time();await wait(4000);await sample('stationary-day',t,await time());await memory('stationary-day')
         for(const [n,s] of ['plain','glass','glass','plain'].entries()){mark('pan '+s+' '+n);await pan(s,n)}
         await p.locator('.boarding-bar select[aria-label="정보창 표시"]').first().selectOption('glass')
       }
       await back()
     }
   }
   if(run==='reentry'){
     await sit('08A');await memory('reopened-0');await back()
     // Same-page unmount/re-entry checks preserve the app's normal asset cache.
     for(let n=1;n<=3;n++){
       mark('reopen '+n)
       const leaving=Date.now()
       await p.locator('button[aria-label="노선 목록"]').click({timeout:240000})
       record('leaveMs',Date.now()-leaving)
       await btn('항공기 미리보기').waitFor();await wait(600)
       const retained=await canvas.count()
       mark((retained?'collect resting ':'collect unmounted ')+n)
       await memory((retained?'resting-':'unmounted-')+n)
       await enter();await cut();await sit('08A');await memory('reopened-'+n);await back()
     }
   }
   if(run==='photos'){
     mark('alignment and seats')
     await snap('cutaway')
   for(const id of ['01A','03A','08A']){
     mark('photos '+id);await sit(id)
     await view('창밖 보기','day');await snap(id+'-window')
     await view('책상 보기','day')
     await p.mouse.move(815,400);await p.mouse.down();await p.mouse.move(565,456,{steps:20});await p.mouse.up();await wait(850);await snap(id+'-aisle')
     if(id==='08A')for(const sky of ['sunset','night']){await view('창밖 보기',sky);await snap(id+'-'+sky)}
     await back()
   }
   }
   data.pass=data.errors.length===0&&!data.blocked.length
   if(!data.pass)process.exitCode=1
   mark('done')
 }catch(e){
   data.failure=String(e);record('failure',data.failure)
   if(run==='photos')await p.screenshot({path:path.join(out,'error.png'),timeout:15000}).catch(()=>{})
   throw e
 }
 }finally{
   record('end',{assets:data.assets,errors:data.errors,blocked:data.blocked,pass:data.pass})
   const saved=save()
   if(!saved)console.log('RECOVER_REPORT',JSON.stringify(data))
   try{
     if(b){
       for(const ctx of b.contexts())await ctx.close().catch(()=>{})
       await b.close()
     }
   }finally{
     server.close();server.closeAllConnections()
     if(!saved&&!save())process.exitCode=1
   }
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
