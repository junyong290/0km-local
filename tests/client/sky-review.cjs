const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('assert/strict')
const mode=process.argv[2],out='../access-sky/'+mode
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:false})
 try{
 const p=await b.newPage({viewport:{width:1366,height:768},deviceScaleFactor:1})
 p.setDefaultTimeout(120000)
 const errors=[],stats={},btn=name=>p.getByRole('button',{name,exact:true}),click=name=>btn(name).click(),wait=t=>p.waitForTimeout(t)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error'&&/shader|WebGLProgram/i.test(m.text()))errors.push(m.text().slice(0,500))})
 await p.addInitScript(()=>{window.times=[];function f(t){times.push(t);requestAnimationFrame(f)}requestAnimationFrame(f)})
 await p.goto('http://127.0.0.1:18388/#/flight',{timeout:120000})
 const cam=x=>p.locator('[data-camera="'+x+'"]').waitFor()
 const snap=async n=>{await wait(600);await p.screenshot({path:out+'/'+n+'.png'})}
 const measure=async(n,fn)=>{
   const start=await p.evaluate(()=>{times=[];return performance.now()})
   await fn()
   stats[n]=await p.evaluate(start=>{
    const ms=performance.now()-start,d=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
    return {ms,fps:1000*d.length/(times.at(-1)-times[0]),max:d.at(-1),p95:d[Math.floor(d.length*.95)],over50:d.filter(x=>x>50).length}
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
 await measure('cutaway',async()=>{await btn('객실 단면 보기').click({timeout:1500}).catch(()=>{});await cam('cutaway')})
 await snap('cutaway')
 for(const k of ['Economy','Business','First']){
   await measure(k,async()=>{await p.locator('[data-class='+k+']').click();await p.locator('[data-zone='+k+'][data-arrived=true]').waitFor()})
   await wait(1200);await snap(k)
 }
 await click('좌석표')
 await measure('seat',async()=>{await click('01A');await cam('seated')})
 await snap('window')
 await p.mouse.move(663,393);await p.mouse.down();await p.mouse.move(850,384,{steps:44});await p.mouse.up()
 await snap('detail')
 if(c){await c.send('Page.stopScreencast');fs.writeFileSync(out+'/frames.txt',frames.map((f,i)=>"file '"+f.name+"'\noption framerate 1000\nduration "+Math.max(.001,(frames[i+1]?.t??f.t+.05)-f.t)).join('\n'))}
 await btn('노선 목록').click()
 await measure('reentry',enter)
 stats.errors=errors
 fs.writeFileSync(out+'/stats.json',JSON.stringify(stats,null,2));assert.deepEqual(errors,[])
 }catch(e){const p=b.contexts()[0]?.pages()[0];console.log(await p?.locator('body').innerText());await p?.screenshot({path:out+'/error.png'});throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
