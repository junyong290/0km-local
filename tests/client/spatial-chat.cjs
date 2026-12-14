// Start-Studio.ps1 -Check -ServeOnly. Never create accounts on the personal server.
const { chromium }=require('playwright-core')
const { randomUUID }=require('node:crypto')
const fs=require('node:fs'), assert=require('node:assert/strict')
const base='http://127.0.0.1:18390', dir='work/speech/'
fs.mkdirSync(dir,{recursive:true})
const path=require('node:path'), out=path.resolve(dir)
const phase=process.argv[2]||'after'
const full=process.env.BOTH_3D==='1'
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
const shot=(p,n)=>p.screenshot({path:dir+(full?'full-':'')+n+'.png',timeout:45000})
async function account(b,kind,nick,light=false){
 const p=await b.newPage({viewport:{width:1120,height:720},deviceScaleFactor:1,colorScheme:light?'light':'dark',locale:'ko-KR'})
 p.on('pageerror',e=>issues.push(e.message.slice(0,120)))
 p.setDefaultTimeout(55000)
 const id=randomUUID().slice(0,4)
 await api(p,'/auth/signup',{email:randomUUID()+'@example.invalid',password:randomUUID(),nickname:nick+id})
 const w=await api(p,'/me/wardrobe')
 await api(p,'/me/wardrobe',{outfit:{...w.outfit,kind}},'PUT')
 return p
}
async function cafe(p,flat=false,slug='hangang-sunset'){
 await p.goto(base+'/#/spaces/'+slug,{waitUntil:'domcontentloaded'})
 await button(p,flat?'평면도로 입장':'공간 입장').click()
 await button(p,'채팅').waitFor()
 await p.locator('.room-loading').waitFor({state:'detached'})
 if(!flat)await p.locator('.viewport canvas').waitFor()
 await wait(1800)
}
async function fps(p,tag){
 const f=await p.evaluate(async()=>{
   const t=[],canvas=document.querySelector('.viewport canvas')||document.querySelector('.boarding-canvas canvas')
   await new Promise(resolve=>{const step=n=>{t.push(n);if(n-t[0]<3200)requestAnimationFrame(step);else resolve()};requestAnimationFrame(step)})
   return {fps:Math.round((t.length-1)*10000/(t.at(-1)-t[0]))/10,buffer:[canvas.width,canvas.height]}
 })
 console.log(tag,f);fs.writeFileSync(dir+tag+'.json',JSON.stringify(f))
}
async function record(p){
 const dir=path.join(out,full?'full-frames':'frames');fs.mkdirSync(dir,{recursive:true})
 const c=await p.context().newCDPSession(p),frames=[]
 c.on('Page.screencastFrame',f=>{
   c.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})
   const t=f.metadata.timestamp
   if(frames.length&&t-frames.at(-1).t<.051)return
   const name=frames.length+'.jpg';frames.push({name,t,data:f.data})
 })
 await c.send('Page.startScreencast',{format:'jpeg',quality:82,maxWidth:1360,maxHeight:850,everyNthFrame:1})
 return async()=>{
   await c.send('Page.stopScreencast');await c.detach()
   if(frames.length<2)return
   for(const frame of frames)fs.writeFileSync(path.join(dir,frame.name),Buffer.from(frame.data,'base64'))
   const list=frames.map((f,i)=>"file '"+f.name+"'\nduration "+Math.max(.01,(frames[i+1]?.t??f.t+.8)-f.t)).join('\n')
   fs.writeFileSync(path.join(dir,'times.txt'),list+"\nfile '"+frames.at(-1).name+"'\n")
   console.log('frames',frames.length)
 }
}
const editor=p=>p.locator('.space-chat textarea')
const remote=p=>p.locator('.head-tag:not(.own) .speech:visible')
const message=(p,value)=>p.locator('.chat-line span').filter({hasText:value})
const open=async p=>{if(!await editor(p).isVisible())await button(p,'채팅').click();await editor(p).waitFor()}
const close=async p=>p.locator('.space-chat button[aria-label="패널 닫기"]').click()
const walk=async(p,ms)=>{await p.keyboard.down('KeyW');await wait(ms);await p.keyboard.up('KeyW');await wait(480)}
async function send(p,text){
 await open(p)
 await editor(p).fill(text)
 await editor(p).press('Enter')
 await message(p,text).last().waitFor({state:'attached',timeout:6000})
}
async function style(p){
 console.log('contrast',await editor(p).evaluate(el=>{
    const css=getComputedStyle(el)
    return [css.color,css.backgroundColor,css.caretColor,getComputedStyle(el,'::placeholder').color]
 }))
}
async function checkState(a,p){
 const status=label=>p.locator('.head-tag:not(.own) svg[aria-label="'+label+'"]')
 await api(a,'/me/profile',{shareState:true},'PATCH')
 await button(a,'집중 시작').click()
 await button(a,'일시정지').waitFor({timeout:7500})
 await status('공부 중').waitFor({timeout:16000})
 await shot(p,'study')
 await button(a,'일시정지').click()
 await button(a,'재개').waitFor({timeout:6000})
 await status('휴식 중').waitFor({timeout:16000})
 await shot(p,'rest')
 await api(a,'/me/profile',{shareState:false},'PATCH')
 await status('휴식 중').waitFor({state:'detached',timeout:16000})
 await button(a,'종료').click()
 await button(a,'집중 시작').waitFor({timeout:6000})
 console.log('study, rest, share opt-out OK')
}
async function statusTest(b){
 const p=await account(b,'hamster','별이',true)
 await cafe(p)
 const a=await account(b,'giraffe','하늘')
 await cafe(a,true)
 await button(a,'좌석 목록').click()
 await button(a,'seat_025 좌석').click()
 await button(a,'일어나기').waitFor({timeout:32000})
 await walk(p,1350)
 await p.locator('.head-tag:not(.own):visible').waitFor({timeout:12000})
 await checkState(a,p)
}
async function cafeTest(b){
 const p=await account(b,'hamster','별이',phase!=='after-dark')
 await cafe(p)
 await fps(p,phase+'-cafe')
 await open(p)
 const edit=editor(p)
 await edit.fill('안녕! 오늘도 같이 공부할까?')
 await wait(420);await shot(p,phase+'-input');await style(p)
 if(phase==='after-dark')return
 await edit.fill('')
 assert(await button(p,'전송').isDisabled())
 await close(p)
 const a=await account(b,'giraffe','하늘')
 await cafe(a,!full)
 await walk(a,1750)
 if(full){
   await a.keyboard.down('KeyA')
   await wait(320)
   await a.keyboard.up('KeyA')
 }
 await walk(p,1130)
 await p.locator('.head-tag:not(.own):visible').waitFor({timeout:12000})
 await open(a);await style(a)
 const id=randomUUID().slice(0,4)
 const first=full?'노을 예쁘다. 오늘도 같이 공부할까?':'오늘도 창가에서 같이 공부할까?'
 const second=full?'좋아!\n영어 단어부터 외울게.':'좋아!\n나는 수학 풀게.'
 const draft='비공개 초안 '+id
 for(let i=0;i<3;i++){
   await editor(a).fill(draft+i)
   if(await p.locator('.head-tag:not(.own) .dots:visible').waitFor({timeout:1650}).then(()=>true,()=>false))break
   assert(i<2,'Missing typing indicator')
 }
 assert.equal(await p.getByText(draft).count(),0)
 await p.locator('.head-tag:not(.own) .dots').first().waitFor({state:'detached',timeout:5700})
 console.log('typing without draft, idle expiry OK')
 await p.bringToFront()
 const stop=await record(p)
 const prior=await message(p,first).count(),replies=await message(a,second).count()
 await editor(a).fill(first)
 await wait(710)
 await shot(p,'typing')
 await editor(a).press('Enter')
 await remote(p).filter({hasText:first}).waitFor({timeout:4600})
 await wait(510);await shot(p,'two-avatars')
 await open(p)
 await message(p,first).nth(prior).waitFor({timeout:8500})
 await edit.fill('좋아!')
 await edit.dispatchEvent('compositionstart')
 await edit.press('Enter')
 assert.equal(await message(a,second).count(),replies)
 await edit.dispatchEvent('compositionend')
 await wait(250)
 await edit.press('Shift+Enter')
 await p.keyboard.insertText(second.split('\n')[1])
 assert.equal(await edit.inputValue(),second)
 await wait(610)
 const sent=Date.now()
 await edit.press('Enter')
 await message(a,second).nth(replies).waitFor({timeout:15000})
 console.log('reply received ms (includes browser automation)',Date.now()-sent)
 assert.equal(await message(a,second).count(),replies+1)
 await wait(520);await shot(p,'dialogue')
 await close(p)
 await wait(1100)
 await send(a,'그럼 25분 뒤에 쉬자!')
 await wait(470)
 await walk(p,full?220:360)
 await wait(550)
 await shot(p,'moving')
 await p.waitForFunction(()=>!document.querySelector('.speech'),null,{timeout:9000})
 assert.equal(await p.locator('.speech').count(),0)
 await open(p)
 assert.equal(await message(p,first).count(),prior+1)
 await wait(660)
 await stop()
 console.log('both directions, composition events, line break, timeout and history OK')
 await fps(p,full?'two-3d':'two-people')
 const quiet=p.locator('.space-chat .quiet')
 await quiet.click()
 await send(a,'잠깐 집중할게 '+id)
 await message(p,'잠깐 집중할게 '+id).waitFor({timeout:4000})
 assert.equal(await p.locator('.speech').count(),0)
 await shot(p,'focus')
 await quiet.click()
 const pos=async page=>(await api(page,'/me/active-state')).membership.position
 const from=await pos(p)
 await edit.focus()
 await walk(p,370)
 assert.deepEqual(await pos(p),from)
 await edit.fill('')
 console.log('focus shield, movement guard OK')
 await close(a);await close(p)
 if(!full){
 const here=await pos(a)
 const seats=await (await a.request.get(base+'/models/hangang-sunset.json')).json()
 const dist=s=>Math.hypot(s.interact[0]-here[0],s.interact[2]-here[2])
 const seat=seats.seats.sort((x,y)=>dist(x)-dist(y))[0].seatId
 console.log('nearest',seat,here)
 await button(a,'좌석 목록').click()
 await button(a,seat+' 좌석').click()
 await button(a,'일어나기').waitFor({timeout:18000})
 await wait(750)
 }
 await send(a,'자리에 앉았어 '+id)
 await remote(p).filter({hasText:'자리에 앉았어'}).waitFor({timeout:6300})
 await wait(350);assert.equal(await remote(p).count(),1)
 await shot(p,'seated')
 console.log('seated tag',await remote(p).count())
 await close(a)
 await checkState(a,p)
 await p.reload()
 await button(p,'채팅').waitFor()
 await open(p)
 await message(p,first).last().waitFor({timeout:8000})
 assert.equal(await p.locator('.speech').count(),0)
 console.log('reload without replay OK')
 const other=await account(b,'snow','구름')
 await cafe(other,true,'gwangalli-ocean')
 await open(other)
 const isolated='여기까지만 '+id
 await send(a,isolated)
 await message(p,isolated).waitFor({timeout:4000})
 await wait(1000)
 assert.equal(await message(other,isolated).count(),0)
 console.log('other cafe isolated OK')
 await p.locator('.messages').evaluate(el=>el.scrollTop=0)
 await wait(850)
 const plain='<b>'+id+'</b> '+('메시지'.repeat(95))
 await send(a,plain)
 await p.locator('.space-chat .jump').waitFor({timeout:6400})
 assert.equal(await p.locator('.chat-line span b').count(),0)
 await p.locator('.space-chat .jump').click()
 assert(await message(p,plain).evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 console.log('read position, long text, plain markup OK')
}
async function flightTest(b){
 const p=await account(b,'hamster','포근',true)
 const a=await account(b,'giraffe','바람')
 const route=(await api(a,'/routes')).find(x=>x.arrivalAirport==='CJU')
 const create=page=>api(page,'/study-flights',{name:'한낮의 산책',zone:'UTC',
   local:new Date(Date.now()+900000).toISOString().slice(0,19),capacity:2,routeId:route.id,routeVersion:route.routeVersion})
 const flight=await create(a), room='/study-flights/'+flight.id
 const info=await api(a,room)
 await api(p,room+'/accept',{revision:1,invite:info.inviteToken})
 const endpoint=room+'/cabin'
 const req={motion:'seated',chatAfter:-1,activity:'CLEAR'}
 const third=await account(b,'snow','구름')
 await assert.rejects(api(third,endpoint,req),/ (403|404|409)$/)
 const other=await create(third)
 await api(third,'/study-flights/'+other.id+'/seat',{revision:1,seat:'08C',layoutVersion:'6.0.0'})
 for(const [page,seat] of [[a,'10D'],[p,'10C']]){
   await api(page,room+'/seat',{revision:1,seat,layoutVersion:'6.0.0'})
   const snap=await api(page,endpoint,req)
   assert(snap.speaker&&snap.messages.length===0)
 }
 const sample={...req,clientMessageId:randomUUID(),chatText:'제주행 맞지?'}
 const first=await api(a,endpoint,sample)
 const retry=await api(a,endpoint,sample)
 assert.equal(first.chatResult,'OK')
 assert.equal(retry.messages.length,1)
 assert.equal(retry.messages[0].userId,first.speaker)
 const peer=await api(p,endpoint,req)
 assert.equal(peer.messages[0].userId,first.speaker)
 const isolated=await api(third,'/study-flights/'+other.id+'/cabin',req)
 assert.equal(isolated.messages.length,0)
 console.log('flight membership, duplicate, isolated room OK')
 await third.close()
 for(const [page,seat] of [[p,'10C'],[a,'10D']]){
   if(page===a&&process.env.SINGLE_CABIN==='1')continue
   await page.goto(base+'/#/flight?party='+flight.id+'&view=seated&seat='+seat)
   await page.locator('.cabin-chat-toggle').waitFor({timeout:85000})
   await page.locator('.model-frame[data-companions="1"]').waitFor()
   await wait(1300)
 }
 await p.bringToFront()
 await wait(800)
 await shot(p,'across-start')
 await fps(p,'shared-cabin')
 await p.mouse.move(615,362)
 await p.mouse.down()
 await p.mouse.move(431,360,{steps:10})
 await p.mouse.up()
 await wait(900)
 await shot(p,'across')
 const single=process.env.SINGLE_CABIN==='1'
 if(single)await api(a,endpoint,{...req,activity:'TYPING'})
 else{await open(a);await editor(a).fill('비행기에서 만나니 반갑다!')}
 await wait(1000);await shot(p,'across-typing')
 const msg='비행기에서 만나니 반갑다!'
 if(single)await api(a,endpoint,{...req,chatText:msg,clientMessageId:randomUUID()})
 else await editor(a).press('Enter')
 await remote(p).filter({hasText:msg}).waitFor({timeout:6800})
 await wait(400)
 assert.equal(await remote(p).count(),1)
 const collision=await p.locator('.head-tag:not(.own):visible').evaluate(el=>{
   const r=el.getBoundingClientRect(),tools=document.querySelector('.seat-look-tools').getBoundingClientRect()
   return r.right>tools.left && r.left<tools.right && r.bottom>tools.top && r.top<tools.bottom
 })
 assert(!collision,'nickname intersects controls')
 console.log('cabin visible tags',await p.locator('.head-tag:visible').count(),'speech',await remote(p).count())
 await shot(p,'across-received')
 await open(p)
 await message(p,msg).waitFor({timeout:3900})
 await send(p,'같이 힘내자!')
 if(single)assert.equal((await api(a,endpoint,req)).messages.at(-1).text,'같이 힘내자!')
 else await message(a,'같이 힘내자!').waitFor({timeout:3900})
 await wait(540);await shot(p,'across-log')
 await close(p)
 console.log('cabin dialogue OK')
 if(!single){
   await close(a)
   await a.locator('.walk-start').click({timeout:6000})
   await wait(2800)
   await send(a,'잠깐 걸어야겠다.')
   await remote(p).filter({hasText:'잠깐 걸어야겠다.'}).waitFor({timeout:6800})
   await wait(340)
   assert.equal(await remote(p).count(),1)
   await shot(p,'across-aisle')
   console.log('aisle bubble OK')
 }
}
// Suppress exactly one outbound chat frame in a new test context. All
// subsequent frames use the real socket, server transaction and history.
async function retryTest(b){
 const p=await account(b,'snow','구름')
 await p.addInitScript(()=>{
   const Native=window.WebSocket
   window.sentChatKeys=[]
   window.WebSocket=class extends Native{
     send(frame){
       if(typeof frame==='string' && frame.includes('destination:/app/rooms/chat\n')){
         const {clientMessageId}=JSON.parse(frame.split('\n\n')[1].replaceAll('\0',''))
         window.sentChatKeys.push(clientMessageId)
         if(window.sentChatKeys.length===1)return
       }
       return super.send(frame)
     }
   }
 })
 await cafe(p,true,'gwangalli-ocean')
 await open(p)
 const note='다시 연결했어 '+randomUUID().slice(0,4)
 await editor(p).fill(note)
 await editor(p).press('Enter')
 await button(p,'재시도').waitFor({timeout:12000})
 assert.equal(await message(p,note).count(),0)
 await button(p,'재시도').click()
 await message(p,note).waitFor({timeout:7000})
 const keys=await p.evaluate(()=>window.sentChatKeys)
 assert.equal(keys.length,2)
 assert.equal(keys[0],keys[1])
 const member=(await api(p,'/me/active-state')).membership
 const list=await api(p,'/rooms/'+member.roomId+'/messages')
 assert.equal(list.filter(x=>x.clientMessageId===keys[0] && x.text===note).length,1)
 console.log('simulated lost first frame, retry with same ID persisted once OK')
}
async function run(){
 const b=await chromium.launch({channel:'chrome',timeout:90000,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 try{await (phase==='flight'?flightTest:phase==='retry'?retryTest:phase==='status'?statusTest:cafeTest)(b);assert.deepEqual(issues,[])}
 catch(e){for(const [i,c] of b.contexts().entries())if(c.pages()[0])await shot(c.pages()[0],phase+'-issue'+i).catch(()=>{});throw e}
 finally{await b.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,650));process.exitCode=1})
