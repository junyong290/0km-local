// node tests/client/street-fit.cjs [kind ...] (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict')
const out=process.env.ATELIER_PROOF||'work/look'
const doc=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:95000})
 try{
 for(const kind of process.argv.length>2?process.argv.slice(2):Object.keys(doc.slots.kind)){
 const page=await browser.newPage(),errors=[]
 await page.route('**/favicon.ico',route=>route.fulfill({status:204}))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url().split('?')[0].split('/').pop())})
 page.on('pageerror',e=>errors.push(e.message.slice(0,240)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-410))})
 await page.goto('http://127.0.0.1:'+(process.env.STUDIO_GUEST?'18388':'18390')+'/models/wardrobe.json')
 await page.exposeFunction('storeImage',(name,v)=>fs.writeFileSync(out+'/'+name+'.webp',Buffer.from(v,'base64')))
 const report=await page.evaluate(async({kind,doc})=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),loaderPath=(await(await fetch('/src/aircraftAssets.ts')).text()).match(/["']([^"']+GLTFLoader[^"']*)["']/)[1],{GLTFLoader}=await import(loaderPath)
   const {dresser,signature,avatarAsset,selectPart}=await import('/src/wardrobe.ts')
   const gltf=await new GLTFLoader().loadAsync(avatarAsset(kind))
   const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.01,20)
   scene.add(gltf.scene)
   const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
   r.setSize(380,380)
   const wear=dresser(gltf.scene),mix=new T.AnimationMixer(gltf.scene)
   const {lightFigure}=await import('/src/figureLight.ts')
   lightFigure(scene,r,gltf.scene)
   function pose(name,t){
     mix.stopAllAction();const a=mix.clipAction(gltf.animations.find(a=>a.name===name)).reset().play()
     mix.update(t*a.getClip().duration);wear.move(t,name==='Walk'?1:0,name==='Study'?1:0)
     gltf.scene.updateMatrixWorld(true)
   }
   const checks=[]
   const native=['croc','leopard'].includes(kind)
   for(const [top,bottom,reference] of [['racer','wideCargo','croc'],['washed','wideDenim','leopard']]){
     const o=signature(kind)
     for(const [slot,v] of Object.entries({top,bottom,foot:'court'})){
       if(doc.exclusions[kind][slot]?.includes(v))throw Error(kind+' '+v)
       selectPart(o,slot,v)
       if(o[{top:'color',bottom:'pants',foot:'shoes'}[slot]]!==signature(reference)[{top:'color',bottom:'pants',foot:'shoes'}[slot]])throw Error('original dye')
     }
     wear.apply(o)
     if(!await wear.ready)throw Error('fit failed '+kind)
     const active=new Set(),geos=[]
     gltf.scene.traverseVisible(n=>{if(n.userData.part)active.add(n.userData.part); if(n.isSkinnedMesh)geos.push(n)})
     for(const key of [top,top+'Arm',bottom,'court',native?'shell':'streetShell'])if(!active.has(key))throw Error(kind+' missing '+key)
     if(!native&&active.has('shell'))throw Error('double shirt')
     for(const [label,motion,t,yaw] of [['front','Idle',.52,0],['side','Idle',.52,Math.PI/2],['back','Idle',.52,Math.PI],['walk','Walk',.24,.83],['sit','Study',.51,-1.19]]){
       pose(motion,t)
       const p=new T.Vector3(),box=new T.Box3()
       for(const m of geos)for(let i=0;i<m.geometry.attributes.position.count;i+=17){
         m.getVertexPosition(i,p)
         if(!(p.length()<3))throw Error(kind+' '+label+' invalid vertex')
         box.expandByPoint(p)
       }
       const target=box.getCenter(p),sz=box.getSize(new T.Vector3())
       if(label!=='sit'){target.x=0;target.z=0}
       cam.position.set(Math.sin(yaw)*5,kind==='croc'&&label==='front'?1.42:.44,-Math.cos(yaw)*5).add(target)
       cam.lookAt(target);cam.zoom=2/(Math.max(sz.y,sz.z,sz.x)*1.15);cam.updateProjectionMatrix()
       r.setClearColor(0xf3eee6,1);r.render(scene,cam)
       await window.storeImage(kind+'-'+top+'-'+label,r.domElement.toDataURL('image/webp',.95).split(',')[1])
       checks.push([kind,top,label,r.info.render.triangles])
     }
   }
   // These legacy GLBs embed pigmented limbs next to the product layers.
   if(['sheep','beagle','hamster','siam'].includes(kind)){
     const {productPhoto}=await import('/src/productPhoto.ts')
     const o={...signature(kind),top:'tee',foot:'slides',bottom:'shorts',shoes:'457a5f'}
     wear.apply(o)
     if(!await wear.ready)throw Error('product fixture')
     for(const slot of ['top','foot','bottom']){
       const url=productPhoto(r,gltf.scene,o,[slot],224)
       if(url.length<580)throw Error('empty isolated photo '+kind+' '+slot)
       await window.storeImage(kind+'-item-'+slot,url.split(',')[1])
     }
   }
   const original=signature(kind)
   wear.apply(original)
   await wear.ready
   if(!native)gltf.scene.traverseVisible(n=>{if(n.userData.part==='streetShell')throw Error('dirty after restore')})
   wear.dispose();r.dispose();r.forceContextLoss()
   return checks
 },{kind,doc})
 await page.close();assert.deepEqual(errors,[])
 fs.writeFileSync(out+'/'+kind+'-street.json',JSON.stringify(report))
 console.log(kind,report.length)
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack.slice(0,850));process.exitCode=1})
