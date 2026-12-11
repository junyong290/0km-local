const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const out=path.resolve(__dirname,'../../../cabin-walk-review');
fs.mkdirSync(out,{recursive:true});
const barrier=()=>{let release;const promise=new Promise(resolve=>{release=resolve});return {promise,release}};
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:false,timeout:90000});
  const p=await b.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1});
  const errors=[],plane=barrier(),ticket=barrier(),seen=barrier();
  let fail=true;
  p.setDefaultTimeout(120000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/models/aircraft-cabin-studio.glb',async r=>{await plane.promise;await r.continue()});
  await p.route('**/models/boarding-pass.glb',async r=>{
    seen.release();await ticket.promise;
    if(fail){fail=false;await r.fulfill({status:503,body:'offline'})}
    else await r.continue();
  });
  const take=name=>p.screenshot({path:path.join(out,'gate-'+name+'.png')});
  const tear=p.getByRole('button',{name:'한 번에 절취'});
  try{
    await p.goto((process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18388')+'/#/flight?preview=1&view=ticket&seat=08C',{waitUntil:'domcontentloaded'});
    await tear.waitFor();assert.ok(await tear.isDisabled());await take('loading');
    plane.release();
    await Promise.race([seen.promise,p.waitForTimeout(120000).then(()=>{throw Error('Ticket was never requested')})]);
    assert.ok(await tear.isDisabled());assert.equal(await p.locator('.tear-track').count(),0);
    ticket.release();
    await p.locator('[data-scene-status=failed]').waitFor();
    assert.ok(await tear.isEnabled());await p.getByText(/텍스트 탑승권 ·/).waitFor();
    await take('fallback');
    await p.getByRole('button',{name:'다시 시도',exact:true}).click();
    await p.locator('[data-ticket-ready=true] .tear-track').waitFor();
    assert.ok(await tear.isEnabled());await take('ready');
    await tear.click();await p.getByRole('button',{name:'절취 완료'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS',b.version(),'blocked during model and paper load, text fallback on 503, retry, rendered guest tear');
  }catch(e){await take('error');throw e}
  finally{plane.release();ticket.release();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
