// Isolated product cards and fitting contact sheets. Run before, cards, then after.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict')
const out='work/golden',dir='client/public/models/fashion'

const mode=process.argv[2]||'after'
const ids=Object.keys(require('../../client/src/essentials.json'))
const roster=['sheep','croc','leopard','snow','gecko','beagle','siam','hamster','giraffe','boy','girl']
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:95000})
 try{
 for(const kind of process.argv.length>3?process.argv.slice(3):mode==='cards'?['leopard']:roster){
 const page=await browser.newPage(),errors=[]
 await page.route('**/favicon.ico',route=>route.fulfill({status:204}))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url().split('?')[0].split('/').pop())})
 page.on('pageerror',e=>errors.push(e.message.slice(0,240)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-410))})
 await page.goto('http://127.0.0.1:18390/models/wardrobe.json')
 await page.exposeFunction('storeImage',(name,v,card)=>fs.writeFileSync((card?dir:out)+'/'+name+'.webp',Buffer.from(v,'base64')))
 const report=await page.evaluate(async({kind,mode,ids})=>{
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
   const {stridePose}=await import('/src/stridePose.ts'),stride=stridePose(gltf.scene)
   function pose(name,t){
     mix.stopAllAction();const a=mix.clipAction(gltf.animations.find(a=>a.name===name)).reset().play()
     mix.update(t*a.getClip().duration);wear.move(t,name==='Walk'?1:0,name==='Study'?1:0)
     gltf.scene.updateMatrixWorld(true)
   }
   const {productPhoto}=await import('/src/productPhoto.ts')
   const control=['racer','washed',looks[0].top,'basic']
   const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d')
   const exportSheet=name=>window.storeImage(name,sheet.toDataURL('image/webp',.96).split(',')[1],false)
   async function grid(names,rows){
     const frames=['front','side','back','Walk','run','jump','Study']
     sheet.width=names.length*284;sheet.height=284*rows
     for(const [i,id] of names.entries()){
       const o=signature(kind)
       selectPart(o,'top',id)
       wear.apply(o)
       if(!await wear.ready)throw Error(kind+' / '+id)
       if(mode==='cards'){
         const image=productPhoto(r,gltf.scene,o,['top'])
         await window.storeImage(id,image.split(',')[1],true)
         continue
       }
       for(let j=0;j<rows;j++){
         const frame=frames[j]
         stride.reset()
         pose(frame==='Study'?'Study':j>=3?'Walk':'Idle',j>=3?.2:.5)
         stride.apply(frame==='run'?1:0,.24,frame==='jump'?.3:-1,.28)
         gltf.scene.updateMatrixWorld(true)
         const target=new T.Vector3(0,height*(frame==='Study'?.495:.5)+(frame==='jump'?.28:0),0)
         const yaw=j===1||j===4?1.57:j===2?Math.PI:j===6?.62:0
         r.setClearColor(0xede5dc,1)
         cam.position.set(Math.sin(yaw)*5,kind==='croc'?1.36:.42,-Math.cos(yaw)*5).add(target)
         cam.lookAt(target);cam.zoom=(frame==='Study'?1.58:1.77)/height;cam.updateProjectionMatrix()
         r.render(scene,cam)
         if(!r.info.render.triangles||r.getContext().isContextLost())throw Error(kind+' '+id+' '+frame)
         ctx.drawImage(r.domElement,i*284,j*284,284,284)
       }
     }
   }
   if(mode!=='cards'){
     await grid(control,1);await exportSheet(mode+'-control-'+kind)
   }
   await grid(ids,mode==='before'?1:7)
   if(mode!=='cards')await exportSheet(mode+'-fit-'+kind)
   r.dispose();r.forceContextLoss()
   return 'OK'
 },{kind,ids,mode})
 console.log(kind,mode,report)
 await page.close()
 assert.deepEqual(errors,[])
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(String(e.stack).slice(0,660));process.exitCode=1})
