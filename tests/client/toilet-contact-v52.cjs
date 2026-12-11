const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const project=path.resolve(process.env.ZERO_PROJECT||path.join(__dirname,'../..'))
const {chromium}=require(path.join(project,'tests/client/node_modules/playwright-core'))
const {instrument}=require(path.join(project,'tests/client/room-poses-v52.cjs'))
const dir=path.resolve(process.env.ZERO_WC_OUTDIR||path.join(project,'tests/evidence/v52/rooms/toilet-final'))
fs.mkdirSync(dir,{recursive:true})
const observed={at:new Date().toISOString(),viewport:[1440,900],errors:[],responses:{}}
// Only the observer renderer uses a cutaway. Keep the app's camera, visible
// meshes, physics, action clips and first-person rendering intact.
const observerPass=String.raw`
if (!o.cutaway) { renderer.render(scene,b); }
else {
 const aim=new THREE.Vector3(x+o.aim[0],o.aim[1],z+o.aim[2]);
 b.near=b.position.distanceTo(aim)-.56;
 b.updateProjectionMatrix(); b.updateMatrixWorld(true);
 const blocked=new Set(), original=[];
 for(const name of [st.deskNode,st.doorNode]){
   const ob=model.getObjectByName(name);
   if(ob)blocked.add(ob);
 }
 const bone=n=>a.model.getObjectByName(n)?.getWorldPosition(new THREE.Vector3());
 const goals=[...st.footContacts,st.pelvisContact].map(pt=>new THREE.Vector3(...pt));
 for(const j of ['Hip','ShinL','ShinR','Head']){const pt=bone(j);if(pt)goals.push(pt);}
 const cache=window.__v52SightBlocks??(window.__v52SightBlocks=new Map());
 const key=st.seatId+'-'+a.mode;
 if(!cache.has(key)){
   const found=new Set(); const r=new THREE.Raycaster();r.near=b.near;
   for(const pt of goals){
     r.far=Math.max(r.near,pt.distanceTo(b.position)-.055);
     r.set(b.position,pt.clone().sub(b.position).normalize());
     for(const hit of r.intersectObjects(model.children,true)){
       if(-hit.point.clone().applyMatrix4(b.matrixWorldInverse).z < b.near)continue;
       let keep=false;
       for(let n=hit.object;n&&n!==scene;n=n.parent){
         if(!n.visible || n.name===st.seatNode || n.name==='Room_ShadowReceiver_Floor'){keep=true;break}
       }
       if(!keep)found.add(hit.object);
     }
   }
   cache.set(key,[...found]);
 }
 for(const node of cache.get(key))blocked.add(node);
 for(const node of blocked){original.push([node,node.visible]);node.visible=false}
 try{
   if(a.mode==='ToiletStudy' && !window.__v52SideAudit){
     let total=0,outside=0,lo=[1,1,1],hi=[-1,-1,-1];
     const v=new THREE.Vector3();
     a.model.traverse(n=>{if(!n.isSkinnedMesh)return;n.skeleton.update();
       const count=n.geometry.getAttribute('position').count;
       for(let i=0;i<count;i++){
         n.getVertexPosition(i,v);v.applyMatrix4(n.matrixWorld).project(b);
         const q=v.toArray();total++;if(q.some(c=>Math.abs(c)>1))outside++;
         for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],q[k]);hi[k]=Math.max(hi[k],q[k]);}
       }
     });
     window.__v52SideAudit={camera:b.position.toArray(),aim:aim.toArray(),verticalFov:b.fov,near:b.near,
        hiddenForThisPass:[...blocked].map(n=>n.name||n.parent?.name),totalSkinVertices:total,skinVerticesOutsideFrame:outside,
        ndcMin:lo,ndcMax:hi,projectedContacts:goals.slice(0,3).map(p=>p.clone().project(b).toArray())};
   }
   renderer.render(scene,b);
 }finally{for(const [node,visible] of original)node.visible=visible;}
}
`
const side={seat:'seat_001',fov:54.5,eye:[2.18,.89,-.83],aim:[0,.83,-.14],cutaway:true}
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1})
  await context.route(/\/src\/scene\.ts(?:\?|$)/,async route=>{
   const r=await route.fetch(),js=await r.text(),re=/renderer\.render\(\s*scene\s*,\s*camera\s*\)/
   if(!re.test(js))throw Error('missing observer hook')
   const observer=instrument.replace('st.poseRoot||st.sit','st.sit').replace('renderer.render(scene,b);',()=>observerPass)
   await route.fulfill({response:r,body:js.replace(re,()=>observer)})
  })
  const p=await context.newPage();p.on('pageerror',err=>observed.errors.push(String(err)))
  const loads=[]
  p.on('response',r=>{const u=new URL(r.url());if(/\/models\/(avatar-base|louvre-secret-study)\.glb$/.test(u.pathname))loads.push((async()=>{observed.responses[u.pathname]={status:r.status(),sha256:crypto.createHash('sha256').update(await r.body()).digest('hex')}})())})
  const origin=process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18386'
  await p.goto(origin+'/#/rooms/louvre-secret-study?preview=1',{waitUntil:'domcontentloaded',timeout:90000})
  const mode=async m=>p.waitForFunction(v=>window.__v52frame?.mode===v,m,{timeout:90000})
  await mode('Idle')
  await p.screenshot({path:path.join(dir,'louvre-entry.png')})
  async function view(o){
   await p.evaluate(setting=>{
    window.__v52Inspect=setting
    let elem=document.getElementById('v52-only-camera-label')
    if(!elem){elem=document.createElement('div');elem.id='v52-only-camera-label';elem.textContent='검수용 측면 · 책상과 전경 가림 제거';elem.style.cssText='position:fixed;z-index:100;top:77px;left:22px;padding:6px 12px;border-radius:7px;background:#153c39ed;color:#fff;font:600 14px/1.4 system-ui;pointer-events:none';document.body.append(elem)}
    elem.hidden=!setting?.cutaway
   },o)
  }
  let stopFilm=async()=>{}
  if(process.env.ZERO_WC_MOVIE==='1'){
   const frames=[],folder=path.resolve(process.env.ZERO_WC_FRAMES||'work/v52-wc-last-film');fs.mkdirSync(folder,{recursive:true})
   const cdp=await p.context().newCDPSession(p)
   cdp.on('Page.screencastFrame',event=>{
    cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
    const f=String(frames.length+1).padStart(5,'0')+'.jpg'
    fs.writeFileSync(path.join(folder,f),Buffer.from(event.data,'base64'))
    frames.push({file:f,t:event.metadata.timestamp})
   })
   await cdp.send('Page.startScreencast',{format:'jpeg',quality:86,maxWidth:1100,maxHeight:688,everyNthFrame:1})
   stopFilm=async()=>{await cdp.send('Page.stopScreencast');await cdp.detach();fs.writeFileSync(path.join(folder,'clock.json'),JSON.stringify(frames))
    if(frames.length<8)throw Error('Insufficient compositor frames for final WC movie')
    observed.movieFrames=frames.length;observed.movieSourceSpanSeconds=frames.at(-1).t-frames[0].t
   }
  }
  await view(side);await p.evaluate(()=>{window.__v52trail=[]})
  await p.getByRole('button',{name:'좌석 목록',exact:true}).click()
  await p.getByRole('button',{name:'seat_001 좌석',exact:true}).click()
  await mode('ToiletStudy');await p.waitForTimeout(450)
  observed.stable=await p.evaluate(()=>window.__v52frame)
  await p.screenshot({path:path.join(dir,'toilet-seated-observer.png')})
  if(process.env.ZERO_WC_MOVIE==='1'){
   await p.waitForTimeout(950)
   await p.screenshot({path:path.join(dir,'toilet-ring-contact-side.png')})
   observed.observer=await p.evaluate(()=>window.__v52SideAudit)
   if(!observed.observer?.totalSkinVertices||observed.observer.skinVerticesOutsideFrame)throw Error('Observer did not frame the entire skinned avatar')
   await p.waitForTimeout(850)
  }
  await view(null);await p.waitForTimeout(250)
  await p.screenshot({path:path.join(dir,'toilet-seated-eye.png')})
  await view(side)
  await p.getByRole('button',{name:'시점 나가기',exact:true}).click();await mode('Idle')
  await p.waitForTimeout(360);await stopFilm()
  await Promise.all(loads);observed.released=await p.evaluate(()=>window.__v52frame);observed.modes=await p.evaluate(()=>[...new Set(window.__v52trail.map(p=>p.mode))])
  const manifest=JSON.parse(fs.readFileSync(path.join(project,'client/public/models/avatar-base.json')))
  if(observed.stable.seat!=='seat_001'||observed.released.seat||observed.errors.length||observed.responses['/models/avatar-base.glb']?.sha256!==manifest.sha256)throw Error('unexpected pose or model')
  console.log('final corrected avatar served, held and released',manifest.sha256)
 } finally{await browser.close();fs.writeFileSync(path.join(dir,'browser.json'),JSON.stringify(observed,null,2)+'\n')}
}
main().catch(err=>{console.error(err);process.exitCode=1})
