// Guest profiles exercise real media, blocked play, failed requests and OS motion.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const out=path.resolve(process.env.ZERO_REVIEW||'../apricot-review','home')
const url=process.env.ZERO_TEST_ORIGIN||'http://127.0.0.1:18390'
fs.mkdirSync(out,{recursive:true})
async function run(){
 const browser=await chromium.launch({channel:'chrome',timeout:120000})
 const results=[],errors=[]
 try{
 for(const mode of ['normal','reduced','blocked','failed']){
  const mobile=mode!=='normal'
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:768},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,reducedMotion:mode==='reduced'?'reduce':'no-preference'})
  const p=await ctx.newPage()
  p.on('pageerror',e=>errors.push(e.message))
  const shot=n=>p.screenshot({path:out+'/'+n+'.png'}),v=p.locator('.landing-film')
  if(mode==='blocked')await p.addInitScript(()=>HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException('blocked','NotAllowedError')))
  if(mode==='failed')await p.route('**/media/intro-flight.mp4*',r=>r.abort())
  await p.addInitScript(()=>{
   window.clips=[]
   function trace(t){
    const hero=document.querySelector('.landing-hero'),art=document.querySelector('.landing-visual')
    if(art)clips.push([Math.round(t),hero.className,getComputedStyle(art).clipPath])
    if(t<30000)requestAnimationFrame(trace)
   }
   requestAnimationFrame(trace)
  })
  await p.goto(url+'/#/',{waitUntil:'domcontentloaded'})
  await p.locator('.landing-hero.ready').waitFor()
  if(!mobile)await shot('opening')
  await p.waitForTimeout(1550)
  const state=await v.evaluate(v=>({muted:v.muted,paused:v.paused,controls:v.controls,poster:document.querySelector('.landing-poster').naturalWidth,playing:v.currentTime,overflow:document.documentElement.scrollWidth>innerWidth,mask:clips.some(x=>x[2].startsWith('inset(')),videoOpacity:getComputedStyle(v).opacity}))
  assert(state.poster&&state.muted&&!state.controls&&!state.overflow)
  assert.equal(await p.locator('.landing-film-controls,video[controls]').count(),0)
  assert.equal(state.paused,mobile)
  assert.equal(state.mask,mode!=='reduced')
  if(mobile)assert.equal(state.videoOpacity,'0')
  await shot(mode)
  if(!mobile){
    fs.writeFileSync(out+'/mask.json',JSON.stringify(await p.evaluate(()=>clips)))
    await p.getByLabel('동작 줄이기').check()
    assert(await v.evaluate(v=>v.paused))
    await p.reload();await p.locator('.landing-hero.ready').waitFor()
    assert(await p.getByLabel('동작 줄이기').isChecked())
    await p.getByLabel('동작 줄이기').uncheck()
    await p.evaluate(()=>scrollTo(0,0))
    await p.waitForFunction(()=>!document.querySelector('.landing-film').paused)
    await p.locator('.flight-frame').scrollIntoViewIfNeeded()
    await p.waitForFunction(()=>document.querySelector('.landing-film').paused)
    await p.evaluate(()=>scrollTo(0,0))
    assert.equal(await p.locator('.landing-hero.reveal').count(),0)
  }
  await p.getByRole('link',{name:'여행 시작하기',exact:true}).first().click()
  await p.locator('.destination-sample').waitFor()
  assert.equal(await p.locator('.landing-film').count(),0)
  results.push({mode,...state})
  console.log(mode,state)
  if(mode==='reduced'){
    for(const name of ['flight','community','journal','auth']){
      await p.goto(url+'/#/'+name);await p.waitForTimeout(850)
      await shot('mobile-'+name)
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name)
    }
  }
  await ctx.close()
 }
 assert.deepEqual(errors,[])
 }finally{fs.writeFileSync(out+'/checks.json',JSON.stringify({results,errors},null,2));await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
