// Usage: node tests/client/figure-views.cjs [character ...] (isolated Vite)
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out=(process.env.ATELIER_PROOF||'work/figure22')+'/'+(process.env.BASELINE?'before':'after'),dir='client/public/models/atelier'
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
   return route.fulfill({path:'work/figure22/build/'+file,contentType:'model/gltf-binary'})
 })
 for(const kind of chars){
 const result=await p.evaluate(async({kind,doc,baseline})=>{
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
   if(doc && !baseline){
    // Use the imported skin, including quantized weights and GLB primitive splits.
    function edges(name){
      const points=new Map()
      parts.get(name).traverse(n=>{
        if(!n.isSkinnedMesh)return
        const a=n.geometry.attributes.position
        for(let i=0;i<a.count;i++){
          const key=[a.getX(i),a.getY(i),a.getZ(i)].map(v=>Math.round(v*1e6)).join('/')
          points.set(key,[n,i])
        }
      })
      return points
    }
    const jacket=edges('shell')
    const at=([n,i])=>n.applyBoneTransform(i,new T.Vector3().fromBufferAttribute(n.geometry.attributes.position,i)).applyMatrix4(n.matrixWorld)
    const joints={}
    for(const name of ['sleeve','contrast','teeSleeve','puffSleeve','trimSleeve','woolArm','racerArm','washedArm']){
      if(!parts.has(name))continue
      const common=[...edges(name)].filter(([k])=>jacket.has(k))
      if(common.length<64)throw Error(kind+' '+name+' rim '+common.length)
      let peak=0,poses=0
      for(const action of ['Idle','Walk','Turn','SitDown','Study','Write','StandUp','CabinWalk','CabinSitDown']){
        for(const t of [.03,.24,.46,.67,.93]){
           motion(action,t);gltf.scene.updateMatrixWorld(true);poses++
           for(const [key,vertex] of common)peak=Math.max(peak,at(vertex).distanceTo(at(jacket.get(key))))
        }
      }
      if(!Number.isFinite(peak)||peak>.00025)throw Error(kind+' '+name+' gap '+peak)
      joints[name]={samples:poses,common:common.length,peakMM:peak*1000}
    }
    wear.apply(o);wear.blink(true)
    if(parts.get('open').visible||!parts.get('closed').visible)throw Error(kind+' blink')
    wear.blink(false)
    if(!parts.get('open').visible||parts.get('closed').visible)throw Error(kind+' unblink')
    stats.seams=joints
   }
   for(const [k,pose] of [['armSwing','Walk'],['study','Study'],['stand','StandUp']]){
     motion(pose,pose==='Walk'?.06:.58);snap(k,.49,1.79,kind==='hamster'?.65:.865)
   }
   wear.apply({...o,...doc.sets.STUDY});motion('Idle',.35);snap('stitch',-.57,1.82,kind==='hamster'?.65:.865)
   wear.dispose();r.dispose();r.forceContextLoss()
   return {images,stats,views}
 },{kind,doc:catalog,baseline:Boolean(process.env.BASELINE)})
 for(const [k,v] of Object.entries(result.images))fs.writeFileSync(out+'/'+kind+'-'+k+'.webp',Buffer.from(v,'base64'))
 delete result.images
 fs.writeFileSync(out+'/'+kind+'.json',JSON.stringify(result))
 console.log(kind,result.views.front.height,result.stats.triangles)
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,440));process.exitCode=1})
