// Run only with Start-Studio.ps1 -Check -ServeOnly. No messages leave this PC.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const path=require('node:path'),fs=require('node:fs')
const origin='http://127.0.0.1:18390',api=origin+'/api/v1'
const out=path.resolve(process.env.ZERO_STUDY_EVIDENCE||'../shared-flight-review/booking')
fs.mkdirSync(out,{recursive:true})
const report={scope:'Separate local Chrome invitation test. Mobile viewport emulation. No Kakao delivery.',checks:[]}
function ok(label){report.checks.push(label);console.log(label)}
async function request(ctx,url,data,status=200){
  const headers={'Idempotency-Key':crypto.randomUUID()}
  if(data)headers['X-CSRF-TOKEN']=(await (await ctx.request.get(api+'/auth/csrf')).json()).token
  const r=await ctx.request.fetch(api+url,{method:data?'POST':'GET',headers,data})
  assert.equal(r.status(),status,url.split('?')[0]);return r.json()
}
async function shot(page,name){
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.waitForTimeout(400)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+name)
  await page.screenshot({path:path.join(out,name+'.png'),fullPage:true})
  fs.writeFileSync(path.join(out,name+'.html'),await require('./study-layers.cjs')(page))
}
async function main(){
  const browser=await chromium.launch({channel:'chrome',timeout:120000})
  const a=await browser.newContext({viewport:{width:1366,height:850},timezoneId:'Asia/Seoul'})
  const b=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul'})
  const account=label=>({email:crypto.randomUUID()+'@test.invalid',password:crypto.randomUUID(),nickname:label+crypto.randomBytes(2).toString('hex')})
  const A=account('하늘'),B=account('나래')
  let room
  try{
    await request(a,'/auth/signup',A)
    await request(b,'/auth/signup',B)
    await request(b,'/auth/logout',{})
    const host=await a.newPage(),guest=await b.newPage()
    host.setDefaultTimeout(90000);guest.setDefaultTimeout(90000)
    const errors=[]
    for(const p of [host,guest])p.on('pageerror',e=>errors.push(e.message))
    await host.goto(origin+'/#/study-flights')
    await host.locator('input[maxlength="60"]').fill('제주로 가는 집중 시간')
    const jeju=(await request(a,'/routes')).find(x=>x.arrivalAirport==='CJU')
    await host.locator('.sf-sheet form select').first().selectOption(jeju.id)
    let dropped=false
    await host.route(api+'/study-flights',async route=>{
      if(dropped||route.request().method()!=='POST')return route.continue()
      const response=await route.fetch()
      assert.equal(response.status(),200)
      room='/study-flights/'+(await response.json()).id
      dropped=true
      await route.abort('failed')
    })
    await host.locator('.dt-fast button').nth(2).click()
    const create=host.getByRole('button',{name:'비행방 만들기'})
    await create.click()
    await host.locator('.sf-error').waitFor()
    await host.reload()
    await create.click()
    await host.getByRole('heading',{name:'탑승 대기실'}).waitFor()
    assert.equal(host.url(),origin+'/#'+room)
    assert.equal((await request(a,'/study-flights')).length,1)
    ok('One saved room after lost create response, reload and retry')
    await shot(host,'lobby-clean')
    const old=(await request(a,room)).inviteToken
    await host.getByRole('button',{name:'초대 링크 재발급'}).click()
    await host.getByRole('button',{name:'새 링크 발급 확정'}).click()
    await host.getByRole('status').filter({hasText:'이전 초대'}).waitFor()
    assert.equal((await b.request.get(api+'/study-invites/'+old)).status(),410)
    ok('Host rotation invalidated previous card')
    const fresh=await request(a,room)
    await host.getByText('초대 탑승권 미리보기').click()
    await host.locator('.sf-tools img').evaluate(img=>img.decode())
    await shot(host,'card-preview')
    await host.getByText('초대 탑승권 미리보기').click()
    await guest.goto(api+'/study-invites/'+fresh.inviteToken)
    await guest.getByRole('heading',{name:'스터디 비행 초대장'}).waitFor()
    await shot(guest,'invite-mobile')
    assert.equal((await request(a,room)).count,1)
    await guest.getByRole('link',{name:'로그인하고 초대 확인하기'}).click()
    await guest.locator('input[type=email]').fill(B.email)
    await guest.locator('input[type=password]').fill(B.password)
    await guest.locator('form').filter({has:guest.locator('input[type=email]')}).locator('button.btn.dark').click()
    await shot(guest,'accept-mobile')
    await guest.getByRole('button',{name:'함께 비행하기'}).click()
    await guest.locator('[data-stage="cutaway"], [data-camera="cutaway"]').first().waitFor({timeout:60000})
    await guest.goto(origin+'/#'+room)
    await guest.locator('.sf-people li').nth(1).waitFor()
    await host.locator('.sf-people li').nth(1).waitFor()
    assert.equal((await request(b,room)).id,fresh.id)
    await shot(guest,'accepted-mobile')
    await shot(host,'accepted-clean')
    ok('Mobile emulation retained invitation through login. No page overflow. Both users see the same lobby')
    for(const [ctx,seat] of [[a,'04A'],[b,'04F']]){
      const r=await request(ctx,room+'/seat',{seat,layoutVersion:'6.0.0',revision:1})
      await request(ctx,room+'/ready',{ticket:r.mine.ticket,revision:1})
    }
    await host.waitForFunction(()=>[...document.querySelectorAll('.sf-people b')].every(x=>x.textContent.includes('준비 완료')))
    await shot(host,'ready-clean')
    assert.equal((await request(a,'/me/active-state')).journey,null)
    ok('Additional readiness screenshot uses authenticated API seat selection. The separate full booking test exercises both ticket buttons')
    assert.deepEqual(errors,[])
    report.pass=true
  }finally{
    try{if(room)await request(a,room+'/cancel',{revision:1})}
    finally{
      fs.writeFileSync(path.join(out,'invitation.json'),JSON.stringify(report,null,2))
      await browser.close()
    }
  }
}
main().catch(e=>{console.error(String(e).replace(/[a-f0-9]{64}/g,'[token]'));process.exitCode=1})
