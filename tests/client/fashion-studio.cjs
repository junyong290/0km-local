const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),assert=require('node:assert/strict'),{randomUUID}=require('crypto')
const out=process.env.ATELIER_PROOF||'work/fashion',ff=process.argv[2],origin='http://127.0.0.1:18390',report={}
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
  const ready=async()=>{await p.locator('.orbit[aria-busy=false]').waitFor();await wait(430)}
  const look=async code=>{await p.locator('[data-look="'+code+'"]').click();await ready()}
  const list=async()=>{
   for(const [label,total] of [['전체',11],['동물',9],['사람',2],['전체',11]]){
    await btn(label).click()
    const rows=await p.locator('.crew img').evaluateAll(async list=>{
      await Promise.all(list.map(i=>i.decode()))
      return list.map(i=>[i.parentNode.querySelector('b').innerText,i.naturalWidth,Math.round(i.getBoundingClientRect().height)])
    })
    assert.equal(rows.length,total)
    assert(rows.every(r=>r[1]===460&&r[2]>22),JSON.stringify(rows))
    if(total===11)assert.equal(rows.map(r=>r[0]).join(' '),'모리 카이 레오 설이 점이 보리 마유 콩이 루 하루 이솔')
    report.roster=rows
   }
  }
  await list()
  await pick('모리')
  await p.locator('.family').evaluate(el=>el.scrollIntoView({block:'center'}))
  await p.locator('.family').screenshot({path:out+'/after.png'})
  await btn('프리셋').click()
  assert.equal(await p.locator('[data-look]').count(),60)
  await look('011')
  assert(await p.locator('[data-look="011"] img').evaluate(i=>i.naturalWidth>=352&&i.getBoundingClientRect().height>=86))
  await snap('looks')
  const stop=ff?await record(p,'fitting'):async()=>{}
  await wait(870)
  await look('015')
  await pick('카이')
  await look('034')
  await btn('측면').click()
  await motion.selectOption('Walk');await wait(1510)
  await motion.selectOption('SitDown');await wait(2100);await snap('trench')
  await motion.selectOption('StandUp');await wait(1520)
  await pick('이솔');await look('112')
  await motion.selectOption('Turn');await wait(1380)
  await motion.selectOption('Idle')
  await pick('레오');await look('062');await wait(800)
  await look('063')
  await btn('꾸미기').click()
  async function wear(label,key){
    await btn(label).click()
    const item=p.locator('[data-piece="'+key+'"]')
    await item.click();await ready()
    assert.equal(await item.getAttribute('aria-pressed'),'true')
  }
  await wear('하의','B052');await wear('신발','F032')
  await btn('상의').click()
  await p.locator('.swatches button[title="소나무"]').click()
  await ready();await snap('separates')
  await btn('프리셋').click()
  await p.locator('.saved summary').click()
  await btn('현재 코디와 프리셋 저장').click()
  await p.getByText('현재 코디와 프리셋을 저장했습니다.').waitFor()
  await stop()
  const stored=await api(p,'/me/wardrobe')
  assert.equal(stored.outfit.top,'T063')
  assert.equal(stored.outfit.bottom,'B052')
  assert.equal(stored.outfit.foot,'F032')
  assert.equal(stored.outfit.color,'225847')
  assert.deepEqual(stored.outfit,stored.presets['1'])
  await p.reload();await ready();await list()
  assert.equal(await p.locator('[data-piece="T063"]').getAttribute('aria-pressed'),'true')
  await btn('프리셋').click()
  await p.getByLabel('패션 스타일').selectOption('G')
  assert.equal(await p.locator('[data-look]').count(),10)
  await p.getByLabel('컬렉션 검색').fill('블루')
  assert.equal(await p.locator('[data-look]').count(),1)
  await p.setViewportSize({width:390,height:844});await list()
  await look('011');await snap('mobile')
  await btn('꾸미기').click();await wear('올인원','T065')
  await wear('하의','B112')
  assert(await p.locator('.equipped').getByText('워시드 후디',{exact:true}).count()===1)
  await snap('mobile-rack')
  assert.deepEqual(errors,[])
  console.log('OK',JSON.stringify(report))
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack.slice(0,750));process.exitCode=1})
