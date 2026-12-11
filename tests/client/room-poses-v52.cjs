const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const project=path.resolve(process.env.ZERO_PROJECT||path.resolve(__dirname,'../..'))
const {chromium}=require(path.join(project,'tests/client/node_modules/playwright-core'))
const out=path.join(project,'tests/evidence/v52/rooms')
const scratch=path.resolve(process.env.ZERO_ROOM_MOVIE_DIR||'work/v52-room-frames')
const origin=process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18386'
const wait=ms=>new Promise(r=>setTimeout(r,ms))
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(scratch,{recursive:true})
const sourceSHA={}
const observation={origin,startedAt:new Date().toISOString(),viewport:[1440,900],runs:[],errors:[],scope:'Actual app preview. Product first-person images use the live camera. The additional observer camera shows the same rig and furniture during the same accepted preview action. Preview writes no study or membership records.'}
const instrument=`(()=>{const a=avatars.get('preview');const pos=(n)=>n?n.getWorldPosition(n.position.clone()).toArray():null;
const s=a && (seats.get(a.seatId)||a.previousSeat);
window.__v52frame={t:performance.now(),mode:a?.mode??'',seat:a?.seatId??'',actor:a?.model.position.toArray(),eye:camera.position.toArray(),pose:s?.seatPoseType??'',door:s?.doorNode?scene.getObjectByName(s.doorNode)?.rotation.y:null,desk:s?.deskNode?scene.getObjectByName(s.deskNode)?.rotation.x:null,visible:a?.model.visible??false,shadow:renderer.shadowMap.enabled,joints:a?Object.fromEntries(['Hip','ShinL','ShinR','FootL','FootR','HandL','HandR'].map(n=>[n,pos(a.model.getObjectByName(n))])):null};
const old=window.__v52trail??(window.__v52trail=[]);
if(!old.length||old[old.length-1].mode!==window.__v52frame.mode||performance.now()-old[old.length-1].t>135){old.push(window.__v52frame);if(old.length>1100)old.shift()}
const o=window.__v52Inspect;if(o&&a){const st=seats.get(o.seat);if(st){const b=window.__v52camera??(window.__v52camera=camera.clone());b.aspect=camera.aspect;b.fov=o.fov;b.near=.025;b.updateProjectionMatrix();const [x,y,z]=st.poseRoot||st.sit;b.position.set(x+o.eye[0],o.eye[1],z+o.eye[2]);b.lookAt(x+o.aim[0],o.aim[1],z+o.aim[2]);const av=a.model.visible,cv=a.contact.visible;a.model.visible=true;a.contact.visible=true;renderer.render(scene,b);a.model.visible=av;a.contact.visible=cv;return}}renderer.render(scene,camera)})()`
function file(n){return path.join(out,n)}
async function captureMovie(page,key){
 const dest=path.join(scratch,key+'-'+Date.now());fs.mkdirSync(dest,{recursive:true})
 const c=await page.context().newCDPSession(page);const frames=[];let live=true
 c.on('Page.screencastFrame',ev=>{c.send('Page.screencastFrameAck',{sessionId:ev.sessionId}).catch(()=>{});if(!live)return;const n=String(frames.length+1).padStart(5,'0')+'.jpg';fs.writeFileSync(path.join(dest,n),Buffer.from(ev.data,'base64'));frames.push({file:n,t:ev.metadata.timestamp})})
 await c.send('Page.startScreencast',{format:'jpeg',quality:84,maxWidth:1100,maxHeight:688,everyNthFrame:2})
 return async()=>{live=false;await c.send('Page.stopScreencast');await c.detach();fs.writeFileSync(path.join(dest,'clock.json'),JSON.stringify(frames));return {frameDir:dest,frames:frames.length}}
}
async function shot(page,n){await page.screenshot({path:file(n+'.png'),timeout:30000});return n+'.png'}
async function waitMode(page,mode){await page.waitForFunction(m=>window.__v52frame?.mode===m,mode,{timeout:68000})}
async function select(page,id){await page.getByRole('button',{name:'좌석 목록',exact:true}).click();await page.getByRole('button',{name:id+' 좌석',exact:true}).click()}
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
 try{
  const ctx=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'no-preference'})
  await ctx.route(/\/src\/scene\.ts(?:\?|$)/,async route=>{const r=await route.fetch();const js=await r.text();const re=/renderer\.render\(\s*scene\s*,\s*camera\s*\)/;if(!re.test(js))throw Error('Scene render boundary missing');await route.fulfill({response:r,body:js.replace(re,()=>instrument)})})
  const p=await ctx.newPage();p.setDefaultTimeout(55000)
  p.on('pageerror',e=>observation.errors.push(String(e)))
  p.on('response',async r=>{try{const u=new URL(r.url());if(/\/models\/[^/]+\.glb$/.test(u.pathname)&&r.ok())sourceSHA[u.pathname]={status:r.status(),sha256:crypto.createHash('sha256').update(await r.body()).digest('hex')}}catch{}})
  const rooms=[['hangang-sunset','seat_001','CHAIR','Study'],['louvre-secret-study','seat_001','TOILET_SEATED','ToiletStudy'],['louvre-secret-study','seat_028','SQUAT','SquatStudy']]
  if(process.env.ZERO_ROOM_RESUME && fs.existsSync(file('browser.json'))){const previous=JSON.parse(fs.readFileSync(file('browser.json'))); observation.runs=previous.runs.filter(r=>r.release && r.hold && r.movie?.frames>5); Object.assign(sourceSHA,previous.responses)}
  for(const [slug,seat,typ,holding] of rooms){
   if(observation.runs.some(r=>r.pose===typ))continue;
   await p.goto(origin+'/#/rooms/'+slug+'?preview=1',{waitUntil:'domcontentloaded',timeout:100000})
   await waitMode(p,'Idle')
   const row={slug,seat,pose:typ,source:'actual product preview with a local-only diagnostic observer',pics:{}}
   observation.runs.push(row)
   row.pics.entry=await shot(p,typ+'-entry')
   const booth=typ!=='CHAIR'
   const opt={seat,fov:booth?84:56,eye:booth?[.69,1.08,-.71]:[1.22,1.31,-1.16],aim:[0,typ==='SQUAT'?.56:.77,-.03]}
   await p.evaluate(o=>{window.__v52Inspect=o;window.__v52trail=[]},opt)
   await wait(220);row.pics.fixture=await shot(p,typ+'-fixture')
   const stop=await captureMovie(p,typ)
   try{
    await select(p,seat)
    await waitMode(p,holding);await wait(350)
    row.pics.seated=await shot(p,typ+'-seated-observer')
    row.hold=await p.evaluate(()=>window.__v52frame)
    await p.evaluate(()=>{window.__v52Inspect=null});await wait(220)
    row.pics.eye=await shot(p,typ+'-seated-eye')
    await p.evaluate(o=>{window.__v52Inspect=o},opt)
    await p.getByRole('button',{name:'시점 나가기',exact:true}).click()
    await waitMode(p,'Idle');await wait(220)
    row.release=await p.evaluate(()=>window.__v52frame)
    row.pics.released=await shot(p,typ+'-released')
    row.trace=await p.evaluate(()=>window.__v52trail)
   }finally{row.movie=await stop()}
   await p.evaluate(()=>{window.__v52Inspect=null})
   if(row.hold.pose!==typ||row.hold.seat!==seat||row.release.seat)throw Error('Wrong seat transition')
   await p.goto('about:blank')
  }
  await ctx.close()
 }finally{observation.responses=sourceSHA;observation.finishedAt=new Date().toISOString();fs.writeFileSync(file('browser.json'),JSON.stringify(observation,null,2));await browser.close()}
}
module.exports={instrument};
if(require.main===module)run().catch(e=>{observation.errors.push(String(e));fs.writeFileSync(file('browser.json'),JSON.stringify(observation,null,2));console.error(e);process.exitCode=1})
