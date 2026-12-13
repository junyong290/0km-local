// Usage: node tests/client/atelier-perf.cjs (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out='work/figure22',dir='client/public/models/atelier'
fs.mkdirSync(out,{recursive:true})
const catalog=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
const chars=process.argv.length>2?process.argv.slice(2):Object.keys(catalog.slots.kind)
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
 const p=await b.newPage()
 p.setDefaultTimeout(90000)
 await p.goto('http://127.0.0.1:18390/models/wardrobe.json')

 // The measured baseline uses the preserved release under the same camera.
 if(process.env.BASELINE)await p.route(/\/models\/atelier\/[a-z]+\.glb/,route=>{
   const file=new URL(route.request().url()).pathname.split('/').pop()
   return route.fulfill({path:out+'/old/'+file,contentType:'model/gltf-binary'})
 })
 const result=await p.evaluate(async()=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),loaderPath=(await(await fetch('/src/aircraftAssets.ts')).text()).match(/["']([^"']+GLTFLoader[^"']*)["']/)[1],{GLTFLoader}=await import(loaderPath)
   const {dresser,signature,avatarAsset}=await import('/src/wardrobe.ts')

   const {clone}=await import((await(await fetch('/src/scene.ts')).text()).match(/["']([^"']+SkeletonUtils[^"']*)["']/)[1])
   const {batchTrims,distanceModels}=await import('/src/avatarDistance.ts')
   const levels=distanceModels(),r=new T.WebGLRenderer({antialias:true})
   r.setSize(1366,768)
   document.body.innerHTML='';document.body.appendChild(r.domElement)
   const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,1366/768,.1,60)
   cam.position.set(0,5,-9);cam.lookAt(0,.85,3)
   const key=new T.DirectionalLight(0xfff1e0,2.18)
   key.position.set(3,5,-4);scene.add(key,new T.HemisphereLight(0xfff9f4,0xddd1d4,1.73))
   const models=[],actors=[],stats=[]
   for(const id of ['snow','beagle','hamster','gecko','siam']){
     const g=await new GLTFLoader().loadAsync(avatarAsset(id))
     models.push({g,id})
   }
   for(let i=0;i<30;i++){
     const {g,id}=models[i%5],obj=clone(g.scene)
     const dress=dresser(obj);dress.apply({...signature(id),eyes:'reader',bag:'college'})
     obj.position.set((i%6-2.5)*1.33,0,Math.floor(i/6)*1.8)
     const mix=new T.AnimationMixer(obj)
     mix.clipAction(g.animations.find(a=>a.name==='Walk')).play()
     batchTrims(obj);levels.bind(obj)(cam.position.distanceToSquared(obj.position))
     actors.push({mix,dress});scene.add(obj)
     if([0,9,29].includes(i)){
       const times=[]
       for(let k=0;k<68;k++){
         await new Promise(requestAnimationFrame)
         const t=performance.now();for(const a of actors){a.mix.update(.017);a.dress.move(t/1000,1,0)}
         r.render(scene,cam);if(k>=7)times.push(t)
       }
       const intervals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
       stats.push({actors:i+1,fps:60000/(times.at(-1)-times[0]),p95:intervals[56],calls:r.info.render.calls,triangles:r.info.render.triangles,heap:performance.memory.usedJSHeapSize})
     }
   }
   return stats
 })
 console.log(result);fs.writeFileSync(out+(process.env.BASELINE?'/baseline.json':'/perf.json'),JSON.stringify(result,null,2))
 await p.screenshot({path:out+(process.env.BASELINE?'/baseline.jpg':'/crowd.jpg')})
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,330));process.exitCode=1})
