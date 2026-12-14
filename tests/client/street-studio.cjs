const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),assert=require('node:assert/strict'),{randomUUID}=require('crypto')
const out=process.env.ATELIER_PROOF||'work/street',ff=process.argv[2],origin='http://127.0.0.1:18390',report={}
fs.mkdirSync(out,{recursive:true})
async function api(p,url,body){
 const req=p.context().request,headers={}
 if(body){headers['X-CSRF-TOKEN']=(await (await req.get(origin+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(origin+'/api/v1'+url,{method:body?'POST':'GET',headers,data:body})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status()+' '+(await r.text()).slice(0,100))
 return (await r.text())?r.json():null
}
const wait=n=>new Promise(r=>setTimeout(r,n))
async function record(p,file){
 const dir=path.join(out,file+'-frames');fs.mkdirSync(dir,{recursive:true})
 const c=await p.context().newCDPSession(p),frames=[]
 c.on('Page.screencastFrame',f=>{
   c.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
   const t=f.metadata.timestamp
   if(frames.length&&t-frames.at(-1).t<.051)return
   const name=frames.length+'.jpg';fs.writeFileSync(path.join(dir,name),Buffer.from(f.data,'base64'));frames.push({name,t})
 })
 await c.send('Page.startScreencast',{format:'jpeg',quality:92,maxWidth:1366,maxHeight:850,everyNthFrame:1})
 return async()=>{
   await c.send('Page.stopScreencast');await c.detach()
   if(frames.length<2)return
   const list=frames.map((f,i)=>"file '"+f.name+"'\nduration "+Math.max(.01,(frames[i+1]?.t??f.t+.8)-f.t)).join('\n')
   fs.writeFileSync(path.join(dir,'times.txt'),list+"\nfile '"+frames.at(-1).name+"'\n")
   execFileSync(ff,['-loglevel','error','-y','-threads','1','-f','concat','-safe','0','-i',path.join(dir,'times.txt'),'-fps_mode','vfr','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,file+'.mp4')])
   report.recordedFrames=frames.length
 }
}

;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
  const p=await b.newPage({viewport:{width:1366,height:768}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
  p.on('console',msg=>{if(msg.type()==='error'&&/WebGL|shader|GLTF/.test(msg.text()))errors.push(msg.text().slice(0,130))})
  p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().split('?')[0].split('/').pop())})
  p.setDefaultTimeout(35000)
  const snap=async k=>{await wait(350);await p.screenshot({path:out+'/'+k+'.jpg',quality:93})}
  const btn=n=>p.getByRole('button',{name:n,exact:true}).first()
  const pick=async id=>{await p.locator('.crew .item').filter({has:p.getByText(id,{exact:true})}).click();await p.locator('.orbit[aria-busy=false]').waitFor();await wait(350)}
  await p.goto(origin+'/#/avatar-studio')
  await p.locator('.orbit[aria-busy=false]').waitFor()
  await snap('guest')
  await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',nickname:'여행자'+randomUUID().slice(0,5),password:randomUUID()})
  await p.reload()
  await p.locator('button.apply').waitFor()
  const motion=p.getByLabel('동작 미리보기')
  for(const [id,label] of [['croc','카이'],['leopard','레오']]){
    await pick(label)
    await btn('기본 복장').click()
    await wait(850)
    await p.locator('.studio').evaluate(el=>el.scrollIntoView({block:'center'}))
    await wait(550)
    await snap(id+'-studio')
    const stop=ff?await record(p,id+'-studio'):async()=>{}
    await wait(620)
    for(const a of ['측면','후면','정면']) {await btn(a).click();await wait(990);await snap(id+'-'+a)}
    for(const set of ['스터디','에어웨이즈','기본 복장']){await btn(set).click();await wait(710);await snap(id+'-'+set)}
    await btn('확대').click();await wait(590);await btn('축소').click();await wait(480)
    const box=await p.locator('.orbit canvas').boundingBox()
    const cx=box.x+box.width/2,cy=box.y+box.height/2
    await p.mouse.move(cx-box.width*.33,cy);await p.mouse.down()
    await p.mouse.move(cx+box.width*.33,cy,{steps:42});await p.mouse.up()
    await wait(630);await btn('정면').click();await wait(640)
    await stop()
    const walk=ff?await record(p,id+'-walk'):async()=>{}
    await motion.selectOption('Walk')
    await wait(1950);await btn('측면').click();await wait(1500)
    for(const [state,ms] of [['Idle',560],['SitDown',1850],['Write',2200],['StandUp',1750],['Idle',500]]){
      await motion.selectOption(state);await wait(ms);if(state==='Write')await snap(id+'-seated')
    }
    await btn('정면').click();await wait(700);await walk()
    const resp=p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='PUT')
    await btn('저장하기').click()
    const res=await resp
    assert.equal(res.status(),200)
    const o=(await res.json()).outfit
    assert.equal(o.kind,id);assert.equal(o.top,id==='croc'?'racer':'washed')
    assert.deepEqual((await api(p,'/me/wardrobe')).outfit,o)
    await p.reload();await p.locator('.crew .item[aria-pressed=true]').filter({hasText:label}).waitFor()
    await p.locator('.orbit[aria-busy=false]').waitFor()
    console.log('saved and reloaded',id)
    await p.locator('.theme-switch:visible').first().click()
    await wait(1000)
  }
  await p.evaluate(()=>window.scrollTo(0,0));await wait(1200);await snap('collection')
  for(const width of [1366,1024,820,390,320]){
    await p.setViewportSize({width,height:width>600?768:844})
    await snap('width-'+width)
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
  }
  assert.deepEqual(errors,[])
  console.log('passed',report)
 }catch(e){await b.contexts()[0].pages()[0].screenshot({path:out+'/failure.jpg'}).catch(()=>{});throw e}finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,490));process.exitCode=1})
