// Usage: node tests/client/figure-views.cjs [character ...] (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out='work/figure/'+(process.env.BASELINE?'before':'after'),dir='client/public/models/atelier'
fs.mkdirSync(out,{recursive:true})
const catalog=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
const chars=process.argv.length>2?process.argv.slice(2):Object.keys(catalog.slots.kind)
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
 const p=await b.newPage()
 p.setDefaultTimeout(90000)
 await p.goto('http://127.0.0.1:18390/models/wardrobe.json')
 if(process.env.STAGED)await p.route(/\/models\/atelier\/[a-z]+\.glb/,route=>{
   const file=new URL(route.request().url()).pathname.split('/').pop()
   return route.fulfill({path:'work/figure/build/'+file,contentType:'model/gltf-binary'})
 })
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
   r.setSize(640,640)
   const wear=dresser(gltf.scene),mix=new T.AnimationMixer(gltf.scene)
   const {lightFigure}=await import('/src/figureLight.ts')
   lightFigure(scene,r,gltf.scene)
   const images={},rows=[],o=signature(kind),parts=new Map()
   gltf.scene.traverse(n=>{if(n.userData.part)parts.set(n.userData.part,n)})
   function motion(name,t){
     mix.stopAllAction();const a=mix.clipAction(gltf.animations.find(a=>a.name===name)).reset().play()
     mix.update(t*a.getClip().duration);wear.move(t,name==='Walk'?1:0,name==='Study'?1:0)
   }
   const stats={load:ms}, views={}
   function snap(name,angle=0,zoom=1,y=1.05){
     cam.position.set(Math.sin(angle)*5,y,-Math.cos(angle)*5);cam.lookAt(0,y,0)
     cam.zoom=zoom;cam.updateProjectionMatrix()
     r.render(scene,cam)
     const gl=r.getContext(),w=640,data=new Uint8Array(w*w*4)
     gl.readPixels(0,0,w,w,gl.RGBA,gl.UNSIGNED_BYTE,data)
     let high=0,low=w,wide=0,spans=[]
     for(let row=0;row<w;row++){
       let l=w,h=0
       for(let i=0;i<w;i++)if(data[(row*w+i)*4+3]>140){l=Math.min(i,l);h=i}
       if(l<=h){high=row;low=Math.min(row,low);wide=Math.max(wide,h-l+1)}
       spans.push([l,h])
     }
     views[name]={height:high-low+1,width:wide,low,spans:spans.slice(low,high+1)}
     images[name]=r.domElement.toDataURL('image/webp',.97).split(',')[1]
   }
   wear.apply(o);motion('Idle',.47)
   for(const [k,a] of Object.entries({front:0,side:kind==='girl'||kind==='boy'?-1.57:1.57,back:Math.PI,quarter:.785}))snap(k,a)
   stats.triangles=r.info.render.triangles
   const head={giraffe:1.73,hamster:1.18,sheep:1.148}[kind]??1.411
   snap('head',.11,1.82,head);snap('joint',.49,2.49,kind==='hamster'?.65:.865)
   wear.apply({...o,face:'smile'});snap('smile',-.14,1.82,head);wear.apply(o)
   motion('Walk',.24);snap('walk',.65);motion('Study',.61);snap('sit',1.3)
   wear.apply({...o,...doc.sets.STUDY});motion('Idle',.45);snap('travel',.47)
   wear.apply({...o,...doc.sets.AIRWAYS});snap('cap',0)
   wear.dispose();r.dispose();r.forceContextLoss()
   return {images,stats,views}
 },{kind,doc:catalog})
 for(const [k,v] of Object.entries(result.images))fs.writeFileSync(out+'/'+kind+'-'+k+'.webp',Buffer.from(v,'base64'))
 delete result.images
 fs.writeFileSync(out+'/'+kind+'.json',JSON.stringify(result))
 console.log(kind,result.views.front.height,result.stats.triangles)
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,440));process.exitCode=1})
