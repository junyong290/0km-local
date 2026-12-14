const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict'),{randomUUID}=require('crypto')
const out=process.env.ATELIER_PROOF||'work/look',origin='http://127.0.0.1:18390',report={}
fs.mkdirSync(out,{recursive:true})
async function api(p,url,body){
 const req=p.context().request,headers={}
 if(body){headers['X-CSRF-TOKEN']=(await (await req.get(origin+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(origin+'/api/v1'+url,{method:body?'POST':'GET',headers,data:body})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status()+' '+(await r.text()).slice(0,100))
 return (await r.text())?r.json():null
}
const wait=n=>new Promise(r=>setTimeout(r,n))

;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:100000})
 const p=await b.newPage({viewport:{width:1440,height:910},colorScheme:'light'})
 try{
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message.slice(0,150)))
 p.on('console',m=>{if(/(Item photo unavailable|WebGL: INVALID|0km fitting|GL_INVALID)/.test(m.text()))errors.push(m.text().slice(-120))})
 const btn=name=>p.getByRole('button',{name,exact:true}).first()
 const piece=id=>p.locator('[data-piece="'+id+'"]')
 const ready=async()=>{await p.locator('.orbit[aria-busy=false]').waitFor();await wait(220)}
 const snap=async label=>{
   await p.locator('.studio').evaluate(e=>e.scrollIntoView({block:'center'}))
   await wait(640)
   await p.screenshot({path:out+'/'+label+'.jpg',quality:95})
 }
 const doc=JSON.parse(fs.readFileSync('client/public/models/wardrobe.json'))
 await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',nickname:'게스트'+randomUUID().slice(0,5),password:randomUUID()})
 await p.goto(origin+'/#/avatar-studio')
 await p.locator('button.apply').waitFor()
 const original=await api(p,'/me/wardrobe')
 const ids=Object.keys(doc.slots.kind)
 for(const id of ids){
   await p.locator('.crew .item').filter({has:p.getByText(doc.slots.kind[id],{exact:true})}).click()
   await ready()
   assert(!await piece('racer').isDisabled()&&!await piece('washed').isDisabled())
   for(const [set,name,top,bottom] of [['croc','카이 룩','racer','wideCargo'],['leopard','레오 룩','washed','wideDenim']]){
     await btn(name).click();await ready()
     await p.locator('[data-piece="'+top+'"][aria-pressed=true]').waitFor()
     await p.locator('button.apply:enabled').waitFor()
     await Promise.all([p.waitForResponse(r=>r.url().endsWith('/me/wardrobe')&&r.request().method()==='PUT'&&r.ok()),p.locator('button.apply').click()])
     const w=await api(p,'/me/wardrobe')
     assert.deepEqual([w.outfit.kind,w.outfit.top,w.outfit.bottom,w.outfit.foot],[id,top,bottom,'court'])
     assert.equal(w.points,original.points);assert.deepEqual(w.owned,original.owned)
   }
   console.log(id,'2 saved')
 }
 const img=piece('washed').locator('img')
 await p.waitForFunction(()=>document.querySelector('[data-piece=washed] img').src.startsWith('data:image/'))
 const previous=await img.getAttribute('src')
 await btn('소나무').click()
 await p.waitForFunction(before=>{const src=document.querySelector('[data-piece=washed] img').src;return src!==before&&src.startsWith('data:image/')},previous)
 await btn('프리셋').click()
 await p.locator('.saved summary').click()
 await btn('현재 코디와 프리셋 저장').click()
 await p.getByText('현재 코디와 프리셋을 저장했습니다.').waitFor()
 await p.reload();await ready()
 const w=await api(p,'/me/wardrobe')
 assert.equal(w.outfit.color,'225847');assert.deepEqual(w.outfit,w.presets['1'])
 await p.locator('.theme-switch:visible').first().click();await wait(1050)
 await snap('dark')
 await btn('상점').click()
 assert.equal(await p.locator('.shop .product').count(),Object.keys(doc.rules).length)
 await piece('coat').click();await ready()
 assert(await p.locator('button.apply').isDisabled())
 assert(await piece('beanie').innerText().then(t=>t.includes('30 P')))
 await btn('보관함').click()
 assert.equal(await piece('coat').count(),0)
 assert.equal(await piece('washed').count(),1)
 await btn('꾸미기').click()
 await btn('카이 룩').click();await ready()
 let count=0
 for(const [slot,label] of Object.entries({top:'상의',bottom:'하의',foot:'신발',suit:'올인원',eyes:'안경',hat:'모자',bag:'가방',neck:'목 장식',audio:'헤드셋',pin:'배지'})){
   await p.locator('.tabs button').filter({hasText:new RegExp('^'+label+'$')}).click();await ready()
   const widths=await p.locator('.merch img').evaluateAll(async imgs=>{
    for(const img of imgs)img.loading='eager'
    await Promise.all(imgs.map(i=>i.decode()))
    return imgs.map(i=>i.naturalWidth)
   })
   assert(widths.length&&widths.every(v=>v===400||v===224),slot+' unexpected image')
   count+=widths.length
   if(slot==='eyes')await snap('dark-eyes')
 }
 assert.equal(count,215)
 await btn('상의').click()
 for(const width of [1366,1024,820,390,320]){
   await p.setViewportSize({width,height:width>600?768:844})
   await wait(350)
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
   if(width===390){
     await p.locator('.rack').evaluate(e=>e.scrollIntoView({block:'end'}))
     await wait(700);await p.screenshot({path:out+'/mobile.jpg',quality:95})
   }
 }
 assert.deepEqual(errors,[])
 console.log('verified',ids.length*2,'outfits',count,'item photos, dye, preset, reload, shop, points and widths')
 }catch(e){await p.screenshot({path:out+'/failure.jpg'}).catch(()=>{});throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e.stack.slice(0,720));process.exitCode=1})
