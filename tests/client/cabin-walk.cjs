const {chromium}=require('playwright-core');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const out=path.resolve(__dirname,'../../../cabin-walk-review');
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:false,timeout:90000});
  const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('response',r=>{if(r.status()>=400&&r.status()!==401)console.log(r.status(),r.url())});
  page.setDefaultTimeout(90000);
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  try{
    const seat=process.argv[2]||'08C';
    await page.goto((process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18388')+'/#/flight?preview=1&view=seated&seat='+seat);
    const start=page.getByRole('button',{name:'기내 둘러보기',exact:true});
    await start.waitFor();await shot(seat+'-seat');
    await start.click();await page.locator('[data-walk=aisle]').waitFor();await page.waitForTimeout(600);
    await shot(seat+'-aisle');
    await page.keyboard.down('w');await page.waitForTimeout(1300);await page.keyboard.up('w');
    await shot(seat+'-walk');
    await page.mouse.move(800,430);await page.mouse.down();await page.mouse.move(550,500,{steps:9});
    await page.waitForTimeout(350);await shot(seat+'-look-right-up');await page.mouse.up();
    await page.waitForTimeout(800);await shot(seat+'-restore');
    await page.getByRole('button',{name:/내 좌석으로/}).click();
    await page.locator('[data-walk=seated]').waitFor();await shot(seat+'-return');
    assert.deepEqual(errors,[]);console.log('PASS',seat,browser.version());
  }catch(e){await shot('failure');throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
