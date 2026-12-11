// Local playback only. No journeys, accounts or external media requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',timeout:90000,args:['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']})
 try{
   const pages=await Promise.all([1,2].map(()=>browser.newPage({viewport:{width:1280,height:720}})))
   const url='http://127.0.0.1:18390/media/cruise-web.mp4'
   await Promise.all(pages.map(p=>p.goto(url,{waitUntil:'domcontentloaded',timeout:90000})))
   const results=await Promise.all(pages.map(p=>p.evaluate(async()=>{
     const v=document.querySelector('video')
     v.muted=true
     await v.play()
     const start=v.currentTime,a=v.getVideoPlaybackQuality()
     await new Promise(resolve=>setTimeout(resolve,20000))
     const b=v.getVideoPlaybackQuality()
     return {seconds:v.currentTime-start,width:v.videoWidth,height:v.videoHeight,frames:b.totalVideoFrames-a.totalVideoFrames,dropped:b.droppedVideoFrames-a.droppedVideoFrames}
   })))
   console.log(JSON.stringify({chrome:browser.version(),results},null,2))
   for(const r of results)assert(r.seconds>17&&r.frames>100)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
