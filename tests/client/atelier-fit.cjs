// Usage: node tests/client/atelier-fit.cjs [character ...] (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out=process.env.ATELIER_PROOF||'work/figure22',dir='client/public/models/atelier'
fs.mkdirSync(out,{recursive:true})
const catalog=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
const chars=process.argv.length>2?process.argv.slice(2):Object.keys(catalog.slots.kind)
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
 const p=await b.newPage()
 p.setDefaultTimeout(90000)
 await p.goto('http://127.0.0.1:18390/models/wardrobe.json')
 for(const kind of chars){
 const result=await p.evaluate(async({kind,doc})=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),loaderPath=(await(await fetch('/src/aircraftAssets.ts')).text()).match(/["']([^"']+GLTFLoader[^"']*)["']/)[1],{GLTFLoader}=await import(loaderPath)
   const {dresser,signature,avatarAsset}=await import('/src/wardrobe.ts')
   const time=performance.now(),gltf=await new GLTFLoader().loadAsync(avatarAsset(kind)),ms=performance.now()-time
   const scene=new T.Scene(),cam=new T.OrthographicCamera(-1.12,1.12,1.12,-1.12,.01,20)
   scene.add(gltf.scene)
   const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
   r.setSize(460,460)
   const wear=dresser(gltf.scene),mix=new T.AnimationMixer(gltf.scene)
   const {lightFigure}=await import('/src/figureLight.ts')
   lightFigure(scene,r,gltf.scene)
   const images={},rows=[],o=signature(kind),parts=new Map()
   gltf.scene.traverse(n=>{if(n.userData.part)parts.set(n.userData.part,n)})
   for(const [slot,v] of Object.entries(o)){
     if(doc.slots[slot] && !Object.hasOwn(doc.slots[slot],v)) throw Error(kind+' invalid '+slot+' '+v)
   }
   function motion(name,t){
     mix.stopAllAction();const a=mix.clipAction(gltf.animations.find(a=>a.name===name)).reset().play()
     mix.update(t*a.getClip().duration);wear.move(t,name==='Walk'?1:0,name==='Study'?1:0)
   }
   function snap(name,angle,zoom=1,ty=1){
     cam.position.set(Math.sin(angle)*5,ty+.19,-Math.cos(angle)*5);cam.lookAt(0,ty,0)
     cam.zoom=zoom;cam.updateProjectionMatrix()
     r.render(scene,cam)
     if(name)images[name]=r.domElement.toDataURL('image/webp',.94).split(',')[1]
   }
   wear.apply(o);motion('Idle',.47);snap('card',.25,1.89/(gltf.scene.getObjectByName('Study_rig').userData.height||1.89),.5*(gltf.scene.getObjectByName('Study_rig').userData.height||1.89))
   r.setClearColor(0xeadfd3,1)
   for(const [name,angle] of Object.entries({front:0,side:1.57,back:Math.PI}))snap(name,angle)
   const stats={calls:r.info.render.calls,triangles:r.info.render.triangles,loadMs:ms,heap:performance.memory.usedJSHeapSize}
   const t0=performance.now()
   for(let i=0;i<90;i++){await new Promise(requestAnimationFrame);mix.update(.016);r.render(scene,cam)}
   stats.fps=90000/(performance.now()-t0)
   for(const k of ['top','bottom','foot','hat','bag','neck','eyes','audio','pin'])for(const v of Object.keys(doc.slots[k])){
     if(v==='none'||/^[TBF]\d{3}$/.test(v))continue // tested by fashion-fit.cjs
     const blocked=doc.exclusions[kind][k]?.includes(v)
     if(blocked){rows.push([k,v,'restricted']);continue}
     wear.apply({...o,[k]:v})
     const mesh=parts.get(kind==='sheep'&&v==='shorts'?'fleece':v);if(!mesh?.visible)throw Error(kind+' missing '+k+' '+v)
     for(const [n,t,a] of [['Idle',.5,0],['Walk',.24,1.35],['Turn',.44,3.14],['SitDown',.73,-1.29],['Study',.55,.23]]){
       motion(n,t);snap('',a)
       if(!mesh.visible||!mesh.matrixWorld.elements.every(Number.isFinite))throw Error(kind+' '+v+' '+n)
     }
     rows.push([k,v,5])
     const hero=kind==='giraffe'&&['eyes','hat','neck'].includes(k)||kind==='snow'&&['hat','eyes'].includes(k)||kind==='siam'&&['eyes','hat'].includes(k)||kind==='gecko'&&['bag','bottom'].includes(k)||kind==='beagle'&&['audio','hat'].includes(k)||kind==='hamster'&&['top','foot'].includes(k)
     if(hero){motion('Idle',.32);snap(v,k==='bag'?2.8:.16,k==='eyes'?1.94:1,k==='eyes'?(kind==='giraffe'?1.65:1.44):1)}
     if(kind==='boy'||kind==='hamster'&&v==='puff'||kind==='croc'&&['racer','wideCargo','court'].includes(v)||kind==='leopard'&&['washed','wideDenim'].includes(v)){
       motion('Idle',.32);r.setClearColor(0,0)
       const head=['eyes','audio','hat'].includes(k),y=head?1.48:k==='foot'?.211:k==='bottom'?.46:.848
       snap('thumb-'+v,k==='bag'?2.7:.25,head?1.77:k==='foot'?3.5:2.47,y)
       r.setClearColor(0xeadfd3,1)
     }
   }
   wear.apply({...o,...doc.sets.STUDY});motion('Walk',.24);snap('walk',.52)
   motion('Study',.5);snap('sit',-1.2)
   wear.dispose();r.dispose();r.forceContextLoss()
   return {images,stats,rows}
 },{kind,doc:catalog})
 for(const [k,v] of Object.entries(result.images)){
    const bytes=Buffer.from(v,'base64')
    if(k==='card'||k.startsWith('thumb-'))fs.writeFileSync(dir+'/'+(k==='card'?kind:k)+'.webp',bytes)
    else fs.writeFileSync(out+'/'+kind+'-'+k+'.webp',bytes)
 }
 delete result.images
 fs.writeFileSync(out+'/'+kind+'.json',JSON.stringify(result))
 console.log(kind,result.stats,result.rows.length);assert(result.rows.length>=30)
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1})
