// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/keepsake/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'pc'
const issues=[]

const wait=t=>new Promise(r=>setTimeout(r,t))
async function api(p,url,data,method=data?'POST':'GET'){
 const req=p.context().request,headers={}
 if(data){headers['X-CSRF-TOKEN']=(await (await req.get(base+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(base+'/api/v1'+url,{method,headers,data})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status())
 return (await r.text())?r.json():null
}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
async function account(b,kind,nick,light=false){
 const p=await b.newPage({viewport:light?{width:390,height:844}:{width:1280,height:850},isMobile:light,hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.setDefaultTimeout(40000)
 p.login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 await api(p,'/auth/signup',{...p.login,nickname:nick+randomUUID().slice(0,4)})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}
const click=(p,sel)=>p.locator(sel).first().click()
const read=(p,id='')=>api(p,'/me/passport'+(id?'?id='+id:''))
const ready=async p=>{
 await button(p,'이미지로 저장').waitFor()
 await wait(400)
}
async function screen(p,name){
 await wait(500)
 const desk=p.locator('.pass-desk')
 await desk.evaluate(el=>{
   const box=el.getBoundingClientRect()
   window.scrollBy({top:box.top-Math.max(64,(innerHeight-box.height+62)/2),behavior:'instant'})
 })
 await wait(350)
 const box=await desk.boundingBox()
 assert(box.width<=p.viewportSize().width)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await desk.screenshot({path:dir+name+'.png'})
}
async function download(p,name) {
 const event=p.waitForEvent('download')
 await click(p,'.pass-export button')
 const file=await event
 assert.match(file.suggestedFilename(),/^0km-study-\d{4}-\d\d-\d\d\.png$/)
 await file.saveAs(dir+name+'.png')
 const png=fs.readFileSync(dir+name+'.png')
 assert.equal(png.readUInt32BE(16),1080)
 assert.equal(png.readUInt32BE(20),1350)
 console.log('PNG',name,png.length)
 return png
}

async function board(p){
 const route=(await api(p,'/routes'))[0]
 const draft=await api(p,'/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
 const d='/trip-drafts/'+draft.id
 const seat=await api(p,d+'/seat',{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'},'PUT')
 const ticket=await api(p,d+'/ticket',{expectedVersion:seat.version})
 const trip=await api(p,d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})
 await wait(1700)
 const path='/journeys/'+trip.id+'/exit'
 await api(p,path,{})
 await api(p,path,{})
 const saved=await read(p)
 assert.equal(saved.id,trip.focusId)
 assert(saved.airport && saved.origin && saved.destination)
 assert.equal(saved.focusedSeconds,(await api(p,'/focus-sessions/'+trip.focusId)).focusedSeconds)
 assert.equal(saved.total,1)
 console.log('flight',saved.destination,saved.origin,saved.airport,saved.focusedSeconds)
 return saved
}


// Synthetic colour bars only. No physical device is opened, even when permission is granted.
async function fake(p){
 await p.addInitScript(()=>{
   window.requests=0;window.tracks=[];window.audio=false
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async options=>{
     window.requests++
     if(options.audio!==false) window.audio=true
     if(window.deny) throw new DOMException('','NotAllowedError')
     const c=document.createElement('canvas');c.width=960;c.height=640
     const ctx=c.getContext('2d')
     const stream=c.captureStream(18)
     window.tracks.push(...stream.getTracks())
     function fill(){
       if(!stream.active)return
       const g=ctx.createLinearGradient(0,0,960,0)
       g.addColorStop(0,'#4e76af');g.addColorStop(1,'#e5a07b')
       ctx.fillStyle=g;ctx.fillRect(0,0,960,640)
       requestAnimationFrame(fill)
     }
     fill()
     return stream
   }})
 })
}
async function compare(p,name){
 const png=await download(p,name)
 const {diff,title}=await p.evaluate(async data=>{
  const img=document.querySelector('.traveller'),out=new Image()
  out.src='data:image/png;base64,'+data
  await out.decode()
  function sample(src,x,y,w,h){
    const c=document.createElement('canvas');c.width=930;c.height=620
    const ctx=c.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(src,x,y,w,h,0,0,930,620)
    return ctx.getImageData(0,0,930,620).data
  }
  const a=sample(img,0,0,img.naturalWidth,img.naturalHeight),b=sample(out,75,186,930,620)
  const diff=a.reduce((sum,n,i)=>sum+Math.abs(n-b[i]),0)/a.length
  const c=document.createElement('canvas')
  c.width=690;c.height=140
  const ctx=c.getContext('2d')
  ctx.drawImage(out,-75,-820)
  const title=ctx.getImageData(0,0,690,140).data.filter((v,i)=>i%4===0&&v<80).length
  return {diff,title}
 },png.toString('base64'))
 console.log('mean absolute pixel difference',diff)
 assert(diff<1);assert(title>500,"missing title")
}
async function check(b){
 const mobile=phase==='flight',p=await account(b,mobile?'sheep':'hamster',mobile?'구름':'마루',mobile)
 await fake(p)
 let put=0,model=0
 p.on('request',r=>{
   if(r.url().includes('/photo?')&&r.method()==='PUT')put++
   if(r.url().includes('.task'))model++
 })
 const shot=p.locator('dialog.postcard')
 const use=button(p,'이 사진 사용')
 const open=()=>click(p,'.shot-action')
 const closed=()=>shot.waitFor({state:'detached'})
 const stopped=async()=>assert(await p.evaluate(()=>!window.audio&&window.tracks.every(t=>t.readyState==='ended')))
 const pic=()=>p.locator('.traveller').getAttribute('src')
 try{
   if(mobile){
     const trip=await board(p)
     assert.equal(trip.seat,'12F')
     await p.goto(base+'/#/journal?passport='+trip.id)
     await ready(p);await open()
   }else{
     await p.goto(base+'/#/spaces/hangang-sunset')
     await button(p,'평면도로 입장').click()
     await button(p,'채팅').waitFor()
     await p.locator('.room-loading').waitFor({state:'detached'})
     await wait(1600)
     await button(p,'집중 시작').click()
     await button(p,'일시정지').waitFor()
     await wait(2600)
     await button(p,'종료').click()
     await click(p,'.room-note .shot-link')
   }
   await use.waitFor()
   const entry=await read(p)
   console.log('photo',entry.spaceName||entry.destination,entry.outfit.kind,entry.focusedSeconds)
   assert.equal(entry.total,1);assert.equal(entry.photoRevision,0)
   assert.equal(await p.evaluate(()=>window.requests),0);assert.equal(model,0)
   await shot.screenshot({path:dir+phase+'-choice.png'})
   assert(await shot.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
   assert(!await shot.getByText(/배경만/).count())
   await use.click();await closed();await ready(p)
   const stored=await read(p)
   assert.equal(stored.photoRevision,1);assert.equal(stored.photoKind,'SPACE')
   const image=await pic()
   await open();await use.click();await closed();await ready(p)
   const same=await read(p)
   assert.equal(same.photoRevision,1,'same stored image must be idempotent')
   await screen(p,phase+'-passport')
   await compare(p,phase+'-download')
   const w=await api(p,'/me/wardrobe')
   await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind:mobile?'boy':'beagle'}},'PUT')
   await p.reload();await ready(p)
   assert.equal(await pic()===image,true,'stored pixels stable after wardrobe changes')
   await open()
   await button(p,'손가락 프레임').click()
   await button(p,'촬영 시작').waitFor()
   assert.equal(await p.evaluate(()=>window.requests),0)
   await p.evaluate(()=>window.deny=true)
   await button(p,'촬영 시작').click()
   await p.getByText(/카메라 권한을 확인/).waitFor()
   await button(p,'공간 사진으로').click()
   await use.waitFor()
   assert.equal(put,2)
   await p.evaluate(()=>window.deny=false)
   await p.route('**/*.task*',r=>r.abort())
   await button(p,'손가락 프레임').click()
   await button(p,'촬영 시작').click()
   await button(p,'사진 찍기').waitFor()
   const confirm=button(p,'여권에 저장')
   console.log('manual fallback, failed model requests:',model)
   assert(model>0)
   await wait(420)
   await shot.screenshot({path:dir+phase+'-manual.png'})
   await button(p,'사진 찍기').click()
   await confirm.waitFor()
   await stopped();assert.equal(put,2)
   await button(p,'다시 찍기').click()
   await button(p,'사진 찍기').click()
   await confirm.waitFor()
   await stopped()
   await p.route('**/passport/*/photo?*',r=>r.abort(),{times:1})
   await confirm.click()
   await button(p,'다시 저장').waitFor()
   assert.equal((await read(p)).photoRevision,1)
   assert.equal(await pic()===image,true,'failed save retained prior image')
   await button(p,'다시 저장').click()
   await closed();await ready(p)
   await compare(p,phase+'-hand')
   const after=await read(p)
   assert.equal(after.id,entry.id);assert.equal(after.total,1)
   assert.equal(after.photoRevision,2);assert.equal(after.photoKind,'HAND')
   assert.equal(after.focusedSeconds,entry.focusedSeconds)
   assert.equal(after.memo,entry.memo)
   assert.deepEqual(after.completed,entry.completed)
   await open()
   await button(p,'손가락 프레임').click()
   await button(p,'촬영 시작').click()
   await button(p,'사진 찍기').waitFor()
   await button(p,'촬영 화면 닫기').click()
   await closed();await stopped()
   assert.deepEqual(issues,[])
   console.log('PASS',phase)
 }catch(e){
   await p.screenshot({path:dir+phase+'-error.png',timeout:3000}).catch(()=>{})
   throw e
 }
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 try{await check(b)}finally{await b.close()}
}
module.exports={api,base,account,board,read,ready,click,button,wait,compare,issues}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,380),e.stack?.split('\n').filter(l=>l.includes('keepsake.cjs')).slice(-3));process.exitCode=1})
