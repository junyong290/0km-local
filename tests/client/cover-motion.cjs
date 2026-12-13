// Read-only Chrome check. No account, ticket, user data or microphone.
const {chromium}=require('playwright-core')
const fs=require('node:fs'),assert=require('node:assert/strict')
const phase=process.argv[2]||'after',root='work/airmail/'+phase
const origin='http://127.0.0.1:18388/#/'
fs.mkdirSync(root,{recursive:true})
function probe(){
 const rec=window.coverTrace={frames:[],shifts:[],tasks:[],nodes:0,animations:[]}
 const start=performance.now()
 for(const type of ['layout-shift','longtask']){
  new PerformanceObserver(list=>{
   for(const e of list.getEntries()){
    if(type==='layout-shift')rec.shifts.push([e.startTime,e.value,e.hadRecentInput,e.sources.map(s=>s.node?.className?.toString().slice(0,50))])
    else rec.tasks.push([e.startTime,e.duration])
   }
  }).observe({type})
 }
 let last
 function frame(){
   if(window.coverTrace!==rec)return
   const el=document.querySelector('.edition')
   if(el){
    const im=el.querySelector('.edition-photo'), r=el.getBoundingClientRect(), b=im.getBoundingClientRect()
    if(el!==last){rec.nodes++;last=el}
    const t=performance.now()
    rec.frames.push([t,r.left,r.top,r.width,r.height,b.left,b.top,b.width,b.height,im.naturalWidth,window.scrollY,document.documentElement.clientWidth,!!document.querySelector('.warming-aircraft'),el.getBoundingClientRect().width/el.offsetWidth,el.className])
    if(!rec.image && im.complete && im.naturalWidth)rec.image=t
    if(!rec.animations.length)rec.animations=document.getAnimations().filter(a=>a.effect?.target?.contains(el)||el.contains(a.effect?.target)).map(a=>a.animationName||a.transitionProperty)
   }
   if(performance.now()-start<45000)requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
async function run(){
 const b=await chromium.launch({channel:'chrome',timeout:90000})
 const data={chrome:b.version(),runs:{},errors:[]}
 try{
 const page=async (width,height)=>{
   const p=await b.newPage({viewport:{width,height},locale:'ko-KR',deviceScaleFactor:1,colorScheme:'dark',hasTouch:width<600,isMobile:width<600})
   await p.addInitScript(probe)
   p.on('pageerror',e=>data.errors.push(e.name))
   p.setDefaultTimeout(35000)
   return p
 }
 const save=()=>fs.writeFileSync(root+'/'+(process.argv[3] || 'report')+'.json',JSON.stringify(data,null,2))
 async function take(p,name,route,how){
    let at=0
    if(how==='reload')await p.reload({waitUntil:'domcontentloaded'})
    else if(how==='link'||how==='hash'){
      await p.evaluate(probe)
      at=await p.evaluate(()=>performance.now())
      if(how==='link')await p.locator('.mainnav a[href="#/'+route+'"]').click()
      else await p.evaluate(x=>location.hash='/'+x,route)
    }else await p.goto(origin+route,{waitUntil:'domcontentloaded'})
    const dest=route==='flight'?'.edition-flight':route==='mate'?'.edition-mate':'.edition-'+({community:'salon',journal:'journal','avatar-studio':'collection'})[route]
    await p.locator(dest+' img.edition-photo').evaluate(i=>i.decode())
    if(route==='flight')await p.locator('.destination-board button').first().waitFor()
    if(route==='mate')await p.frameLocator('iframe').locator('.hf-original').evaluate(im=>im.decode())
    await p.waitForTimeout(route==='flight'?2600:1250)
    const sample=await p.evaluate(({dest,at})=>{
      const {frames,shifts,tasks,nodes,animations}=window.coverTrace
      const rows=frames.filter(r=>r[0]>=at&&r[14].includes(dest.slice(1)))
      const span=i=>Math.max(...rows.map(r=>r[i]))-Math.min(...rows.map(r=>r[i]))
      const first=rows[0],last=rows.at(-1)
      const ms=rows.map((r,i)=>i?r[0]-rows[i-1][0]:0).slice(1).sort((a,b)=>a-b)
      return {first:first.slice(1,9),last:last.slice(1,9),widthChange:span(3),heightChange:span(4),vertical:span(2),imageWidth:span(7),
      visible:Math.round(first[0]-at),imageMs:Math.round(rows.find(r=>r[9])[0]-at),
      warmingMs:rows.some(r=>r[12])?Math.round(rows.find(r=>r[12])[0]-at):null,
      frames:rows.length,worst:Math.round(ms.at(-1)),p95:Math.round(ms[Math.floor(ms.length*.95)]),over50:ms.filter(x=>x>50).length,
      cls:shifts.filter(s=>s[0]>=first[0]&&!s[2]).reduce((n,s)=>n+s[1],0),shifts:shifts.filter(s=>s[0]>=first[0]).slice(0,8),
      longTasks:tasks.filter(s=>s[0]>=first[0]).slice(0,15),nodes,animations,
      overflow:document.documentElement.scrollWidth-innerWidth,
      images:performance.getEntriesByType('resource').filter(r=>r.startTime>=at && /mail-\d+\.webp|departure\.jpg/.test(r.name)).map(r=>[r.name.split('/').pop(),r.transferSize]),
      samples:rows.filter((r,i)=>!i||r.slice(1,13).join()!==rows[i-1].slice(1,13).join()).slice(0,18)}
    },{dest,at})
    data.runs[name]=sample;save()
    console.log(name,sample.first.slice(0,4),sample.last.slice(0,4),'delta',sample.widthChange,sample.vertical,'image',sample.imageMs,'p95',sample.p95,'worst',sample.worst)
    await p.screenshot({path:root+'/'+name+'.jpg',quality:92})
 }
 const group = process.argv[3]
 if(!group || group==='flight'){
 const p=await page(1784,860)
 await take(p,'cold','flight')
 await take(p,'reload','flight','reload')
 await p.goto(origin+'explore');await p.locator('.hero-img').waitFor()
 await take(p,'navigation','flight','link')
 await p.goto(origin+'community');await p.locator('.edition-salon').waitFor()
 await take(p,'back','flight','link')
 await p.close()
 }
 if(!group || group==='mate'){
 const m=await page(1400,884)
 await take(m,'mate','mate')
 await m.locator('.topbar .theme-switch').click();await m.waitForTimeout(1050)
 await m.screenshot({path:root+'/light.jpg',quality:92})
 await m.close()
 const mobile=await page(390,844)
 await take(mobile,'phone','flight')
 await take(mobile,'phone-mate','mate','hash')
 await mobile.close()
 }
 if(phase!=='before'){
    if(!group || group==='other') for(const route of ['community','journal','avatar-studio']){
      const other=await page(1440,860);await take(other,route,route);await other.close()
    }
    for(const [id,r] of Object.entries(data.runs)){
      assert(r.widthChange<1 && r.imageWidth<1 && r.heightChange<1 && r.vertical<1,id+' unstable')
      assert(r.overflow<=1,id+' overflow')
      if(r.last[2]===1600 || id==='phone') assert.equal(r.warmingMs,null,'unrequested scene')
    }
    assert.deepEqual(data.errors,[])
 }
 }finally{await b.close()}
}
run().catch(e=>{console.error(e.message.slice(0,340));process.exitCode=1})
