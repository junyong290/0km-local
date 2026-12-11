// Only the isolated review service may receive this temporary account and trip.
const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomUUID,createHash}=require('node:crypto')
const web='http://127.0.0.1:18390', backend='http://127.0.0.1:18389'
const dir=path.resolve(__dirname,'../../../cabin-review/journey')
const out=fs.existsSync(dir)&&fs.readdirSync(dir).length ? dir+'-'+Date.now() : dir
fs.mkdirSync(out,{recursive:true})
const file=name=>path.join(out,name)
const report={web,backend,actions:[],errors:[],pass:false}
const save=()=>fs.writeFileSync(file('journey.json'),JSON.stringify(report,null,2))
async function record(page){
  const c=await page.context().newCDPSession(page), frames=[],pending=new Set()
  c.on('Page.screencastFrame',e=>{
    c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
    const name='f'+frames.length+'.jpg'
    frames.push([name,e.metadata.timestamp])
    const task=fs.promises.writeFile(file(name),Buffer.from(e.data,'base64'))
      .catch(e=>report.errors.push(e.message)).finally(()=>pending.delete(task))
    pending.add(task)
  })
  // Reduce the number of CDP image buffers on shared-memory GPUs. Capture
  // at the original viewport size and keep real frame timestamps for playback.
  await c.send('Page.startScreencast',{format:'jpeg',quality:88,maxWidth:1280,maxHeight:800,everyNthFrame:Math.max(1,Number(process.env.ZERO_CAPTURE_STRIDE)||1)})
  return async()=>{
    await c.send('Page.stopScreencast').catch(()=>{})
    await Promise.all(pending)
    fs.writeFileSync(file('frames.json'),JSON.stringify(frames))
    report.frames=frames.length
    report.recordedSeconds=frames.length>1 ? frames.at(-1)[1]-frames[0][1] : 0
  }
}
async function main(){
  console.log('Evidence',out)
  const browser=await chromium.launch({channel:'chrome',timeout:120000})
  report.chrome=browser.version()
  const ctx=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1,timezoneId:'Asia/Seoul'})
  const p=await ctx.newPage()
  p.setDefaultTimeout(150000)
  p.on('pageerror',e=>report.errors.push(e.message))
  const btn=name=>p.getByRole('button',{name,exact:true}),wait=t=>p.waitForTimeout(t)
  const mode=m=>p.locator('[data-camera="'+m+'"] canvas').first().waitFor()
  const shot=async name=>{
    report.actions.push([name,Date.now()]);save();console.log(name)
    return p.screenshot({path:file(name+'.png'),timeout:120000})
  }
  async function api(endpoint,data,base=web){
    let headers={}
    if(data) headers={'X-CSRF-TOKEN':(await api('/auth/csrf')).token,'Idempotency-Key':randomUUID()}
    const r=await ctx.request.fetch(base+'/api/v1'+endpoint,{method:data?'POST':'GET',headers,data,timeout:60000})
    assert.ok(r.ok(),endpoint+' '+r.status())
    return r.json()
  }
  const marker=p.locator('.route-chart:visible g[data-progress]').first()
  async function measure(){
    await marker.waitFor()
    return marker.evaluate(el=>({progress:+el.dataset.progress,x:+el.dataset.x,y:+el.dataset.y,transform:el.getAttribute('transform')}))
  }
  let stop
  try{
    const route=(await api('/routes')).find(r=>r.arrivalAirport==='CJU')
    assert.equal(route.origin,'GMP');assert.equal(route.routeDurationMs,4500000)
    const direct=(await api('/routes?origin=GMP',undefined,backend)).find(r=>r.id===route.id)
    assert.equal(route.routeVersion,direct.routeVersion)
    const seed=Date.now().toString(36)
    await api('/auth/signup',{email:'journey-'+seed+'@example.invalid',nickname:'여행'+seed,password:randomUUID()})
    await p.goto(web+'/#/flight')
    await p.getByRole('button',{name:/GMP → CJU 제주 선택/}).waitFor()
    await shot('destination')
    stop=await record(p)
    await p.getByLabel('구간',{exact:true}).selectOption('domestic')
    await p.getByLabel('공부 시간 (분)').fill('75')
    await wait(650);await shot('domestic')
    await p.getByRole('button',{name:/GMP → CJU 제주 선택/}).click()
    await mode('exterior');await p.locator('.boarding-status').waitFor({state:'hidden',timeout:180000});await wait(600);await shot('exterior')
    await btn('객실 단면 보기').click()
    await mode('cutaway');await wait(900);await shot('cutaway')
    await btn('좌석표').click();await wait(400);await btn('08A').click()
    await mode('seated');await wait(650);await shot('seated')
    const box=await p.locator('.boarding-canvas canvas').first().boundingBox()
    const x=box.x+box.width*.46,y=box.y+box.height*.49
    await p.mouse.move(x,y);await p.mouse.down()
    await p.mouse.move(x+box.width*.17,y+22,{steps:36});await p.mouse.up()
    await wait(450);await shot('look')
    await p.getByRole('button',{name:/08A 좌석 확정/}).click()
    const line=p.locator('.tear-track')
    await line.waitFor();await wait(850)
    assert.match(await p.locator('.boarding-route').innerText(),/GMP → CJU/)
    await shot('ticket')
    const t=await line.boundingBox(),cx=t.x+t.width/2
    await p.mouse.move(cx,t.y+13);await p.mouse.down()
    await p.mouse.move(cx,t.y+t.height*.48,{steps:20});await shot('half-torn')
    await p.mouse.move(cx,t.y+t.height-8,{steps:26});await p.mouse.up()
    const video=p.locator('.air-player video').first()
    await video.waitFor({state:'attached'})
    for(let i=0;i<30;i++){
      report.video=await video.evaluate(v=>({src:new URL(v.currentSrc,location.href).pathname,
        t:v.currentTime,width:v.videoWidth,height:v.videoHeight,playing:!v.paused&&v.readyState>=2}))
      if(report.video.playing&&report.video.t>.2)break
      if(await btn('영상 재생').isVisible())await btn('영상 재생').click()
      await wait(550)
    }
    assert.ok(report.video.playing&&report.video.t>.2,'Departure playback')
    const journey=async()=>{const s=await api('/me/active-state');return api('/journeys/'+s.journey.id)}
    const trip=await journey(),snap=trip.routeSnapshot
    assert.equal(trip.seatId,'08A');assert.equal(trip.endsMs-trip.startedMs,4500000)
    assert.equal(snap.origin,'GMP');assert.equal(snap.arrivalAirport,'CJU')
    assert.equal(snap.routePath.kind,'PUBLISHED')
    report.route={origin:snap.origin,destination:snap.arrivalAirport,flight:snap.flightNumber,
      sampleCount:snap.sampleCount,minutes:snap.durationMinutes,seat:trip.seatId,source:snap.sourceUrl,path:snap.routePath.name}
    report.departure=await measure();await shot('flight-hud')
    await btn('지도 확대').click();await wait(500)
    report.expanded=await measure();await shot('map')
    await p.locator('.route-chart').getByRole('button',{name:'축소',exact:true}).click()
    await btn('영상 설정').click()
    await p.getByLabel('시점',{exact:true}).selectOption('cabin')
    if(await p.getByLabel('시점',{exact:true}).isVisible()) await btn('영상 설정').click()
    const menu=p.locator('details.personal:visible summary').first()
    await menu.waitFor()
    if(!await btn('창밖 보기').isVisible())await menu.click()
    await btn('창밖 보기').click()
    if(await btn('창밖 보기').isVisible())await menu.click()
    await wait(1200);await shot('cabin-hud')
    const windowHash=async()=>createHash('sha256').update(await p.screenshot({clip:{x:458,y:236,width:168,height:88}})).digest('hex')
    report.centerBefore=await windowHash();await wait(3600);await shot('window-later');report.centerAfter=await windowHash()
    assert.notEqual(report.centerBefore,report.centerAfter,'The visible sky above the wing must advance')
    await btn('개인 환경음').click()
    const mix=p.locator('.sound-mix:visible')
    if(await mix.getByText('소리 켜기',{exact:true}).isVisible())await mix.getByText('소리 켜기',{exact:true}).click()
    const slider=mix.getByLabel('전체 음량',{exact:true})
    report.volumeBefore=await slider.inputValue()
    const b=await slider.boundingBox()
    await p.mouse.click(b.x+b.width*(Number(report.volumeBefore)>.4?.28:.67),b.y+b.height/2)
    report.volumeAfter=await slider.inputValue()
    assert.notEqual(report.volumeBefore,report.volumeAfter)
    await wait(800);report.mixer=await mix.innerText();await shot('mixer')
    await btn('개인 환경음').click()
    await wait(Math.max(0,trip.startedMs+22000-Date.now()))
    await shot('cruise-hud')
    report.cabin=await measure()
    assert.ok(report.cabin.progress>report.departure.progress)
    await stop();stop=null
    await require('./flight-layers.cjs')(p,out,'비행 중 객실과 항로 HUD','.air-player','.air-player .boarding-canvas','hud')
    await btn('영상 설정').click()
    const exterior=p.locator('.air-settings select[aria-label="시점"]')
    await exterior.selectOption({index:0},{timeout:150000})
    if(await exterior.isVisible())await btn('영상 설정').click()
    await wait(2000)
    await p.reload();report.reloaded=await measure()
    const resumed=await journey()
    assert.equal(resumed.id,trip.id);assert.equal(resumed.focusId,trip.focusId)
    assert.ok(report.reloaded.progress>=report.cabin.progress-.0005)
    report.serverProgress=(Date.parse(resumed.serverNow)-resumed.startedMs)/(resumed.endsMs-resumed.startedMs)
    assert.ok(Math.abs(report.reloaded.progress-report.serverProgress)<.005)
    await shot('reloaded')
    // The cabin uses a shared moving sky. Verify the separate exterior film
    // at normal speed, including one complete pass between two natural wraps.
    if(!process.env.ZERO_SKIP_FILM_CHECK){
      if(!await video.isVisible()){
        await btn('영상 설정').click()
        await p.locator('.air-settings select[aria-label="시점"]').selectOption({index:0},{timeout:150000})
      }
      if(await btn('영상 재생').isVisible())await btn('영상 재생').click()
      await p.waitForFunction(()=>{const v=document.querySelector('.air-player video');return v?.duration>60&&!v.paused},null,{timeout:150000})
      const start=await measure()
      report.loop=await video.evaluate(v=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('No two natural cruise wraps')),185000)
        let last=-1,wraps=0,max=0,min=Infinity,frames=0
        const edges=[]
        function tick(_,meta){
          const t=meta.mediaTime
          if(t+1<last){wraps++;edges.push([last,t])}
          if(wraps===2){clearTimeout(timer);resolve({duration:v.duration,rate:v.playbackRate,width:v.videoWidth,height:v.videoHeight,min,max,frames,edges,quality:v.getVideoPlaybackQuality().droppedVideoFrames});return}
          if(wraps===1){min=Math.min(t,min);max=Math.max(t,max);frames++}
          last=t;v.requestVideoFrameCallback(tick)
        }
        v.requestVideoFrameCallback(tick)
      }))
      report.loop.progress=[start.progress,(await measure()).progress]
      const later=await journey()
      assert.equal(later.id,trip.id);assert.equal(later.focusId,trip.focusId)
      assert.ok(report.loop.progress[1]>start.progress && report.loop.rate===1 && report.loop.min<.6 && report.loop.max>report.loop.duration-.6)
      await shot('loop')
    }
    assert.ok(report.frames>5)
    assert.deepEqual(report.errors,[])
    report.pass=true
  }catch(e){
    report.failure=e.message
    await shot('error').catch(()=>{})
    console.error((await p.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-650))
    throw e
  }finally{
    if(stop)await stop()
    save();await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
