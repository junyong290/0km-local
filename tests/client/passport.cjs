// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/passport/'
fs.mkdirSync(dir,{recursive:true})
const phase=process.argv[2]||'pc'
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
 const p=await b.newPage({viewport:light?{width:390,height:844}:{width:1280,height:850},isMobile:light,hasTouch:light,deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 p.on('pageerror',e=>{console.log('browser',e.message.slice(0,130));issues.push(e.message.slice(0,120))})
 p.setDefaultTimeout(40000)
 p.login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 await api(p,'/auth/signup',{...p.login,nickname:nick+randomUUID().slice(0,4)})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}
const click=(p,sel)=>p.locator(sel).first().click()
const read=(p,id='')=>api(p,'/me/passport'+(id?'?id='+id:''))
const ready=async p=>{
 await button(p,'이미지로 저장').waitFor()
 await wait(400)
}
async function screen(p,name){
 await wait(500)
 const desk=p.locator('.pass-desk')
 await desk.evaluate(el=>{
   const box=el.getBoundingClientRect()
   window.scrollBy({top:box.top-Math.max(64,(innerHeight-box.height+62)/2),behavior:'instant'})
 })
 await wait(350)
 const box=await desk.boundingBox()
 assert(box.width<=p.viewportSize().width+1,JSON.stringify(box))
 // The decorative passport guilloche extends beyond the desk and is clipped intentionally.
 const outside=await desk.evaluate(el=>{
   const {left,right}=el.getBoundingClientRect()
   return [...el.querySelectorAll('.pass-book,.pass-mast > *,input,button:not(.pass-cover),.pass-controls')].filter(item=>{
     const rect=item.getBoundingClientRect()
     return rect.width && (rect.left<left-1 || rect.right>right+1)
   }).map(item=>item.className || item.tagName)
 })
 assert.deepEqual(outside,[])
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await desk.screenshot({path:dir+name+'.png'})
}
async function download(p,name) {
 const event=p.waitForEvent('download')
 await click(p,'.pass-export button')
 const file=await event
 assert.match(file.suggestedFilename(),/^0km-study-\d{4}-\d\d-\d\d\.png$/)
 await file.saveAs(dir+name+'.png')
 const png=fs.readFileSync(dir+name+'.png')
 assert.equal(png.readUInt32BE(16),1080)
 assert.equal(png.readUInt32BE(20),1350)
 console.log('PNG',name,png.length)
 return png
}

async function cafe(p){
 const state=async()=> (await api(p,'/me/active-state')).focus
 await p.goto(base+'/#/spaces/hangang-sunset')
 await button(p,'평면도로 입장').click()
 await button(p,'채팅').waitFor()
 await p.locator('.room-loading').waitFor({state:'detached'})
 await wait(1800)
 await button(p,'집중 시작').click()
 await button(p,'일시정지').waitFor()
 await wait(2100)
 async function frozen(){
   const paused=await state()
   assert.equal(paused.state,'PAUSED')
   await wait(1500)
   assert.equal((await state()).focusedSeconds,paused.focusedSeconds)
   assert.equal((await read(p)).total,0)
   return paused
 }
 await button(p,'일시정지').click()
 await button(p,'재개').waitFor()
 const paused=await frozen()
 await button(p,'재개').click()
 await button(p,'일시정지').waitFor()
 await click(p,'.break-trigger')
 await click(p,'[data-game=tower]')
 await p.locator('.br-play').waitFor()
 await p.locator('.br-count').waitFor({state:'detached'})
 await frozen()
 await click(p,'.br-top button:last-child')
 await p.locator('.br').waitFor({state:'detached'})
 await button(p,'종료').click()
 await click(p,'.room-note .passport-notice')
 await ready(p)
 const space=await read(p)
 console.log('space after pause/game',space.spaceName,space.focusedSeconds)
 assert.equal(space.spaceName,'한강 노을 카페')
 assert.equal(space.id,paused.id)
 assert.equal(space.focusedSeconds,(await api(p,'/focus-sessions/'+space.id)).focusedSeconds)
 assert.equal(space.total,1)
 await screen(p,'space')
 await download(p,'space-print')
 await p.reload()
 await ready(p)
 assert.equal((await read(p)).total,1)
 await p.goBack()
 await button(p,'공간 나가기').click()
 await p.waitForURL('**/#/spaces/hangang-sunset')
}

async function board(p,mobile){
 const route=(await api(p,'/routes'))[0]
 const draft=await api(p,'/trip-drafts',{routeId:route.id,routeVersion:route.routeVersion})
 const d='/trip-drafts/'+draft.id
 const seat=await api(p,d+'/seat',{expectedVersion:draft.version,confirmedSeatId:'12F',layoutVersion:'1.0.0'},'PUT')
 const ticket=await api(p,d+'/ticket',{expectedVersion:seat.version})
 const trip=await api(p,d+'/board-and-start',{expectedVersion:ticket.version,ticketId:ticket.ticketId,timezone:'Asia/Seoul',targetMinutes:25})
 if(mobile)await wait(1700)
 else {
   await p.evaluate(()=>localStorage.setItem('studio.skipDescent','1'))
   await p.goto(base+'/#/flight')
   await p.locator('.air-player .break-trigger').waitFor({timeout:55000})
   await click(p,'.air-exit')
   await button(p,'기록 저장하고 나가기').click()
   await click(p,'.summary .passport-notice')
   await ready(p)
 }
 const path='/journeys/'+trip.id+'/exit'
 await api(p,path,{})
 await api(p,path,{})
 const saved=await read(p)
 assert.equal(saved.id,trip.focusId)
 assert(saved.airport && saved.origin && saved.destination)
 assert.equal(saved.focusedSeconds,(await api(p,'/focus-sessions/'+trip.focusId)).focusedSeconds)
 assert.equal(saved.total,2)
 console.log('flight',saved.destination,saved.origin,saved.airport,saved.focusedSeconds)
 return saved
}

async function verify(browser,p){
 const mobile=phase==='mobile'
 await p.goto(base+'/#/journal')
 await button(p,'나의 여권').click()
 await p.getByText('공부를 마치면 첫 번째 여행 기록이 남아요.').waitFor()
 console.log('empty OK')
 if(mobile){
   const f=await api(p,'/focus-sessions',{timezone:'Asia/Seoul',targetMinutes:5})
   await api(p,'/focus-sessions/'+f.id+'/end',{expectedVersion:f.version})
 } else await cafe(p)
 const flight=await board(p,mobile)
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind:'sheep'}},'PUT')
 assert.deepEqual((await read(p)).outfit,flight.outfit)
 assert.equal(flight.outfit.kind,'hamster')
 const other=await account(browser,'boy','서호')
 await assert.rejects(read(other,flight.id),/404/)
 const set=(p,memo)=>api(p,'/me/passport/'+flight.id+'/memo',{memo},'PUT')
 await assert.rejects(set(other,'타인'),/404/)
 await assert.rejects(set(p,'가'.repeat(101)),/422/)
 assert.equal((await read(other)).total,0)
 await other.close()
 console.log('snapshot, isolation, length OK')
 await p.goto(base+'/#/journal')
 await p.reload()
 await button(p,'나의 여권').click()
 await p.locator('.pass-cover').waitFor()
 await screen(p,phase+'-cover')
 if(mobile)await p.locator('.pass-cover').tap()
 else await button(p,'나의 여권 열기').press('Enter')
 await ready(p)
 const avatar=await p.locator('.traveller').getAttribute('src')
 const field=p.locator('#pass-memo'),saved=()=>p.getByText('저장됨',{exact:true}).waitFor()
 const check=p.locator('.pass-export input')
 assert.equal(await check.count(),0)
 await field.focus()
 await field.dispatchEvent('compositionstart')
 await field.fill('한글 조합 ㅈ')
 await wait(800)
 assert(!(await read(p)).memo)
 await field.fill('한글 조합 완료')
 await field.dispatchEvent('compositionend')
 await saved()
 assert.equal((await read(p)).memo,'한글 조합 완료')
 assert(!(await check.isChecked()))
 const clean=await download(p,phase+'-private')
 await p.route('**/me/passport/*/memo',route=>route.abort(),{times:1})
 await field.fill('다시 저장할 문장')
 await button(p,'재시도').click()
 await saved()
 assert.equal((await read(p)).memo,'다시 저장할 문장')
 console.log('IME and retry OK')
 const note='오늘은 어려웠던 문제를 끝까지 풀었다.'
 await p.route('**/me/passport/*/memo',async route=>{await wait(950);await route.continue()},{times:1})
 await field.fill(note)
 await button(p,'다음').click()
 await p.getByText('2 / 2',{exact:true}).waitFor()
 await field.fill('다른 페이지')
 await button(p,'이전').click()
 await p.getByText('1 / 2',{exact:true}).waitFor()
 assert.equal(await field.inputValue(),note)
 await saved()
 assert.equal((await read(p)).memo,note)
 assert.equal((await read(p,flight.older)).memo,'다른 페이지')
 console.log('rapid paging OK')
 await ready(p)
 assert.equal(await p.locator('.traveller').getAttribute('src')===avatar,true,'stable portrait')
 await check.check()
 await screen(p,phase+'-open')
 const shared=await download(p,phase+'-memo')
 assert(!clean.equals(shared))
 await api(p,'/auth/logout',{})
 await api(p,'/auth/login',p.login)
 await p.reload()
 await button(p,'나의 여권').click()
 await click(p,'.pass-cover')
 await ready(p)
 assert.equal(await field.inputValue(),note)
 assert(!(await check.isChecked()))
 await field.fill('')
 await field.blur()
 await saved()
 assert.equal((await read(p)).memo,null)
 console.log('relogin and deletion OK')
 await field.fill('오늘도 한 걸음 앞으로. '.repeat(10))
 assert.equal(Array.from(await field.inputValue()).length,100)
 await check.check()
 await download(p,phase+'-long')
 await saved()
 await p.evaluate(theme=>localStorage.setItem('atlas.theme',theme),mobile?'dark':'light')
 await p.reload()
 await button(p,'나의 여권').click()
 await click(p,'.pass-cover')
 await ready(p)
 await screen(p,phase+'-opposite')
 const opposite=await download(p,phase+'-opposite-print')
 assert(clean.equals(opposite),'default export ignores memo and theme')
 await button(p,'기록·통계').click()
 await p.locator('.post-row').first().waitFor()
 console.log('legacy journal sections OK')
}

async function errors(p){
 await p.emulateMedia({reducedMotion:'reduce'})
 await p.route('**/atelier/hamster.glb',route=>route.abort())
 await p.route('**/media/archipelago-75.webp',route=>route.abort())
 await p.goto(base+'/#/journal')
 await button(p,'공부 시작').click()
 await button(p,'여기서 시작').click()
 await button(p,'공부 종료').waitFor()
 await wait(1150)
 await button(p,'공부 종료').click()
 await button(p,'나의 여권').click()
 await p.locator('.pass-cover').waitFor()
 assert.equal(await p.locator('.pass-cover').evaluate(n=>getComputedStyle(n).transitionDuration),'0s')
 await click(p,'.pass-cover')
 await ready(p)
 await p.locator('.traveller').waitFor()
 await click(p,'.shot-action')
 await p.getByText(/아바타를 불러오지 못해 배경만/).waitFor()
 await button(p,'촬영 화면 닫기').click()
 const row=await read(p)
 assert.equal(row.total,1)
 assert(row.focusedSeconds>0)
 let downloads=0
 p.on('download',()=>{downloads++})
 await p.evaluate(()=>{
   const encode=HTMLCanvasElement.prototype.toBlob
   HTMLCanvasElement.prototype.toBlob=function(fn){HTMLCanvasElement.prototype.toBlob=encode;fn(null)}
 })

 await button(p,'이미지로 저장').click()
 await button(p,'다시 저장').waitFor()
 assert.equal(downloads,0)
 await download(p,'recovery')
 assert.equal(downloads,1)
 assert.deepEqual(await read(p),row)
 await screen(p,'recovery-view')
 await p.screenshot({path:dir+'full.png'})
 console.log('image fallback and PNG failure recovery OK')
 await p.setViewportSize({width:320,height:716})
 await screen(p,'narrow')
}
async function main(){
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 let p
 try {
   p=await account(b,'hamster','하루',phase==='mobile')
   if(phase==='errors')await errors(p)
   else await verify(b,p)
   assert.deepEqual(issues,[])
   console.log('PASS',phase)
 }catch(e){
   if(p)await p.screenshot({path:dir+'error-'+phase+'.png',timeout:5000}).catch(()=>{})
   throw e
 } finally {await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
