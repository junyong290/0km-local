// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const shared=!!process.env.SHARED_KIT
const hostKind=shared?'girl':'croc',guestKind=shared?'giraffe':'leopard'
const base='http://127.0.0.1:18390', dir=shared?'work/look/':process.env.FASHION?'work/fashion/':'work/street/'
fs.mkdirSync(dir,{recursive:true})
const path=require('node:path'), out=path.resolve(dir)
const phase=process.argv[2]||'after'
const full=false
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
const shot=(p,n)=>p.screenshot({path:dir+(full?'full-':'')+n+'.png',timeout:45000})
async function account(b,kind,nick,light=false){
 const p=await b.newPage({viewport:{width:1120,height:720},deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 p.on('pageerror',e=>issues.push(e.message.slice(0,120)))
 p.setDefaultTimeout(55000)
 const id=randomUUID().slice(0,4)
 await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:nick+id})
 const w=await api(p,'/me/wardrobe')
 const outfit={...w.outfit,...(kind==='croc'
    ?{kind,top:'racer',bottom:'wideCargo',foot:'court',color:'493e38',pants:'66432c',shoes:'352d29',iris:'d28a20',skin:'auto',eyes:'none',hat:'none'}
    :{kind,top:'washed',bottom:'wideDenim',foot:'court',color:'373438',pants:'536379',shoes:'352d29',iris:'92843f',skin:'auto',eyes:'reader',hat:'none'})}
 if(shared)outfit.kind=kind==='croc'?hostKind:guestKind
 if(process.env.FASHION){
   Object.assign(outfit,kind==='croc'?{top:'T034',bottom:'B034',foot:'F034'}:{top:'T063',bottom:'B052',foot:'F032'})
   Object.assign(outfit,{color:kind==='croc'?'original':'225847',pants:'original',shoes:'original'})
 }
 await api(p,'/me/wardrobe',{outfit},'PUT')
 p.on('response',res=>{if(/(leopard|croc)\.glb/.test(res.url()))console.log('model',new URL(res.url()).pathname.split('/').pop(),res.status())})
 return p
}
async function cafe(p,flat=false,slug='hangang-sunset'){
 await p.goto(base+'/#/spaces/'+slug,{waitUntil:'domcontentloaded'})
 await button(p,flat?'평면도로 입장':'공간 입장').click()
 await button(p,'채팅').waitFor()
 await p.locator('.room-loading').waitFor({state:'detached'})
 if(!flat)await p.locator('.viewport canvas').waitFor()
 await wait(1800)
}
async function fps(p,tag){
 const f=await p.evaluate(async()=>{
   const t=[],canvas=document.querySelector('.viewport canvas')||document.querySelector('.boarding-canvas canvas')
   await new Promise(resolve=>{const step=n=>{t.push(n);if(n-t[0]<3200)requestAnimationFrame(step);else resolve()};requestAnimationFrame(step)})
   return {fps:Math.round((t.length-1)*10000/(t.at(-1)-t[0]))/10,buffer:[canvas.width,canvas.height]}
 })
 console.log(tag,f);fs.writeFileSync(dir+tag+'.json',JSON.stringify(f))
}

async function cafeTest(b){
 const p=await account(b,'croc','우디',true),a=await account(b,'leopard','치즈')
 await p.route(/\/scene\.ts(?:\?|$)/,async route=>{
   const r=await route.fetch(),src=await r.text(),i=src.lastIndexOf('renderer.render(scene, camera)')
   assert(i>0)
   await route.fulfill({response:r,body:src.slice(0,i)+'window.renderedCrew=[...avatars.values()].map(a=>[a.model.getObjectByName("Study_rig")?.userData.character,(a.style.top.startsWith("T")?a.model.getObjectByName(a.style.top):a.model.getObjectByName(a.style.kind+"_"+a.style.top)?.visible)?a.style.top:null,a.style.eyes,!!a.seatId,a.model.getObjectByName(a.style.top)?.children.find(c=>c.material?.name.startsWith("Dye"))?.material.color.getHexString()]);\n'+src.slice(i)})
 })
 await cafe(p)
 await cafe(a,true)
 await p.bringToFront()
 const [first,second]=process.env.FASHION?['T063','T034']:['washed','racer']
 await p.waitForFunction(([expected,guest,host])=>window.renderedCrew?.some(([id,top,eyes])=>id===guest&&top===expected&&eyes==='reader'),[first,guestKind,hostKind])
 await p.waitForFunction(([expected,guest,host])=>window.renderedCrew.some(([id,top])=>id===host&&top===expected),[second,guestKind,hostKind])
 if(process.env.FASHION)await p.waitForFunction(guest=>window.renderedCrew.some(([id,,,,hex])=>id===guest&&hex==='225847'),guestKind)
 console.log('cafe',await p.evaluate(()=>window.renderedCrew))
 await fps(p,'cafe-pair')
 // Walk out of the narrow entrance, then orbit to see the other account.
 await p.keyboard.down('KeyW');await wait(860);await p.keyboard.up('KeyW');await wait(650)
 await p.mouse.move(148,292);await p.mouse.down()
 await p.mouse.move(915,375,{steps:24})
 await wait(630);await shot(p,'duo')
 await p.mouse.up()
 const next=(await api(a,'/me/wardrobe')).outfit
 await api(a,'/me/wardrobe',{outfit:{...next,top:second}},'PUT')
 await p.waitForFunction(([expected,guest,host])=>window.renderedCrew.some(([id,top])=>id===guest&&top===expected),[second,guestKind,hostKind],{timeout:14000})
 await api(a,'/me/wardrobe',{outfit:next},'PUT')
 await p.waitForFunction(([expected,guest,host])=>window.renderedCrew.some(([id,top])=>id===guest&&top===expected),[first,guestKind,hostKind],{timeout:14000})
 console.log('remote outfit changed twice')
 const here=(await api(a,'/me/active-state')).membership.position
 const seats=await (await a.request.get(base+'/models/hangang-sunset.json')).json()
 const dist=s=>Math.hypot(s.interact[0]-here[0],s.interact[2]-here[2])
 const seat=seats.seats.sort((x,y)=>dist(x)-dist(y))[0].seatId
 await button(a,'좌석 목록').click()
 await button(a,seat+' 좌석').click()
 await button(a,'일어나기').waitFor({timeout:30000})
 await p.waitForFunction(guest=>window.renderedCrew.some(([id,,,seated])=>id===guest&&seated),guestKind)
 await p.bringToFront();await wait(1400);await shot(p,'study-pair')
 console.log('seated',await p.evaluate(()=>window.renderedCrew))
}
async function flightTest(b){
 const p=await account(b,'leopard','포근',true)
 const a=await account(b,'croc','바람')
 const route=(await api(a,'/routes')).find(x=>x.arrivalAirport==='CJU')
 const create=page=>api(page,'/study-flights',{name:'한낮의 산책',zone:'UTC',
   local:new Date(Date.now()+900000).toISOString().slice(0,19),capacity:2,routeId:route.id,routeVersion:route.routeVersion})
 const flight=await create(a), room='/study-flights/'+flight.id
 const info=await api(a,room)
 await api(p,room+'/accept',{revision:1,invite:info.inviteToken})
 const endpoint=room+'/cabin'
 const req={motion:'seated',chatAfter:-1,activity:'CLEAR'}
 for(const [page,seat] of [[a,'10D'],[p,'10C']]){
   await api(page,room+'/seat',{revision:1,seat,layoutVersion:'6.0.0'})
   const snap=await api(page,endpoint,req)
   assert(snap.speaker&&snap.messages.length===0)
 }
 await p.goto(base+'/#/flight?party='+flight.id+'&view=seated&seat=10C')
 await p.locator('.cabin-chat-toggle').waitFor({timeout:85000})
 await p.locator('.model-frame[data-companions="1"]').waitFor()
 if(shared)await p.waitForFunction(ids=>ids.every(id=>performance.getEntriesByType('resource').some(e=>e.name.includes('/street/'+id+'.glb')&&e.decodedBodySize>0)),[hostKind,guestKind])
 if(process.env.FASHION)await p.waitForFunction(()=>['T034','T063'].every(id=>performance.getEntriesByType('resource').some(e=>e.name.includes('/fashion/'+id+'.glb')&&e.decodedBodySize>0)))
 await wait(1800);await fps(p,'shared-cabin')
 await p.mouse.move(615,362);await p.mouse.down()
 await p.mouse.move(431,360,{steps:10});await p.mouse.up()
 await wait(1000);await shot(p,'cabin')
 console.log('shared cabin seated, one companion')
}
async function run(){
 const b=await chromium.launch({channel:'chrome',timeout:90000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{await (phase==='flight'?flightTest:cafeTest)(b);assert.deepEqual(issues,[])}
 catch(e){for(const [i,c] of b.contexts().entries())if(c.pages()[0])await shot(c.pages()[0],phase+'-issue'+i).catch(()=>{});throw e}
 finally{await b.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,650));process.exitCode=1})
