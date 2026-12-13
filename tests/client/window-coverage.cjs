const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const out='work/service/'+(process.argv[2]||'after')
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 try{
 const p=await b.newPage({viewport:{width:1366,height:800}})
 p.setDefaultTimeout(80000)
 await p.route(/\/scene\.ts(?:\?|$)/,async r=>{
 const resp=await r.fetch(),src=await resp.text(),i=src.lastIndexOf('renderer.render(scene, camera)')
 assert(i>0)
 await r.fulfill({response:resp,body:src.slice(0,i)+'window.probe={renderer,camera,layout,model,scene,avatars,selfId};'+src.slice(i)})})
 for(const slug of ['gwangalli-ocean','hangang-sunset','eiffel-atelier','louvre-secret-study']){
 await p.goto('http://127.0.0.1:18390/#/rooms/'+slug+'?preview=1')
 await p.waitForFunction(s=>window.probe?.layout.slug===s&&probe.avatars.has(probe.selfId),slug)
 const save=name=>p.screenshot({path:out+'/'+slug+'-'+name+'.jpg',quality:88})
 await p.keyboard.down('w');await p.waitForTimeout(750);await p.keyboard.up('w');await save('walk')
 const count=await p.evaluate(()=>{
 let last=probe.layout.seats.filter(s=>s.camera[2]===probe.layout.seats[0].camera[2]).length
 return last})
 for(const [id,yaw] of [[1,1.13],[count,-1.13]]){
 await p.getByRole('button',{name:'좌석 목록'}).click()
 await p.getByLabel('seat_'+String(id).padStart(3,'0')+' 좌석',{exact:true}).click()
 await p.waitForTimeout(1500)
 await save(id+'-front')
 if(slug.includes('louvre'))break
 for(const [name,w,h,fov] of [['side',1366,800,57],['portrait',390,844,66],['wide',1680,720,75],['across',1366,800,57]]){
 const src=await p.evaluate(({w,h,yaw,fov,id})=>{
 const {camera,renderer,layout,scene}=window.probe,s=layout.seats[id-1],cam=camera.clone()
 cam.position.fromArray(s.camera);cam.lookAt(...s.look);cam.rotateY(yaw);cam.fov=fov;cam.aspect=w/h;cam.updateProjectionMatrix()
 const el=renderer.domElement,ow=el.width,oh=el.height;renderer.setSize(w,h,false);renderer.render(scene,cam)
 const data=el.toDataURL('image/jpeg',.91)
 renderer.setSize(ow,oh,false);return data.split(',')[1]
 },{w,h,yaw:name==='across'?-yaw:yaw,fov,id})
 fs.writeFileSync(out+'/'+slug+'-'+id+'-'+name+'.jpg',Buffer.from(src,'base64'))
 }
 await p.getByRole('button',{name:'시점 나가기'}).click()
 }
 console.log(slug,count,await p.evaluate(()=>[probe.camera.fov,probe.renderer.info.render.calls,probe.model.children.length,!!probe.model.getObjectByName('AtlasSurround')]))
 await p.goto('about:blank')
 }
 }finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,440));process.exitCode=1})
