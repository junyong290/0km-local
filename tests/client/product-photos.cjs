// Rebuild the item catalog from visible garment layers on isolated Vite.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict')
const out='client/public/models'
const doc=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:95000})
 try{
 for(const kind of process.argv.length>2?process.argv.slice(2):['boy','hamster','croc','leopard']){
 const page=await browser.newPage(),errors=[]
 await page.route('**/favicon.ico',route=>route.fulfill({status:204}))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url().split('?')[0].split('/').pop())})
 page.on('pageerror',e=>errors.push(e.message.slice(0,240)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-410))})
 await page.goto('http://127.0.0.1:'+(process.env.STUDIO_GUEST?'18388':'18390')+'/models/wardrobe.json')
 await page.exposeFunction('storeImage',(name,v)=>fs.writeFileSync(out+(name.startsWith('thumb-')?'/atelier/':'/fashion/')+name+'.webp',Buffer.from(v,'base64')))
 const report=await page.evaluate(async({kind,doc})=>{
   const source=await (await fetch('/src/wardrobe.ts')).text()
   const path=source.match(/["']([^"']+\/three\.js[^"']*)["']/)[1]
   const T=await import(path),loaderPath=(await(await fetch('/src/aircraftAssets.ts')).text()).match(/["']([^"']+GLTFLoader[^"']*)["']/)[1],{GLTFLoader}=await import(loaderPath)
   const {dresser,signature,avatarAsset,selectPart}=await import('/src/wardrobe.ts')
   const gltf=await new GLTFLoader().loadAsync(avatarAsset(kind))
   const {productPhoto}=await import('/src/productPhoto.ts')
   const {pieces,looks}=await import('/src/fashion.ts')
   const r=new T.WebGLRenderer({alpha:true,antialias:true})
   const wear=dresser(gltf.scene),photos=new Set()
   async function dress(o){
     wear.apply(o)
     if(!await wear.ready)throw Error('load '+o.top)
   }
   async function shot(key,o,slots){
     const image=productPhoto(r,gltf.scene,o,slots)
     if(!image.startsWith('data:image/webp')||image.length<580)throw Error(key+' blank')
     await window.storeImage(key,image.split(',')[1])
     photos.add(key)
   }
   const model={puff:'hamster',racer:'croc',washed:'leopard',court:'croc',wideCargo:'croc',wideDenim:'leopard'}
   for(const s of ['top','bottom','foot','hat','eyes','neck','bag','audio','pin']){
     for(const id of Object.keys(doc.slots[s])){
       if(id==='none'||pieces[id]||(model[id]||'boy')!==kind)continue
       const o=signature(kind)
       selectPart(o,s,id)
       await dress(o)
       await shot('thumb-'+id,o,[s])
     }
   }
   if(kind==='boy'){
     for(const [key,set] of Object.entries(doc.sets)){
       const o={...signature(kind),...set}
       await dress(o);await shot('thumb-'+key,o,['top','bottom','foot'])
     }
   }
   if(['croc','leopard'].includes(kind)){
     const o=signature(kind)
     await dress(o);await shot('thumb-'+kind+'-set',o,['top','bottom','foot'])
   }
   wear.dispose();r.dispose();r.forceContextLoss()
   return photos.size
 },{kind,doc})
 await page.close();assert.deepEqual(errors,[])
 console.log(kind,report)
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack.slice(0,850));process.exitCode=1})
