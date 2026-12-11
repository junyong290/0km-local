// Run on an idle desktop without recording. Use the same Chrome profile defaults in both runs.
const {chromium}=require('playwright-core'),fs=require('fs')
async function run(){
 const [origin,file]=process.argv.slice(2),b=await chromium.launch({channel:'chrome',headless:false})
 try{
 const p=await b.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1})
 p.setDefaultTimeout(100000)
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 const r={chrome:b.version(),viewport:'1360x850',dpr:1}
 await p.goto(origin+'/#/flight')
 await click('항공기 미리보기');await click('창문 배열 보기');await click('객실 단면 보기');await click('좌석표')
 await p.getByRole('button',{name:'08A',exact:true}).waitFor()
 const start=()=>p.evaluate(()=>{window.framesSample=[];let last=performance.now();function tick(t){if(t>last)framesSample.push(t-last);last=t;window.sampleId=requestAnimationFrame(tick)}tick(last)})
 const end=()=>p.evaluate(()=>{cancelAnimationFrame(sampleId);const a=framesSample.sort((x,y)=>x-y);return {n:a.length,fps:1000*a.length/a.reduce((s,x)=>s+x,0),p95ms:a[Math.floor(.95*a.length)],maxMs:a.at(-1),heapMiB:performance.memory.usedJSHeapSize/1048576,canvases:[...document.querySelectorAll('canvas')].filter(n=>n.clientWidth).map(n=>[n.width,n.height])}})
 await start();await click('08A');await p.locator('[data-camera="seated"] canvas').first().waitFor();r.entry=await end()
 await p.waitForTimeout(900);await p.mouse.move(700,430);await p.mouse.down();await start()
 for(let i=0;i<80;i++){await p.mouse.move(700+230*Math.sin(i/20),430+40*Math.sin(i/25));await p.waitForTimeout(18)}
 r.look=await end();await p.mouse.up();fs.writeFileSync(file,JSON.stringify(r,null,2));console.log(r)
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
