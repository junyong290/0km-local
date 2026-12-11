const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {chromium}=require('playwright-core'),{instrument}=require('./room-poses-v52.cjs')
const out=path.resolve(__dirname,'../evidence/v52/rooms')
const origin=process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18386'
const sleep=n=>new Promise(r=>setTimeout(r,n))
const record={origin,startedAt:new Date().toISOString(),accountsCreated:0,runs:[],cleanup:[],errors:[]}
const read=p=>p.evaluate(async()=>{const v=await (await fetch('/api/v1/me/active-state')).json();if(!v.membership)return {membership:null,focus:!!v.focus};const response=await fetch('/api/v1/rooms/'+v.membership.roomId+'/snapshot');if(!response.ok){const fresh=await(await fetch('/api/v1/me/active-state')).json();if(!fresh.membership)return {membership:null,focus:!!fresh.focus};throw Error('Snapshot HTTP '+response.status)}const s=await response.json();return {membership:{id:v.membership.id,seatId:v.membership.seatId,position:v.membership.position},members:s.members.map(m=>({userId:m.userId,seatId:m.seatId})),focus:!!v.focus}})
async function until(fn,n=100000){const t=Date.now()+n;while(Date.now()<t){const v=await fn();if(v)return v;await sleep(190)}throw Error('Timed out waiting for authorized seat state')}
async function create(browser,i){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:i===0?'reduce':'no-preference'})
 if(i===1)await ctx.route(/\/src\/scene\.ts(?:\?|$)/,async route=>{const r=await route.fetch();const js=await r.text();const re=/renderer\.render\(\s*scene\s*,\s*camera\s*\)/;if(!re.test(js))throw Error('missing render boundary');await route.fulfill({response:r,body:js.replace(re,()=>instrument.replace("avatars.get('preview')","avatars.get(window.__v52Subject)"))})})
 const p=await ctx.newPage();p.setDefaultTimeout(70000);p.on('pageerror',e=>record.errors.push(String(e)))
 await p.goto(origin,{waitUntil:'domcontentloaded',timeout:120000})
 const box=path.resolve('work/v52-room-accounts');fs.mkdirSync(box,{recursive:true})
 const keyFile=path.join(box,'qa-'+i+'.json')
 const registered=fs.existsSync(keyFile)
 const c=registered?JSON.parse(fs.readFileSync(keyFile)):({email:'v52pose'+i+'-'+Date.now().toString(36)+'@example.invalid',nickname:'자세검수'+i+Date.now().toString(36).slice(-5),password:crypto.randomBytes(18).toString('hex')})
 const id=await p.evaluate(async({c,registered})=>{const csrf=(await(await fetch('/api/v1/auth/csrf')).json()).token;const r=await fetch('/api/v1/auth/'+(registered?'login':'signup'),{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-TOKEN':csrf},body:JSON.stringify(c)});if(!r.ok)throw Error('QA session HTTP '+r.status);const result=await r.json();return result.id},{c,registered})
 if(!registered){fs.writeFileSync(keyFile,JSON.stringify(c));record.accountsCreated++}
 return {ctx,p,id}
}
async function join(a,slug,flat){
 await a.p.goto('about:blank');await a.p.goto(origin+'/#/spaces/'+slug,{waitUntil:'domcontentloaded',timeout:120000})
 await a.p.getByRole('button',{name:flat?'평면도로 입장':'공간 입장',exact:true}).click()
 await a.p.getByText('공동 공부 공간',{exact:true}).waitFor()
 if(!flat)await a.p.locator('.viewport canvas').waitFor()
 await a.p.waitForFunction(()=>!document.querySelector('.room-loading'))
}
async function leave(a){
 const live=await read(a.p);if(!live.membership)return true
 const button=a.p.getByRole('button',{name:'공간 나가기',exact:true})
 if(await button.count()){await button.click();await until(async()=>!(await a.p.evaluate(async()=>(await(await fetch('/api/v1/me/active-state')).json()).membership)),22000);return true}
 const result=await a.p.evaluate(async()=>{const current=await(await fetch('/api/v1/me/active-state')).json();const m=current.membership;if(!m)return true;const csrf=(await(await fetch('/api/v1/auth/csrf')).json()).token;const body={tabId:m.tabId,controllerVersion:m.controllerVersion,expectedVersion:m.version};const r=await fetch('/api/v1/rooms/'+m.roomId+'/leave',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-TOKEN':csrf,'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(body)});return r.ok})
 return result&&!(await read(a.p)).membership
}
async function screenshot(p,file){await p.screenshot({path:path.join(out,file)});return file}
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
 const acc=[]
 if(process.env.ZERO_ROOM_RESUME&&fs.existsSync(path.join(out,'two-account.json'))){const prev=JSON.parse(fs.readFileSync(path.join(out,'two-account.json')));record.runs=prev.runs.filter(r=>r.visiblePeerRelease&&r.releaseOwners===0);record.previouslyCreatedAccounts=prev.accountsCreated||prev.previouslyCreatedAccounts;record.distinctQAAccounts=2}
 try{
  for(let i=0;i<2;i++)acc.push(await create(browser,i))
  const [actor,peer]=acc
  for(const [slug,types] of [['hangang-sunset',[['CHAIR','Study']]],['louvre-secret-study',[['TOILET_SEATED','ToiletStudy'],['SQUAT','SquatStudy']]]]){
   if(types.every(([kind])=>record.runs.some(r=>r.pose===kind)))continue;
   await join(actor,slug,true);await join(peer,slug,false);await peer.p.evaluate(id=>{window.__v52Subject=id},actor.id)
   for(const [kind,hold] of types){
    if(record.runs.some(r=>r.pose===kind))continue;
    const snap=await read(actor.p)
    const available=await actor.p.evaluate(async({slug,kind})=>{const j=await (await fetch('/models/'+slug+'.json')).json();return j.seats.filter(s=>s.seatPoseType===kind).toSorted((a,b)=>Math.hypot(a.interact[0]-j.spawn[0],a.interact[2]-j.spawn[2])-Math.hypot(b.interact[0]-j.spawn[0],b.interact[2]-j.spawn[2])).map(s=>s.seatId)},{slug,kind})
    const id=available.find(k=>!snap.members.some(m=>m.seatId===k));if(!id)throw Error('No available '+kind+' fixture')
    const row={room:slug,seat:id,pose:kind,observerImages:{}};record.runs.push(row)
    await actor.p.bringToFront();await actor.p.getByRole('button',{name:'좌석 목록',exact:true}).click();await actor.p.getByRole('button',{name:id+' 좌석',exact:true}).click()
    await actor.p.getByRole('button',{name:'일어나기',exact:true}).waitFor({timeout:120000})
    row.approved=(await read(actor.p)).membership?.seatId===id;if(!row.approved)throw Error('Seat command not committed')
    await peer.p.bringToFront()
    await peer.p.waitForFunction(({id,hold})=>window.__v52frame?.seat===id&&window.__v52frame?.mode===hold,{id,hold},{timeout:70000})
    const booth=kind!=='CHAIR'
    const seat=await peer.p.evaluate(async({slug,id})=>(await (await fetch('/models/'+slug+'.json')).json()).seats.find(s=>s.seatId===id),{slug,id})
    const facing=seat.yaw===0?1:-1
    const model=await peer.p.evaluate(()=>window.__v52frame)
    row.serverAndPeerMatch=model.pose===kind&&model.seat===id;row.actualPeerRig=model
    const full={seat:id,fov:booth?84:65,eye:booth?[.70,1.02,-.70]:[1.57,1.03,.30*facing],aim:[0,kind==='SQUAT'?.58:.76,-.075*facing]}
    const contact={seat:id,fov:booth?84:64,eye:booth?[.70,.68,.34]:[1.19,.64,.43*facing],aim:[0,kind==='SQUAT'?.28:.32,-.16*facing]}
    for(const [label,opt] of [['full',full],['contact',contact]]){
     await peer.p.evaluate(o=>{window.__v52Inspect=o},opt);await sleep(260);row.observerImages[label]=await screenshot(peer.p,kind+'-peer-'+label+'.png')
    }
    if(kind==='SQUAT'){
     await actor.p.reload({waitUntil:'domcontentloaded',timeout:120000});await actor.p.getByRole('button',{name:'일어나기',exact:true}).waitFor()
     row.restoredAfterActorReload=(await read(actor.p)).membership?.seatId===id
     await peer.p.reload({waitUntil:'domcontentloaded',timeout:120000});await peer.p.waitForFunction(()=>!!window.__v52frame)
     await peer.p.evaluate(({id,opt})=>{window.__v52Subject=id;window.__v52Inspect=opt},{id:actor.id,opt:full})
     await peer.p.waitForFunction(x=>window.__v52frame?.mode==='SquatStudy'&&window.__v52frame.seat===x,id)
     row.restoredAfterPeerReload=true;row.observerImages.restored=await screenshot(peer.p,'SQUAT-peer-restored.png')
    }
    await actor.p.bringToFront();await actor.p.getByRole('button',{name:'일어나기',exact:true}).click()
    const release=await until(async()=>{const x=await read(actor.p);return x.membership&&!x.membership.seatId?x:null})
    row.releaseOwners=release.members.filter(m=>m.seatId===id).length
    await peer.p.bringToFront();await peer.p.waitForFunction(()=>window.__v52frame?.mode==='Idle'&&!window.__v52frame.seat)
    row.visiblePeerRelease=true
    await peer.p.evaluate(()=>{window.__v52Inspect=null})
    if(!row.serverAndPeerMatch||row.releaseOwners!==0)throw Error('Peer or release mismatch')
   }
   for(const account of acc)record.cleanup.push({room:slug,departed:await leave(account)})
  }
 }finally{
  for(const account of acc){try{const done=await leave(account);record.cleanup.push({final:true,departed:done});if(!done)record.errors.push('QA membership cleanup incomplete')}catch(e){record.errors.push('Cleanup '+e.message)}}
  record.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'two-account.json'),JSON.stringify(record,null,2));await browser.close()
 }
}
run().catch(e=>{record.errors.push(String(e));fs.writeFileSync(path.join(out,'two-account.json'),JSON.stringify(record,null,2));console.error(e);process.exitCode=1})
