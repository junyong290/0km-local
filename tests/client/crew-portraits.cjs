// Render the actual skinned web model with the studio palette. No reference bitmaps.
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out='../crew-review',base='http://127.0.0.1:18390'
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 try{
 const p=await b.newPage()
 await p.goto(base+'/models/wardrobe.json')
 const result=await p.evaluate(async()=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),{aircraftModel}=await import('/src/aircraftAssets.ts')
   const {dresser,selectPart}=await import('/src/wardrobe.ts')
   const doc=await (await fetch('/models/wardrobe.json')).json()
   const gltf=await aircraftModel('atlas-party')
   const scene=new T.Scene(),cam=new T.OrthographicCamera(-1.12,1.12,1.12,-1.12,.01,20)
   const key=new T.DirectionalLight(0xfff1dc,2.05),rim=new T.DirectionalLight(0xffddbb,1.8)
   key.position.set(3,6,-4);rim.position.set(-3,3,3)
   scene.add(gltf.scene,key,rim,new T.HemisphereLight(0xfff9ec,0xc9cfdf,1.65))
   const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
   r.setSize(480,480)
   const wear=dresser(gltf.scene),mix=new T.AnimationMixer(gltf.scene)
   mix.clipAction(gltf.animations.find(a=>a.name==='Idle')).play();mix.update(.5)
   const images={},stats={}
   for(const kind of Object.keys(doc.slots.kind)){
     const o={...doc.defaults};selectPart(o,'kind',kind);wear.apply(o)
     for(const [name,angle] of Object.entries({front:0,side:1.57,back:Math.PI,card:.23})){
       cam.position.set(Math.sin(angle)*5,1.19,-Math.cos(angle)*5);cam.lookAt(0,1,0)
       r.render(scene,cam)
       images[kind+'-'+name]=r.domElement.toDataURL('image/webp',.95).split(',')[1]
       stats[kind]={calls:r.info.render.calls,triangles:r.info.render.triangles}
     }
   }
   return {images,stats}
 })
 assert.equal(Object.keys(result.images).length,16)
 for(const [k,v] of Object.entries(result.images)){
   const bytes=Buffer.from(v,'base64')
   fs.writeFileSync(out+'/'+k+'.webp',bytes)
   if(k.endsWith('-card'))fs.writeFileSync('client/public/models/portraits/crew-'+k.split('-')[0]+'.webp',bytes)
 }
 console.log(result.stats);fs.writeFileSync(out+'/characters.json',JSON.stringify(result.stats,null,2))
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
