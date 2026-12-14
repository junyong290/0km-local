// Real Chrome, isolated MySQL only. Every delivered screencast frame retains its timestamp.
const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path'),{randomUUID}=require('crypto'),assert=require('assert/strict')
const base='http://127.0.0.1:18390',api=base+'/api/v1/auth/',out=path.resolve((process.env.ZERO_REVIEW||'../glass-boarding-review')+'/recording')
async function main(){
 const dir=out+'/take-'+Date.now();fs.mkdirSync(dir,{recursive:true})
 const b=await chromium.launch({channel:'chrome',timeout:120000})
 const ctx=await b.newContext({viewport:{width:1366,height:768},deviceScaleFactor:1})
 const p=await ctx.newPage(),wait=t=>p.waitForTimeout(t),frames=[]
 p.setDefaultTimeout(100000)
 try{
   const csrf=await (await ctx.request.get(api+'csrf')).json()
   const r=await ctx.request.post(api+'signup',{headers:{Origin:base,'X-CSRF-TOKEN':csrf.token,'Idempotency-Key':randomUUID()},data:{email:randomUUID()+'@test.invalid',password:randomUUID(),nickname:'여행자'+randomUUID().slice(0,4)}})
   assert.equal(r.status(),200)
   const pages=[]
   for(const name of ['','explore','community','journal','study-flights','mypage','avatar-studio']){
     await p.goto(base+'/#/'+name)
     const heading=({'':'몸은 여기','community':'커뮤니티','journal':'내 기록','study-flights':'함께 떠나는 공부','mypage':'마이페이지','avatar-studio':'아바타 스튜디오'})[name]
     if(heading)await p.locator(name==='study-flights'?'h2:visible':'h1:visible').filter({hasText:heading}).first().waitFor()
     else await p.getByRole('heading',{name:'공간 아틀라스'}).waitFor()
     await p.waitForTimeout(name==='avatar-studio'?2800:name?1050:2100)
     const state=await p.evaluate(()=>({
       title:document.querySelector('h1')?.textContent?.trim(),
       old:!!document.querySelector('[data-hud],.glass-settings') ||
         [...document.querySelectorAll('option')].some(o=>o.textContent?.trim()==='글래스'),
       glass:getComputedStyle(document.documentElement).getPropertyValue('--hud-filter').trim()
     }))
     assert(!state.old && state.glass)
     pages.push({name,...state})
     await p.screenshot({path:out+'/'+(name||'home')+'.png'})
   }
   fs.writeFileSync(out+'/pages.json',JSON.stringify(pages,null,2))
   await p.evaluate(()=>sessionStorage.removeItem('atlas.intro'))
   const c=await ctx.newCDPSession(p)
   c.on('Page.screencastFrame',e=>{
     c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
     const name=frames.length+'.jpg'
     fs.writeFileSync(dir+'/'+name,Buffer.from(e.data,'base64'))
     frames.push({name,time:e.metadata.timestamp})
   })
   await c.send('Page.startScreencast',{format:'jpeg',quality:93,everyNthFrame:1})
   await p.goto(base+'/#/')
   await p.locator('.landing-hero.ready').waitFor();await wait(2250)
   await p.getByRole('link',{name:'여행 시작하기',exact:true}).first().click()
   const route=p.locator('.destination-board button').first()
   await route.waitFor();await wait(1500)
   await route.evaluate(el=>el.scrollIntoView({block:'center',behavior:'smooth'}))
   await wait(1100);await route.click()
   await p.locator('[data-camera=cutaway]').waitFor()
   await wait(850);await p.locator('[data-class=First]').click()
   await p.locator('[data-zone=First][data-arrived=true]').waitFor();await wait(710)
   await p.mouse.move(769,364);await wait(520)
   const hit=await p.locator('.seat-pin b').allTextContents()
   console.log('3D hover',hit)
   if(hit.some(t=>t.includes('01A')))await p.mouse.click(769,364)
   else{
     await p.getByRole('button',{name:'좌석표',exact:true}).click();await wait(630)
     await p.getByRole('button',{name:'01A',exact:true}).click()
   }
   await p.locator('[data-camera=seated]').waitFor();await wait(920)
   await p.mouse.move(590,408);await p.mouse.down();await p.mouse.move(688,401,{steps:42});await p.mouse.up();await wait(900)
   await p.getByRole('button',{name:'01A 좌석 확정'}).click()
   await p.locator('[data-ticket-ready=true]').waitFor();await wait(1100)
   await p.screenshot({path:out+'/ticket.png'});await wait(1150)
   const end=Date.now()/1000
   await c.send('Page.stopScreencast')
   assert(frames.length>10)
   fs.writeFileSync(dir+'/frames.txt',frames.map(({name,time},i)=>"file '"+name+"'\nduration "+Math.max(.001,(frames[i+1]?.time??end)-time)).join('\n')+"\nfile '"+frames.at(-1).name+"'\n")
   fs.writeFileSync(out+'/take.txt',dir)
   console.log('continuous frames',frames.length,'seconds',end-frames[0].time)
   await p.getByRole('button',{name:'탑승권 절취 · 출발'}).click()
   await p.locator('video:visible').first().waitFor()
   await wait(3300);await p.screenshot({path:out+'/departure.png'})
   console.log('departure',await p.locator('video:visible').first().evaluate(v=>[v.currentTime,v.videoWidth]))
 }catch(e){await p.screenshot({path:out+'/failure.png'});throw e}finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
