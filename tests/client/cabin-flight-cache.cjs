// From the Studio root, run node tests/client/cabin-flight-cache.cjs against Vite.
// Only the blank harness HTML is local to the test. All modules, shaders, models,
// media and textures load from Studio. No login, trip, API writes or clock overrides.
const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const base='http://127.0.0.1:18388'
const root=path.resolve(__dirname,'../../../cabin-v8-review/flight')
const out=fs.existsSync(path.join(root,'results.json'))?path.join(root,'run-'+Date.now()):root
fs.mkdirSync(out,{recursive:true})
const report={base,out,errors:[],blocked:[],pairs:{},pass:false}
const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2))

async function main(){
  const browser=await chromium.launch({channel:'chrome',timeout:150000})
  report.chrome=browser.version()
  const p=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1,reducedMotion:'no-preference',serviceWorkers:'block'})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>report.errors.push(e.message))
  p.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID|WebGL: INVALID|CONTEXT_LOST|Shader Error/i.test(m.text()))
      report.errors.push(m.text().slice(0,1600))
  })
  const blank=base+'/__cabin_cache_check__.html'
  await p.route('**/*',route=>{
    const r=route.request(),u=new URL(r.url())
    if(r.url()===blank)return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><link rel="icon" href="data:,"><style>html,body,#host{width:100%;height:100%;margin:0;overflow:hidden}canvas{display:block;width:100%;height:100%}</style><div id=host></div>'})
    if(r.method()!=='GET'||u.origin!==base||u.pathname.startsWith('/api/')){
      report.blocked.push(r.method()+' '+u.pathname)
      return route.abort()
    }
    return route.continue()
  })
  const wait=ms=>p.waitForTimeout(ms)
  async function exportFrame(name){
    const png=await p.evaluate(n=>window.probe.images[n].toDataURL(),name)
    fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png.split(',')[1],'base64'))
  }
  async function compare(a,b){
    return p.evaluate(([a,b])=>probe.compare(a,b),[a,b])
  }
  async function remove(...names){
    await p.evaluate(names=>names.forEach(n=>delete probe.images[n]),names)
  }
  async function take(name){
    const result=await p.evaluate(n=>probe.draw(n),name)
    await exportFrame(name)
    return result
  }
  async function cue(phase,sky,shade,speed){
    await p.evaluate(args=>probe.configure(...args),[phase,sky,shade,speed])
  }
  async function pair(name){
    // Exercise the real resize invalidation. Capture the first full render in
    // the resize notification, before the native stationary dwell can expire.
    const direct=await p.evaluate(n=>probe.direct(n),name+'-direct')
    await exportFrame(name+'-direct')
    await wait(330)
    const first=await p.evaluate(()=>probe.draw())
    const cached=await take(name+'-cached')
    const pixels=await compare(name+'-direct',name+'-cached')
    const result={direct,first,cached,pixels}
    report.pairs[name]=result
    console.log(name,JSON.stringify(result));save()
    await remove(name+'-direct')
    return result
  }
  try{
    await p.goto(blank)
    report.device=await p.evaluate(async()=>{
      const stats={draws:0,copies:[],errors:[],pose:{},frames:[],watch:false}
      const timestamps=[]
      const sizes=new WeakMap(),locations=new WeakMap(),glp=WebGL2RenderingContext.prototype
      const wrap=(key,after)=>{
        const native=glp[key]
        glp[key]=function(...args){const value=native.apply(this,args);after(this,args,value);return value}
      }
      for(const k of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])
        wrap(k,()=>stats.draws++)
      const bound=g=>g.getParameter(g.TEXTURE_BINDING_2D)
      wrap('texStorage2D',(g,a)=>{if(a[0]===g.TEXTURE_2D&&bound(g))sizes.set(bound(g),[a[3],a[4]])})
      wrap('texImage2D',(g,a)=>{if(a[0]===g.TEXTURE_2D&&a[1]===0&&a.length>=9&&bound(g))sizes.set(bound(g),[a[3],a[4]])})
      wrap('copyTexSubImage2D',(g,a)=>stats.copies.push({size:[a[6],a[7]],texture:sizes.get(bound(g)),drawingBuffer:[g.drawingBufferWidth,g.drawingBufferHeight]}))
      wrap('getUniformLocation',(_,a,v)=>{if(v&&(a[1]==='rayBasis'||a[1]==='eye'))locations.set(v,a[1])})
      wrap('uniformMatrix4fv',(_,a)=>{if(locations.get(a[0])==='rayBasis')stats.pose.basis=Array.from(a[2])})
      wrap('uniform3f',(_,a)=>{if(locations.get(a[0])==='eye')stats.pose.eye=a.slice(1)})
      const raf=window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame=fn=>raf(t=>{
        const start=stats.draws
        fn(t)
        if(stats.watch&&stats.draws>start){
          timestamps.push(performance.now())
          stats.frames.push(stats.draws-start)
        }
      })
      const {makeBoardingScene}=await import('/src/boardingScene.ts')
      // bindLook reads the application's preference store. Use Vite's exact
      // Pinia module instance without mounting the app or contacting the API.
      const piniaUrl=performance.getEntriesByType('resource').map(e=>e.name)
        .find(url=>new URL(url).pathname.endsWith('/pinia.js'))
      if(!piniaUrl)throw Error('Vite did not load the Pinia dependency')
      const {createPinia,setActivePinia}=await import(piniaUrl)
      setActivePinia(createPinia())
      const {instrument}=await import('/src/flightCues.ts')
      const {premiumAsset}=await import('/src/cabinLayout.ts')
      const host=document.querySelector('#host')
      let status='',mode='',phase='CRUISE'
      const scene=makeBoardingScene(host,{status:v=>status=v,mode:v=>mode=v,pick(){},hover(){},tear(){}})
      const canvas=host.querySelector('canvas'),gl=canvas.getContext('webgl2')
      canvas.addEventListener('webglcontextlost',()=>stats.errors.push('WebGL context lost'))
      await scene.setAsset(premiumAsset)
      if(status)throw Error(status)
      scene.chooseView({view:'seated',seat:'08A'},false)
      scene.face(true)
      const images={}
      function configure(next,sky,shade,live){
        phase=next
        const g=instrument(phase,phase==='CRUISE'?15:7,23)
        scene.configure({sky,shade,tray:false,lamp:false,display:true},
          {...g,speed:live?g.speed:0,route:'GMP → CJU',focus:180})
        scene.setPhase(phase)
      }
      function counts(start,copies){
        const error=gl.getError()
        if(error!==gl.NO_ERROR)stats.errors.push('GL '+error)
        return {draws:stats.draws-start,copies:stats.copies.length-copies,
          width:canvas.width,height:canvas.height,pose:structuredClone(stats.pose)}
      }
      function draw(name){
        const start=stats.draws,copies=stats.copies.length
        scene.setPhase(phase)
        // setPhase queues a native animation frame. Read in that frame after
        // the scene callback and before Chrome clears its presentation buffer.
        return new Promise(resolve=>requestAnimationFrame(()=>{
          const frame=counts(start,copies)
          resolve(name?capture(name,frame):frame)
        }))
      }
      function capture(name,result){
        // Copy immediately in this task. WebGL need not preserve the drawing buffer.
        const image=document.createElement('canvas')
        image.width=canvas.width;image.height=canvas.height
        image.getContext('2d',{willReadFrequently:true}).drawImage(canvas,0,0)
        images[name]=image
        return result
      }
      async function direct(name){
        const width=host.clientWidth
        async function resize(css,expected,shot){
          return new Promise((resolve,reject)=>{
            const start=stats.draws,copies=stats.copies.length
            const timer=setTimeout(()=>{obs.disconnect();reject(Error('Native resize timed out '+expected+' actual '+canvas.width))},10000)
            const obs=new ResizeObserver(()=>{
              if(canvas.width!==expected)return
              clearTimeout(timer);obs.disconnect()
              // Copy the app's first resize render itself, even on GPUs whose
              // direct draw takes longer than the 120 ms cache dwell.
              resolve(shot?capture(name,counts(start,copies)):null)
            })
            // Studio registered its observer first. No replacement of renderer,
            // cache or camera code is needed to obtain a direct reference frame.
            obs.observe(host);host.style.width=css
          })
        }
        await resize((width-2)+'px',width-2,false)
        return resize('100%',width,true)
      }
      function compare(a,b){
        const {width:w,height:h}=images[a]
        const read=n=>images[n].getContext('2d').getImageData(0,0,w,h).data
        const x=read(a),y=read(b)
        let total=0,changed=0,max=0,luma=0,visible=0
        for(let i=0;i<x.length;i+=4){
          const dr=Math.abs(x[i]-y[i]),dg=Math.abs(x[i+1]-y[i+1]),db=Math.abs(x[i+2]-y[i+2])
          const peak=Math.max(dr,dg,db)
          total+=dr+dg+db;max=Math.max(max,peak)
          if(peak>8)changed++
          luma+=.2126*y[i]+.7152*y[i+1]+.0722*y[i+2]
          if(y[i+3]>0)visible++
        }
        return {meanAbsoluteRGB:total/(w*h*3),max,changedOver8:changed/(w*h),meanLuma:luma/(w*h),visible:visible/(w*h)}
      }
      async function timing(ms){
        // Sample only naturally scheduled callbacks that actually issued GL draws.
        // No screenshot, readPixels, getError, synthetic render or per-frame IPC.
        const copies=stats.copies.length,start=performance.now()
        stats.watch=true
        await new Promise(resolve=>setTimeout(resolve,ms))
        stats.watch=false
        const elapsedMs=performance.now()-start
        if(timestamps.length<2)throw Error('No moving WebGL frame sequence')
        const gaps=timestamps.slice(1).map((t,i)=>t-timestamps[i])
        const sorted=[...gaps].sort((a,b)=>a-b)
        const span= timestamps.at(-1)-timestamps[0]
        return {
          scope:'01A fixed window gaze, moving cruise, WebGL draw submissions only; no GPU completion or compositor measurement',
          elapsedMs,firstToLastMs:span,drawnFrames:timestamps.length,
          drawnFPS:1000*gaps.length/span,framesPerElapsedSecond:1000*timestamps.length/elapsedMs,
          p95GapMs:sorted[Math.ceil(.95*sorted.length)-1],maxGapMs:sorted.at(-1),
          over25ms:gaps.filter(x=>x>25).length,copies:stats.copies.length-copies,
          frameOffsetsMs:timestamps.map(t=>t-start),
        }
      }
      window.probe={scene,stats,images,configure,capture,compare,direct,draw,timing}
      configure('CRUISE','sunset',false,false)
      const gpu=gl.getExtension('WEBGL_debug_renderer_info')
      return {model:premiumAsset,mode,gpu:gpu&&gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL),dpr:devicePixelRatio,attributes:gl.getContextAttributes()}
    })
    await wait(2300)
    await pair('sunset')
    // 08A is over the wing. Use a second real seat to measure unobstructed
    // lower clouds and ground motion, without moving the approved wing.
    report.seats={sunset:'08A',otherFrames:'01A'}
    await p.evaluate(()=>{
      probe.scene.chooseView({view:'seated',seat:'01A'},false)
      probe.scene.face(true)
    })
    await wait(1900)
    await pair('forward')
    await cue('CRUISE','sunset',false,true)
    await wait(400)
    report.movingStart=await take('moving-start')
    await wait(600)
    report.timing=await p.evaluate(()=>probe.timing(5000))
    console.log('Moving WebGL',report.timing.drawnFPS,'fps, p95',report.timing.p95GapMs,'max',report.timing.maxGapMs,'ms')
    save()
    report.movingEnd=await take('moving-end')
    report.motion=await compare('moving-start','moving-end')
    await remove('moving-start','moving-end')
    await cue('CRUISE','sunset',false,false)
    await wait(450);await take('open')
    await cue('CRUISE','sunset',true,false)
    await wait(2100)
    await pair('shade')
    report.shadeChange=await compare('open','shade-cached')
    await remove('open','forward-cached','shade-cached','sunset-cached')
    await cue('CRUISE','night',false,false)
    await wait(2000);await pair('night')
    await cue('CRUISE','day',false,false)
    await wait(450);await pair('day')
    await remove('night-cached','day-cached')
    await cue('DEPARTURE','day',false,false)
    await wait(700);await pair('ground')
    await p.setViewportSize({width:960,height:640})
    await wait(400);await pair('resized')
    report.gl=await p.evaluate(()=>probe.stats)
    const {pairs,gl}=report
    for(const [name,v] of Object.entries(pairs)){
      assert.ok(v.direct.draws>5&&v.direct.copies===0,name+' direct geometry')
      assert.ok(v.cached.draws>0&&v.cached.draws<v.direct.draws&&v.cached.copies===0,name+' cached reuse')
      assert.equal(v.direct.pose.basis?.length,16,name+' projection observed')
      assert.equal(v.direct.pose.eye?.length,3,name+' camera eye observed')
      assert.deepEqual(v.direct.pose,v.cached.pose,name+' identical eye and ray basis')
      assert.ok(v.pixels.visible>.99&&v.pixels.meanLuma>3,name+' nonblank')
      assert.ok(v.pixels.meanAbsoluteRGB<3&&v.pixels.changedOver8<.035,name+' visual parity')
    }
    for(const size of [[1280,800],[960,640]]){
      const match=gl.copies.find(c=>c.size[0]===size[0]&&c.size[1]===size[1])
      assert.ok(match,'framebuffer copy at '+size.join('×'))
      assert.deepEqual(match.texture,size);assert.deepEqual(match.drawingBuffer,size)
    }
    assert.ok(gl.frames.length>=3&&gl.frames.filter(n=>n<=2).length>gl.frames.length/2,'repeated cached native frames')
    assert.ok(report.motion.changedOver8>.001,'visible scenery motion')
    assert.ok(report.shadeChange.changedOver8>.02,'shade obscures window')
    assert.ok(pairs.night.pixels.meanLuma<pairs.day.pixels.meanLuma,'night is dimmer')
    assert.deepEqual(gl.errors,[]);assert.deepEqual(report.errors,[]);assert.deepEqual(report.blocked,[])
    report.pass=true
  }catch(e){
    report.failure=e.message
    report.gl=await p.evaluate(()=>window.probe?.stats).catch(()=>null)
    await p.screenshot({path:path.join(out,'error.png'),timeout:10000}).catch(()=>{})
    throw e
  }finally{
    save();console.log('Results',out)
    // Close the test page before stopping Chrome so the renderer can release
    // GPU buffers even if a previous page task has stalled under memory pressure.
    await Promise.race([
      p.evaluate(()=>{if(window.probe){for(const k of Object.keys(probe.images))delete probe.images[k];probe.scene.dispose()}}).catch(()=>{}),
      new Promise(resolve=>setTimeout(resolve,3500).unref()),
    ])
    await p.close({runBeforeUnload:false}).catch(()=>{})
    await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
