const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),assert=require('node:assert/strict'),{randomUUID}=require('crypto')
const out=process.env.ATELIER_PROOF||'work/figure22',ff=process.argv[2],origin='http://127.0.0.1:18390',report={}
fs.mkdirSync(out,{recursive:true})
async function api(p,url,body){
 const req=p.context().request,headers={}
 if(body){headers['X-CSRF-TOKEN']=(await (await req.get(origin+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(origin+'/api/v1'+url,{method:body?'POST':'GET',headers,data:body})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status()+' '+(await r.text()).slice(0,100))
 return (await r.text())?r.json():null
}
const wait=n=>new Promise(r=>setTimeout(r,n))
async function record(p){
 const dir=path.join(out,'frames');fs.mkdirSync(dir,{recursive:true})
 const c=await p.context().newCDPSession(p),frames=[]
 c.on('Page.screencastFrame',f=>{
   c.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
   const t=f.metadata.timestamp
   if(frames.length&&t-frames.at(-1).t<.051)return
   const name=frames.length+'.jpg';fs.writeFileSync(path.join(dir,name),Buffer.from(f.data,'base64'));frames.push({name,t})
 })
 await c.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:1366,maxHeight:850,everyNthFrame:1})
 return async()=>{
   await c.send('Page.stopScreencast');await c.detach()
   if(frames.length<2)return
   const list=frames.map((f,i)=>"file '"+f.name+"'\nduration "+Math.max(.01,(frames[i+1]?.t??f.t+.8)-f.t)).join('\n')
   fs.writeFileSync(path.join(dir,'times.txt'),list+"\nfile '"+frames.at(-1).name+"'\n")
   execFileSync(ff,['-loglevel','error','-y','-threads','1','-f','concat','-safe','0','-i',path.join(dir,'times.txt'),'-fps_mode','vfr','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'walk.mp4')])
   report.recordedFrames=frames.length
 }
}

;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
  const p=await b.newPage({viewport:{width:1366,height:768}})
  p.on('pageerror',e=>console.log('PAGE',e.message.slice(0,120)))
  p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().split('?')[0].split('/').pop())})
  p.setDefaultTimeout(35000)
  const snap=async k=>{await wait(350);await p.screenshot({path:out+'/'+k+'.jpg',quality:93})}
  const btn=n=>p.getByRole('button',{name:n,exact:true}).first()
  const pick=async id=>{await p.locator('.crew .item').filter({hasText:id}).click();await p.locator('.orbit[aria-busy=false]').waitFor();await wait(350)}
  await p.goto(origin+'/#/avatar-studio')
  await p.locator('.orbit[aria-busy=false]').waitFor()
  await snap('guest')
  await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',nickname:'여행자'+randomUUID().slice(0,5),password:randomUUID()})
  await p.reload()
  await p.locator('button.apply').waitFor()
  await pick('햄스터')
  await snap('light')
  const stop=ff?await record(p):async()=>{}
  await wait(800)
  await btn('측면').click();await wait(900);await btn('후면').click();await wait(850);await btn('정면').click()
  await btn('스터디').click();await wait(950);await snap('study')
  await btn('기본 복장').click();await wait(600)
  await pick('기린')
  await btn('안경').click();await p.locator('.product').filter({hasText:'동그란 안경'}).click();await snap('giraffe-new')
  await btn('확대').click();await btn('확대').click();await wait(950);await btn('정면').click()
  await pick('비글');await btn('기본 복장').click()
  const spin=async()=>{for(const label of ['측면','후면','정면']){await btn(label).click();await wait(960)}}
  await spin()
  await btn('에어웨이즈').click();await wait(870)
  await pick('햄스터');await btn('기본 복장').click();await wait(500)
  const motion=p.getByLabel('동작 미리보기')
  for(const [state,ms] of [['Walk',2350],['Turn',850],['SitDown',2400],['StandUp',1600],['Idle',500]]){
   await motion.selectOption(state);await wait(ms)
  }
  for(const n of ['고글 소년','고글 소녀','모리','레오파드 게코']){await pick(n);await wait(650)}
  await pick('샴고양이');await wait(550);await pick('햄스터');await wait(500)
  await btn('상의').click();await p.locator('.product').filter({hasText:'여행 셔츠'}).click();await wait(700)
  await btn('한 단계 취소').click()
  await pick('백호')
  await btn('기본 복장').click()
  await spin()
  for(const state of ['Walk','SitDown','StandUp','Idle']){
   await motion.selectOption(state);await wait(state==='Idle'?650:2100)
  }
  await p.locator('.theme-switch:visible').first().click()
  await wait(1050);await snap('dark')
  await stop()
  for(const [id,name] of Object.entries({snow:'백호',gecko:'레오파드 게코',beagle:'비글',siam:'샴고양이',hamster:'햄스터',boy:'고글 소년',girl:'고글 소녀',sheep:'모리',giraffe:'기린'})){
    await pick(name)
    await btn('스터디').click()
    const resp=p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='PUT')
    await btn('저장하기').click()
    const res=await resp
    assert.equal(res.status(),200)
    const o=(await res.json()).outfit
    assert.equal(o.kind,id);assert.equal(o.eyes,'reader')
    assert.deepEqual((await api(p,'/me/wardrobe')).outfit,o)
    console.log('saved',id)
  }
  await p.reload()
  await p.locator('.crew .item[aria-pressed=true]').filter({hasText:'기린'}).waitFor()
  for(const width of [1366,1024,820,390,320]){
    await p.setViewportSize({width,height:width>600?768:844})
    await snap('width-'+width)
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
  }
  console.log('passed',report)
 }catch(e){await b.contexts()[0].pages()[0].screenshot({path:out+'/failure.jpg'}).catch(()=>{});throw e}finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,490));process.exitCode=1})
