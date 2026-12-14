// node tests/client/fashion-fit.cjs cards|all|smoke [kind ...] (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict')
const out=process.env.ATELIER_PROOF||'work/fashion',dir='client/public/models/fashion'
const doc=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
const mode=process.argv[2]||'smoke'
const sample={sheep:'011',croc:'034',leopard:'063',snow:'123',gecko:'112',beagle:'052',siam:'062',hamster:'015',giraffe:'074',boy:'043',girl:'111'}
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:95000})
 try{
 for(const kind of process.argv.length>3?process.argv.slice(3):Object.keys(sample)){
 const page=await browser.newPage(),errors=[]
 await page.route('**/favicon.ico',route=>route.fulfill({status:204}))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url().split('?')[0].split('/').pop())})
 page.on('pageerror',e=>errors.push(e.message.slice(0,240)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-410))})
 await page.goto('http://127.0.0.1:'+(process.env.STUDIO_GUEST?'18388':'18390')+'/models/wardrobe.json')
 await page.exposeFunction('storeImage',(name,v,card)=>fs.writeFileSync((card?dir:out)+'/'+name+'.webp',Buffer.from(v,'base64')))
 const report=await page.evaluate(async({kind,mode,choice,doc})=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),loaderPath=(await(await fetch('/src/aircraftAssets.ts')).text()).match(/["']([^"']+GLTFLoader[^"']*)["']/)[1],{GLTFLoader}=await import(loaderPath)
   const {dresser,signature,avatarAsset,selectPart}=await import('/src/wardrobe.ts')
   const {looks,pieces}=await import('/src/fashion.ts')
   const gltf=await new GLTFLoader().loadAsync(avatarAsset(kind))
   const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.01,20)
   scene.add(gltf.scene)
   const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
   r.setSize(mode==='cards'?352:520,mode==='cards'?352:520)
   const wear=dresser(gltf.scene),mix=new T.AnimationMixer(gltf.scene)
   const {lightFigure}=await import('/src/figureLight.ts')
   lightFigure(scene,r,gltf.scene)
   const height=gltf.scene.getObjectByName('Study_rig').userData.height
   const frames=[],drawn=new Set(),stats={},times=[]
   function pose(name,t){
     mix.stopAllAction();const a=mix.clipAction(gltf.animations.find(a=>a.name===name)).reset().play()
     mix.update(t*a.getClip().duration);wear.move(t,name==='Walk'?1:0,name==='Study'?1:0)
     gltf.scene.updateMatrixWorld(true)
   }
   const {productPhoto}=await import('/src/productPhoto.ts')
   async function snap(name,angle,targets){
     if(targets){
       const slots=targets.map(id=>pieces[id].slot)
       const image=productPhoto(r,gltf.scene,Object.fromEntries(targets.map(id=>[pieces[id].slot,id])),slots)
       await window.storeImage(name,image.split(',')[1],true)
       return
     }
     const target=new T.Vector3(0,height*.5,0)
     let span=height*1.105
     if(name.endsWith('-Study')){
       const box=new T.Box3(),p=new T.Vector3()
       gltf.scene.traverseVisible(m=>{if(m.isSkinnedMesh){
         for(let i=0;i<m.geometry.attributes.position.count;i+=3)box.expandByPoint(m.getVertexPosition(i,p))
       }})
       const v=box.getSize(new T.Vector3())
       if(!v.x)throw Error(name+' empty')
       span=Math.max(span,v.y*1.2,v.z*1.15)
       box.getCenter(target)
     }
     r.setClearColor(0xeee4d9,1)
     cam.position.set(Math.sin(angle)*5,kind==='croc'?1.36:.42,-Math.cos(angle)*5).add(target)
     cam.lookAt(target);cam.zoom=2/span;cam.updateProjectionMatrix()
     r.render(scene,cam)
     await window.storeImage(name,r.domElement.toDataURL('image/webp',.94).split(',')[1],false)
   }
   async function fps(key){
     for(let i=0;i<12;i++){await new Promise(requestAnimationFrame);r.render(scene,cam)}
     const values=[]
     for(let i=0;i<52;i++){values.push(await new Promise(requestAnimationFrame));mix.update(.016);r.render(scene,cam)}
     stats[key]={fps:+(51000/(values[51]-values[0])).toFixed(1),tris:r.info.render.triangles,calls:r.info.render.calls,geo:r.info.memory.geometries,textures:r.info.memory.textures,heapMiB:Math.round(performance.memory.usedJSHeapSize/1048576)}
   }
   wear.apply(signature(kind));pose('Idle',.5)
   if(mode!=='cards')await fps('before')
   for(const l of looks){
     if(mode==='smoke'&&choice!==l.id)continue
     const o=signature(kind)
     for(const slot of ['top','bottom','foot'])if(l[slot]){
       if(!doc.slots[slot][l[slot]])throw Error(l[slot]+' not available')
       selectPart(o,slot,l[slot])
     }
     const start=performance.now()
     wear.apply(o)
     if(!await wear.ready)throw Error('Load failed '+kind+' '+l.id)
     times.push(Math.round(performance.now()-start))
     const ids=[l.top,l.bottom,l.foot].filter(Boolean)
     for(const k of ids)if(!gltf.scene.getObjectByName(k)?.visible)throw Error(k)
     pose('Idle',.42)
     if(mode==='cards'){
       for(const k of ids)if(!drawn.has(k)){
         await snap(k,pieces[k].slot==='foot'?.52:.16,[k]);drawn.add(k)
       }
       await snap(l.id,.13,ids)
     }
     if(mode==='cards'||choice===l.id)await snap(kind+'-'+l.id,.11)
     for(const [motion,t] of [['Idle',.3],['Walk',.24],['Turn',.45],['SitDown',.76],['Study',.6],['StandUp',.32]]){
       pose(motion,t)
       if(mode==='all'&&l.id===choice){r.render(scene,cam)}
       const p=new T.Vector3()
       for(const k of ids)gltf.scene.getObjectByName(k).traverse(m=>{
         if(m.isSkinnedMesh)for(let i=0;i<m.geometry.attributes.position.count;i+=73){
           m.getVertexPosition(i,p)
           if(!(p.length()<3))throw Error(motion+' bounds '+k)
         }
       })
       if(choice===l.id&&['Walk','Study'].includes(motion))await snap(kind+'-'+motion,motion==='Walk'?.87:-1.04)
     }
     frames.push(l.id)
     if(mode!=='cards'&&choice===l.id){pose('Walk',.3);await fps('after')}
   }
   wear.dispose();r.dispose();r.forceContextLoss()
   return {kind,frames,stats,times,drawn:drawn.size}
 },{kind,mode,choice:sample[kind],doc})
 await page.close()
 assert.deepEqual(errors,[])
 fs.writeFileSync(out+'/'+mode+'-'+kind+'.json',JSON.stringify(report))
 console.log(kind,report.frames.length,report.drawn,JSON.stringify(report.stats))
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,1200));process.exitCode=1})
