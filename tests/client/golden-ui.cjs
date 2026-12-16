// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/golden/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'after'
const issues=[]

const wait=t=>new Promise(r=>setTimeout(r,t))
async function api(p,url,data,method=data?'POST':'GET'){
 const req=p.context().request,headers={}
 if(data){headers['X-CSRF-TOKEN']=(await (await req.get(base+'/api/v1/auth/csrf')).json()).token;headers['Idempotency-Key']=randomUUID()}
 const r=await req.fetch(base+'/api/v1'+url,{method,headers,data})
 if(!r.ok())throw Error(url.split('?')[0]+' '+r.status())
 return (await r.text())?r.json():null
}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
async function account(b,kind,nick,light=false){
 const context=await b.newContext({viewport:light?{width:390,height:844}:{width:1280,height:850},isMobile:light,hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 const p=await context.newPage()
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.setDefaultTimeout(95000)
 p.login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 await api(p,'/auth/signup',{...p.login,nickname:nick+randomUUID().slice(0,4)})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}

async function diary(p){
 const routes=await api(p,'/routes'), sessions={}
 for(const airport of ['DLC','FUK','HKG']){
   const route=routes.find(r=>r.arrivalAirport===airport)
   assert(route,airport)
   const draft=await api(p,'/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
   const d='/trip-drafts/'+draft.id
   const seat=await api(p,d+'/seat',{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'},'PUT')
   const ticket=await api(p,d+'/ticket',{expectedVersion:seat.version})
   const trip=await api(p,d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})
   await wait(1250)
   await api(p,'/journeys/'+trip.id+'/exit',{})
   sessions[airport]=trip.focusId
 }
 for(const [width,scheme] of [[1440,'dark'],[1440,'light'],[390,'light'],[320,'dark']]){
  await p.setViewportSize({width,height:900})
  await p.emulateMedia({colorScheme:scheme})
  await p.goto(base+'/#/journal')
  await p.reload()
  const box=p.locator('.dy-visits')
  await box.locator('article').nth(2).waitFor()
  await box.evaluate(e=>e.scrollIntoView({block:'center'}))
  await wait(950)
  const theme=await p.locator('html').getAttribute('data-theme')
  await box.screenshot({path:dir+phase+'-diary-'+width+'-'+scheme+'.png'})
  const gaps=await box.locator('article').evaluateAll(els=>els.map(el=>{
   const a=el.querySelector('small').getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect()
   return [+(b.left-a.right).toFixed(1), +(b.y+b.height/2-a.y-a.height/2).toFixed(1),b.x,el.scrollWidth-el.clientWidth]
  }))
  console.log(theme,width,gaps)
  if(phase!=='before'){
   assert(gaps.every(([gap,dy,x,overflow])=>(dy>16||(gap>=12&&gap<=17&&Math.abs(dy)<1)) && !overflow && x===gaps[0][2]))
   const airport=width===1440?(scheme==='light'?'FUK':'DLC'):'HKG'
   const req=p.waitForResponse(r=>r.url().includes('/me/passport?'))
   await box.locator('article').filter({hasText:airport}).locator('button').click()
   await button(p,'이미지로 저장').waitFor()
   assert.equal((await (await req).json()).id,sessions[airport])
  }
 }
}
async function closet(p){
 await p.setViewportSize({width:1440,height:980})
 const piece=id=>p.locator('[data-piece="'+id+'"]')
 const photo=id=>piece(id).locator('img').getAttribute('src')
 const ready=async()=>{await p.locator('.orbit[aria-busy=false]').waitFor();await wait(400)}
 await p.goto(base+'/#/avatar-studio')
 await piece('coat').waitFor()
 await ready()
 await p.locator('.studio').evaluate(e=>e.scrollIntoView({block:'center'}))
 await wait(900)
 await p.screenshot({path:dir+phase+'-closet.jpg',quality:95})
 await piece('coat').click();await ready()
 await p.screenshot({path:dir+phase+'-coat.jpg',quality:95})
 await p.locator('.orbit').first().screenshot({path:dir+phase+'-winter.png'})
 await piece('tee').evaluate(e=>e.scrollIntoView({block:'start'}))
 await wait(850)
 await p.screenshot({path:dir+phase+'-seven.jpg',quality:95})
 if(phase==='before')return
 assert(await p.locator('button.apply').isDisabled())
 await piece('zip').click();await ready()
 const old=await api(p,'/me/wardrobe')
 const other=await photo('tee')
 await button(p,'소나무').click();await ready()
 assert.equal(await photo('tee'),other)
 await piece('tee').click();await ready()
 assert.equal(await button(p,'원단색').getAttribute('aria-pressed'),'true')
 await piece('zip').click();await ready()
 assert.equal(await button(p,'소나무').getAttribute('aria-pressed'),'true')
 await p.locator('button.apply').click()
 await p.getByText('저장했습니다. 입장한 공간에도 반영됩니다.').waitFor()
 await p.reload();await ready()
 assert.equal(await button(p,'소나무').getAttribute('aria-pressed'),'true')
 await api(p,'/auth/logout',{})
 await api(p,'/auth/login',p.login)
 await p.reload();await ready()
 const result=await api(p,'/me/wardrobe')
 assert.equal(result.outfit.top,'zip');assert.equal(result.outfit.color,'225847')
 assert.deepEqual(old.owned,result.owned);assert.equal(old.points,result.points)
 assert.deepEqual(old.presets,result.presets)
 await piece('shirt').click();await ready()
 assert.equal(await button(p,'원단색').getAttribute('aria-pressed'),'true')
 await piece('zip').click();await ready()
 assert.equal(await button(p,'소나무').getAttribute('aria-pressed'),'true')
 console.log('dye isolation, reload, login and inventory OK')
}
;(async()=>{
 const b=await chromium.launch({channel:'chrome',timeout:99000,args:['--enable-gpu','--use-angle=d3d11']})
 try{
 for(const test of process.argv.slice(3)){
   const p=await account(b,'boy','바람')
   p.setDefaultTimeout(52000)
   await (test==='closet'?closet:diary)(p)
   await p.context().close()
 }
 assert.deepEqual(issues,[])
 }finally{await b.close()}
})().catch(e=>{console.error(String(e.stack).slice(0,580));process.exitCode=1})
