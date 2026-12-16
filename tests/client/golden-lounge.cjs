// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/golden/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'after'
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
 const context=await b.newContext({viewport:light?{width:390,height:844}:{width:1280,height:850},isMobile:light,hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 const p=await context.newPage()
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.setDefaultTimeout(95000)
 p.login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 await api(p,'/auth/signup',{...p.login,nickname:nick+randomUUID().slice(0,4)})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}

const assertNoErrors=()=>assert.deepEqual(issues,[])
const slot=require('./study-slot.cjs')
const measure=async p=>{
 const load=await p.evaluate(()=>performance.now())
 await wait(1550)
 const fps=await p.evaluate(()=>new Promise(resolve=>{
   let n=0,t=performance.now()
   requestAnimationFrame(function frame(now){
    if(now-t>=4000)return resolve(+(1000*n/(now-t)).toFixed(1))
    n++;requestAnimationFrame(frame)
   })
 }))
 const assets=await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/daylight-airfield|apron-|aircraft-exterior/.test(r.name)).map(r=>[new URL(r.name).pathname,r.encodedBodySize]))
 console.log('1080p one person ms to avatar',Math.round(load),'display callbacks FPS',fps,assets)
 fs.writeFileSync(dir+phase+'-perf.json',JSON.stringify({load,fps,assets}))
}
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:95000,args:['--enable-gpu','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{
 const p=await account(b,'croc','하늘')
 await p.setViewportSize({width:1920,height:1080})
 const wear=async(p,kind,top,color)=>{
   const w=await api(p,'/me/wardrobe')
   await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind,top,color,bottom:'wideCargo',foot:'court',pants:'66432c',shoes:'352d29'}},'PUT')
 }
 await wear(p,'croc','racer','493e38')
 const route=(await api(p,'/routes')).find(r=>r.arrivalAirport==='CJU')
 const {id}=await api(p,'/study-flights',{name:'제주로 떠나는 오후',routeId:route.id,routeVersion:route.routeVersion,capacity:30,zone:'UTC',local:slot(Date.now()+3300000)})
 const path='/study-flights/'+id
 const token=(await api(p,path)).inviteToken
 const ready=async n=>{
   await p.locator('.lounge-tag').nth(n-1).waitFor()
   await p.locator('.lounge-wait').first().waitFor({state:'detached',timeout:155000})
   assert.equal(await p.locator('.lounge-preview').count(),0)
 }
 const enter=async q=>q.goto(base+'/#/flight?lounge=1&party='+id,{waitUntil:'domcontentloaded',timeout:95000})
 const shot=async label=>{await wait(1300);await p.screenshot({path:dir+phase+'-'+label+'.jpg',quality:96,timeout:55000})}
 await enter(p);await ready(1)
 await measure(p);await shot('1')
 if(phase==='before'||phase==='tune'){assertNoErrors();return}
 await p.setViewportSize({width:2560,height:1440});await shot('1440')
 await p.setViewportSize({width:1920,height:1080})
 const kinds=['croc','girl','giraffe','sheep','hamster','leopard','beagle','boy','siam','gecko','snow']
 const join=async i=>{
   const kind=kinds[i%kinds.length]
   const q=await account(b,kind,['별','바다','마루','모리'][i]||'여행')
   if(i<8)await wear(q,kind,['','shirt','zip','knit','tee','washed','varsity','leather'][i],i===5?'373438':'original')
   await api(q,path+'/accept',{invite:token,revision:1})
   if(i===1)return q
   await q.context().close()
 }
 const q=await join(1)
 await ready(2);await shot('2')
 await enter(q)
 const send=async(a,b,t)=>{
   const field=a.locator('.lounge-chat textarea')
   await field.fill(t);await field.press('Enter')
   await b.locator('.lounge-log').getByText(t,{exact:false}).first().waitFor()
 }
 await send(p,q,'제주에서 만나요!');await send(q,p,'좋아요, 창가에 앉을게요.')
 await shot('chat')
 const seat=await api(q,path+'/seat',{seat:'05D',revision:1,layoutVersion:'6.0.0'})
 await api(q,path+'/ready',{ticket:seat.mine.ticket,revision:1})
 await p.locator('.lounge-tag').filter({hasText:'05D'}).filter({hasText:'준비 완료'}).first().waitFor({timeout:20000})
 console.log('chat and seat OK')
 await q.context().close()
 for(let i=2;i<30;i++){
   await join(i)
   if([2,3,7].includes(i)){await ready(i+1);await shot(i+1);console.log(i+1,'arrived')}
 }
 assert.equal((await api(p,path)).count,30)
 await ready(8);await shot('30')
 for(let i=0;i<3;i++){await button(p,'다음 참여자').click();await ready(i===2?6:8)}
 await shot('last')
 console.log('30 accounts, four pages')
 await p.setViewportSize({width:390,height:844});await shot('phone')
 assertNoErrors()
 }finally{await b.close()}
})().catch(e=>{console.error(String(e.stack).slice(0,650));process.exitCode=1})
