// Render our own editable 3D scenes with the actual application GLBs, poses and materials.
// First run Blender assets/tools/atlas_views.py. No account or production data required.
const {chromium}=require('playwright-core'),fs=require('fs')
const out='client/public/art/atlas/',stage='work/service/blender/'
const names=process.argv.slice(2)
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 try{
 const p=await b.newPage({viewport:{width:1100,height:610}})
 p.setDefaultTimeout(60000)
 p.on('pageerror',e=>console.log(e.message.slice(0,110)))
 await p.route(/\/scene\.ts(?:\?|$)/,async r=>{
  const resp=await r.fetch(),src=await resp.text(),i=src.lastIndexOf('renderer.setAnimationLoop(')
  await r.fulfill({response:resp,body:src.slice(0,i)+'window.renderTools={renderer,scene,model,camera,THREE,GLTFLoader,dresser};'+src.slice(i)})
 })
 for(const name of names.length?names:['gwangalli-ocean','eiffel-atelier','louvre-secret-study','hangang-sunset','salon','collection']){
 const slug=['salon','collection'].includes(name)?'hangang-sunset':name
 const camera=JSON.parse(fs.readFileSync(stage+slug+'.json'))
 await p.goto('http://127.0.0.1:18390/#/explore')
 await p.locator('.hero-img').waitFor()
 const shot=await p.evaluate(async({slug,name,camera:view})=>{
   const {createRoomScene}=await import('/src/scene.ts')
   const {signature,avatarAsset}=await import('/src/wardrobe.ts')
   const layout=await(await fetch('/models/'+slug+'.json')).json()
   const host=document.createElement('div');host.style='position:fixed;inset:0;z-index:200;width:980px;height:580px'
   document.body.appendChild(host)
   const room=await createRoomScene(host,layout,new AbortController().signal,{enabled:()=>true,preview:true})
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   if(!window.renderTools) throw Error("Cannot read scene renderer")
   const {renderer:r,scene,model,camera:cam,THREE:T,GLTFLoader,dresser}=window.renderTools
   if(!model.getObjectByName('AtlasSurround')&&!slug.includes('louvre'))throw Error('missing UV shell')
   r.setAnimationLoop(null)
   const w=2400,h=name==='collection'?980:name==='salon'?860:1380
   r.setSize(w,h,false)
   cam.aspect=w/h;cam.position.fromArray(view.eye)
   cam.lookAt(...view.look);cam.fov=2*Math.atan(Math.tan(view.fov/2)/cam.aspect)*180/Math.PI
   cam.updateProjectionMatrix()
   const loader=new GLTFLoader()
   async function actor(id,pos,yaw,pose){
    const g=await loader.loadAsync(avatarAsset(id)),obj=g.scene
    const wear=dresser(obj)
    wear.apply(signature(id))
    const mix=new T.AnimationMixer(obj)
    const clip=g.animations.find(a=>a.name===pose)
    if(clip){mix.clipAction(clip).play();mix.update(.32)}
    obj.position.fromArray(pos);obj.rotation.y=yaw
    obj.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false}})
    scene.add(obj)
   }
   if(name==='louvre-secret-study'){
     for(const seat of layout.seats.slice(22,25)){
       model.getObjectByName(seat.doorNode).rotation.y=seat.doorOpenY??1.36
       model.getObjectByName(seat.deskNode).rotation.x=seat.deskDeployedX??0
     }
   }
   if(name==='salon'){
     for(const [i,id,y] of [[15,'sheep',-.27],[16,'beagle',-.36],[17,'girl',-.42],[14,'hamster',-.5]]){
       const s=layout.seats[i];await actor(id,s.poseRoot,s.yaw+y,'Study')
     }
     cam.position.set(-8.9,1.64,1.05);cam.lookAt(-6.65,1.23,-2.5);cam.fov=28;cam.updateProjectionMatrix()
     const key=new T.DirectionalLight(0xffd2a2,1.25);key.position.set(4,6,-8);scene.add(key)
   }
   if(name==='collection'){
     scene.clear();scene.background=new T.Color(0xe5b08b)
     const light=new T.DirectionalLight(0xffedd6,2.45)
     light.castShadow=true;light.position.set(3,7,-6)
     Object.assign(light.shadow.camera,{left:-8,right:8,bottom:-7,top:7,near:.1,far:28})
     light.shadow.camera.updateProjectionMatrix()
     light.shadow.mapSize.set(2048,2048);light.shadow.bias=-.0003;light.shadow.normalBias=.014
     const rim=new T.DirectionalLight(0xffbe91,2.65);rim.position.set(-2,4,3)
     scene.add(light,rim,new T.HemisphereLight(0xfff4ec,0xffd3b8,1.61))
     const solid=(geo,color,x,y,z)=>{
       const o=new T.Mesh(geo,new T.MeshStandardMaterial({color,roughness:.72}))
       o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;scene.add(o);return o
     }
     solid(new T.BoxGeometry(32,.1,24),0xcc8e68,0,-.06,0)
     solid(new T.BoxGeometry(32,14,.1),0xa76349,0,3,4)
     for(let x=-5;x<=9;x+=2.35)solid(new T.CylinderGeometry(1.15,1.15,12,48),0xc4815c,x,4,4.3)
     const cn=document.createElement('canvas');cn.width=cn.height=128;const cc=cn.getContext('2d')
     const grad=cc.createRadialGradient(64,64,1,64,64,64);grad.addColorStop(0,'#4a261acc');grad.addColorStop(1,'#4a261a00')
     cc.fillStyle=grad;cc.fillRect(0,0,128,128)
     const sh=new T.MeshBasicMaterial({map:new T.CanvasTexture(cn),transparent:true,depthWrite:false})
     const line=[
       ['giraffe',-2.84,1.07,1.28],['boy',-1.7,1.14,1.26],['siam',-.56,1.21,1.26],
       ['girl',.58,1.14,1.26],['gecko',1.72,1.09,1.26],['sheep',2.86,.98,1.26],
       ['snow',-2.36,.12,-.29],['leopard',-1.18,.084,-.53],['hamster',0,.105,-.64],
       ['croc',1.18,.084,-.53],['beagle',2.36,.12,-.29],
     ]
     for(const [id,x,y,z] of line){
       solid(new T.CylinderGeometry(.571,.574,y,64),0xf2cba4,x,y/2,z)
       const spot=new T.Mesh(new T.PlaneGeometry(1.33,1.24),sh);spot.position.set(x,y+.005,z);spot.rotation.x=-Math.PI/2;scene.add(spot)
       await actor(id,[x,y,z],x*.105-.13,'Idle')
     }
     cam.position.set(-.5,3.86,-14.8);cam.lookAt(2.00,1.43,.18);cam.fov=18;cam.updateProjectionMatrix()
   }
   r.shadowMap.needsUpdate=true;r.render(scene,cam)
   const pic=r.domElement.toDataURL('image/webp',.945).split(',')[1]
   const sub=document.createElement('canvas');sub.width=880;sub.height=Math.round(880*h/w)
   const ctx=sub.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(r.domElement,0,0,sub.width,sub.height)
   return [pic,sub.toDataURL('image/webp',.9).split(',')[1],sub.toDataURL('image/jpeg',.9).split(',')[1]]
 },{slug,name,camera})
 fs.writeFileSync(out+name+'.webp',Buffer.from(shot[0],'base64'))
 fs.writeFileSync(out+name+'-sm.webp',Buffer.from(shot[1],'base64'))
 fs.writeFileSync(stage+name+'.jpg',Buffer.from(shot[2],'base64'))
 console.log(name,Math.round(shot[0].length*.75))
 await p.goto('about:blank')
 }
 }finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,430));process.exitCode=1})
