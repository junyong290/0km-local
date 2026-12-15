// Deterministic Chrome integration test. Generated camera and tracker inputs
// only. No device access, personal account, stored landmarks or network share.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require('playwright-core')
const {base,account,board,read,ready,click,button,wait,compare,issues}=require('./keepsake.cjs')
const dir=process.argv[2]==='mobile'?'work/pinch/mobile/':'work/pinch/'
fs.mkdirSync(dir,{recursive:true})

function simulator(){
  const state=window.gesture={left:1,right:1,lost:false,shift:0,down:0,tracks:[],shots:0,samples:0}
  const pt=(x,y)=>({x:x/1440,y:y/960,z:0})
  function palm(right,u=right?state.right:state.left){
    const at=(x,y)=>pt(720+(right?1:-1)*x,y+state.down)
    const hand=Array.from({length:21},()=>at(485,815))
    hand[2]=at(346,658)
    hand[3]=at(268,635)
    hand[4]=at(175+100*u,670-190*u)
    for(let i=5;i<=8;i++)hand[i]=at(377-(i-5)*34*u,560-(i-5)*(123-96*u))
    if(u>.95){
      hand[3]=at(222,592)
      hand[4]=at(213,471)
      hand[6]=at(344,383)
      hand[7]=at(228,370)
      hand[8]=at(213,470)
    }
    return hand
  }
  function face(){
    const x=720+state.shift,at=(dx,y)=>pt(x+dx,y)
    return {eyes:[at(-69,402),at(-30,402),at(30,402),at(69,402)],
      cheeks:[at(-108,450),at(108,450)],nose:at(0,464),chin:at(0,557),
      shoulders:[at(210,608+state.shift),at(-210,608-state.shift)],blink:0,smile:.75,mouth:.1}
  }
  // Chrome's network events do not include multipart/blob upload bytes.
  // Inspect the test browser's fetch argument and still send it unmodified.
  const send=window.fetch
  window.fetch=function(url,opts){
    if(opts?.method==='PUT' && String(url).includes('/photo?'))state.upload=opts.body
    return send.call(this,url,opts)
  }
  const probe=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const NativeWorker=window.Worker
  window.Worker=class {
    constructor(url,opts){
      const hand=String(url).includes('handFrame.worker')
      if(!hand&&!String(url).includes('portraitTrack.worker'))return new NativeWorker(url,opts)
      this.hand=hand
      setTimeout(()=>this.reply({ready:true}),20)
    }
    terminate(){this.ended=true}
    reply(data){if(!this.ended)this.onmessage?.({data})}
    postMessage({image,time}){
      // Decode the state of the actual camera frame passed to the worker.
      // A change in the test control must not get ahead of the visible hands.
      probe.drawImage(image,0,0)
      const [r,g,b]=probe.getImageData(1,1,1,1).data
      image.close()
      const data=this.hand?{time,landmarks:b>140?[]:[palm(false,(r-54)/100),palm(true,(g-71)/100)]}:{time,face:face()}
      if(this.hand)state.samples++
      // Allow the camera's contact frame to paint even on a fast fake worker.
      const closed=r>145 || g>162
      setTimeout(()=>this.reply(data),this.hand && closed?17:5)
    }
  }
  const animate=Element.prototype.animate
  state.stamps=0
  Element.prototype.animate=function(...args){
    if(this.matches('.pass-stamp'))state.stamps++
    return animate.apply(this,args)
  }
  const encode=HTMLCanvasElement.prototype.toBlob
  HTMLCanvasElement.prototype.toBlob=function(...args){
    if(this.closest('.hf-stage')){
      state.shots++
      state.finalSize=[this.width,this.height]
    }
    return encode.apply(this,args)
  }
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async options=>{
    if(options.audio!==false)throw Error('Unexpected audio request')
    const c=document.createElement('canvas')
    c.width=1440;c.height=960
    const ctx=c.getContext('2d')
    const stream=c.captureStream(30)
    state.tracks.push(...stream.getTracks())
    const g=ctx.createLinearGradient(0,0,0,960)
    g.addColorStop(0,'#364767');g.addColorStop(.64,'#b38486');g.addColorStop(1,'#ffd2aa')
    let painted=''
    function paint(){
      if(!stream.active)return
      const key=[state.left,state.right,state.lost,state.shift,state.down].join('/')
      if(key===painted){
        ctx.fillStyle='#364767'
        ctx.fillRect(0,0,1,1)
        requestAnimationFrame(paint)
        return
      }
      painted=key
      ctx.save()
      ctx.translate(1440,0);ctx.scale(-1,1)
      ctx.fillStyle=g;ctx.fillRect(0,0,1440,960)
      ctx.fillStyle='#ffe8bd';ctx.beginPath();ctx.arc(1176,172,74,0,Math.PI*2);ctx.fill()
      for(let i=0;i<38;i++){
        ctx.fillStyle='#fff8'
        ctx.beginPath();ctx.arc((i*429.38)%1440,(i*103)%452,1.6+i%3,0,Math.PI*2);ctx.fill()
      }
      ctx.fillStyle='#40394c';ctx.beginPath();ctx.ellipse(720+state.shift,946,392,330,0,0,7);ctx.fill()
      for(const right of [false,true]){
        if(state.lost&&!right)continue
        const h=palm(right),s=right?1:-1
        const point=i=>[h[i].x*1440,h[i].y*960]
        const at=(x,y)=>[720+s*x,y+state.down]
        function line(width,color,...points){
          ctx.lineCap=ctx.lineJoin='round';ctx.lineWidth=width;ctx.strokeStyle=color
          ctx.beginPath();ctx.moveTo(...points[0])
          for(const p of points.slice(1))ctx.lineTo(...p)
          ctx.stroke()
        }
        line(217,'#262b40',at(690,1015),at(503,847))
        line(222,'#636782',at(534,873),at(503,844))
        line(188,'#e8a373',at(476,814),at(450,648))
        line(188,'#fac497',at(466,780),at(439,636))
        for(let j=0;j<3;j++){
          line(62,'#cb805b',at(454+j*47,537+j*49),at(427+j*52,606+j*40))
          line(55,'#ffcea5',at(454+j*47,536+j*49),at(427+j*52,603+j*40))
        }
        line(71,'#edaf82',at(429,668),point(5),point(6),point(7),point(8))
        line(60,'#ffcca1',at(419,663),point(5),point(6),point(7),point(8))
        line(85,'#eaaa7c',at(435,724),point(2),point(3),point(4))
        line(76,'#ffd3ad',at(427,716),point(2),point(3),point(4))
      }
      ctx.fillStyle='rgb('+(54+100*state.left)+','+(71+100*state.right)+','+(state.lost?203:103)+')'
      ctx.fillRect(0,0,12,12)
      ctx.restore()
      requestAnimationFrame(paint)
    }
    paint()
    return stream
  }})
}

async function check(browser){
  const p=await account(browser,'hamster','하늘',process.argv[2]==='mobile')
  await p.addInitScript(simulator)
  let requests=0
  p.on('request',r=>{
    if(r.method()==='PUT' && r.url().includes('/photo?'))requests++
  })
  const entry=await board(p)
  const debug=process.argv[2]==='debug'
  await p.goto(base+(debug?'/?shotDebug=1':'/')+'#/journal?passport='+entry.id)
  await ready(p)
  await click(p,'.shot-action')
  await button(p,'손가락 프레임').click()
  const set=props=>p.evaluate(data=>{Object.assign(window.gesture,data)},props)
  const change=async props=>{
    await set(props)
    await p.waitForFunction(n=>window.gesture.samples>=n,await p.evaluate(()=>window.gesture.samples+3))
  }
  const armed=async()=>p.getByText('엄지와 검지를 맞대면 찰칵!',{exact:true}).waitFor({timeout:15000})
  const again=button(p,'다시 찍기'), save=button(p,'여권에 저장')
  const modal=p.locator('dialog.postcard')
  async function shots(n){
    const state=await p.evaluate(()=>[window.gesture.shots,window.gesture.tracks.filter(t=>t.readyState==='live').length])
    assert.equal(state[0],n)
    assert.equal(requests,0,'only explicit Save may upload')
    return state[1]
  }
  try{
    await button(p,'촬영 시작').click()
    await change({left:1,right:1})
    await shots(0)
    await change({left:0,right:0})
    await armed()
    assert.equal(await p.locator('.hf-debug').count(),Number(debug))
    if(debug){
      const menu=p.locator('.hf-debug select')
      const screens=new Set()
      for(let i=0;i<6;i++){
        await menu.selectOption(String(i))
        await change({})
        const frame=await p.locator('.hf-stage').screenshot({path:dir+'diagnostic-'+i+'.png'})
        screens.add(require('node:crypto').createHash('sha256').update(frame).digest('hex'))
        if(i===4){
          const values=await p.locator('.hf-stage canvas').evaluate(canvas=>{
            const g=canvas.getContext('2d')
            const at=(x,y)=>g.getImageData(x*canvas.width/1440,y*canvas.height/960,1,1).data[0]
            // The thumb crosses inside the bottom edge of the window.
            return [at(720,390),at(453,620),at(720,620),at(100,100)]
          })
          assert.deepEqual(values,[255,35,255,35],'thumb must be in front of the portal')
        }
      }
      assert.equal(screens.size,6)
    }
    // Lower only the hands. Losing sight of the ears must not cause the
    // shoulders and clothing to be treated as an invalid photograph.
    await change({down:232})
    await wait(450)
    await armed()
    assert.equal(await shots(0),1)
    await change({down:0})
    await wait(420)
    await change({lost:true})
    await change({lost:false,left:1})
    await shots(0)
    await change({left:0})
    await armed()
    // Collapse the opening and let the candidate expire before contact.
    await change({left:.60})
    await wait(400)
    await set({left:1})
    await p.getByText('프레임을 다시 만들어 주세요',{exact:true}).waitFor({timeout:4500})
    await shots(0)
    await set({left:0})
    await armed()
    console.log('PASS initial pinch, loss/reacquisition, expired candidate')
    const sequence=debug || process.argv[2]==='demo'?['both']:['left','right','both']
    for(const [i,key] of sequence.entries()){
      if(i){
        await again.click()
        await change({left:1,right:1})
        await shots(i)
        await set({left:0,right:0})
        await armed()
      }
      if(key==='both')await modal.screenshot({path:dir+'armed.png'})
      const stop=key==='both' && process.env.PINCH_VIDEO && process.argv[2]!=='mobile'?await record(p):null
      if(key==='both'){
        for(const shift of [-32,-18,0,15,34,14,0]){
          await set({shift});await wait(490)
        }
        await armed()
        await shots(i)
        await wait(640)
      }
      await armed()
      const close=key==='both'?{left:1,right:1}:{[key]:1}
      if(key==='both')await p.evaluate(async()=>{
        for(const t of [.04,.07,.10]){
          window.gesture.left=window.gesture.right=t
          await new Promise(r=>setTimeout(r,48))
        }
      })
      if(key==='both')await change({left:.10,right:.10})
      const before=Date.now()
      await armed()
      await set(close)
      await again.or(p.getByText('프레임을 다시 만들어 주세요',{exact:true})).waitFor({timeout:20000})
      assert(await again.isVisible(),'unexpected expiry')
      console.log('preview elapsed (ms)',Date.now()-before)
      await wait(530)
      assert.equal(await shots(i+1),0,'camera still active')
      if(stop)await stop()
      console.log('PASS',key,'one frozen shot and camera stopped')
    }
    await modal.screenshot({path:dir+'preview.png'})
    const preview=Buffer.from((await p.locator('img.post-preview').getAttribute('src')).split(',')[1],'base64')
    await save.evaluate(b=>{b.click();b.click()})
    await modal.waitFor({state:'detached'})
    await ready(p)
    assert.equal(requests,1)
    await p.waitForFunction(()=>window.gesture.stamps===1)
    assert.deepEqual(await p.evaluate(()=>window.gesture.finalSize),[1440,960])
    const sent=await p.evaluate(async()=>Array.from(new Uint8Array(
      await crypto.subtle.digest('SHA-256',await window.gesture.upload.arrayBuffer()))))
    assert(Buffer.from(sent).equals(require('node:crypto').createHash('sha256').update(preview).digest()),'preview bytes differ from upload')
    const result=await read(p)
    assert.equal(result.total,1)
    assert.equal(result.id,entry.id)
    assert.equal(result.photoRevision,1)
    assert.equal(result.photoKind,'HAND')
    assert.equal(result.focusedSeconds,entry.focusedSeconds)
    await p.reload()
    await ready(p)
    const stored=await p.locator('.traveller').evaluate(async img=>{
      await img.decode()
      const blob=await (await fetch(img.src)).blob()
      const reader=new FileReader()
      const data=await new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)})
      return [img.naturalWidth,img.naturalHeight,data.split(',')[1]]
    })
    assert.deepEqual(stored.slice(0,2),[1440,960])
    fs.writeFileSync(dir+'photo.jpg',Buffer.from(stored[2],'base64'))
    fs.writeFileSync(dir+'upload.jpg',preview)
    await compare(p,'pinch-passport')
    assert.deepEqual(issues,[])
    console.log('PASS one upload, same preview bytes, one prior session, reloaded photo, passport PNG')
  }catch(e){
    if(!p.isClosed())console.log(await p.evaluate(()=>[document.querySelector('dialog')?.innerText.slice(-185),window.gesture.samples,window.gesture.shots]))
    await p.screenshot({path:dir+'failure.png',timeout:3000}).catch(()=>{})
    throw e
  }
}

let footage
async function record(p){
  const c=await p.context().newCDPSession(p)
  const frames=[]
  c.on('Page.screencastFrame',e=>{
    c.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
    frames.push({time:e.metadata.timestamp,data:e.data})
  })
  await c.send('Page.startScreencast',{format:'jpeg',quality:84,everyNthFrame:1})
  return async()=>{
    await wait(880)
    await c.send('Page.stopScreencast')
    await c.detach()
    const output=[]
    if(process.env.KEEP_TEST_FRAMES)fs.writeFileSync(dir+'synthetic-frames.json',JSON.stringify(frames))
    const end=frames.at(-1).time+.9
    for(let i=0;i<frames.length;i++){
      const frame=frames[i]
      const data=Buffer.from(frame.data,'base64')
      const n=Math.min(20,Math.max(1,Math.round(30*((frames[i+1]?.time||end)-frame.time))))
      for(let j=0;j<n;j++)output.push(data)
    }
    console.log('screencast',frames.length,output.length)
    footage=output
  }
}
function encode(output){
    const result=require('node:child_process').spawnSync(process.env.FFMPEG||'ffmpeg',[
      '-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0',
      '-vf','scale=1280:850,crop=736:800:272:24,setsar=1','-c:v','libx264','-threads','2','-preset','veryfast','-crf','16','-pix_fmt','yuv420p',
      '-movflags','faststart',dir+'demo.mp4'],{windowsHide:true,input:Buffer.concat(output)})
    if(result.error)console.error(result.error.code)
    assert.equal(result.status,0,result.stderr.toString().slice(-160))
}

async function main(){
  const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream'],timeout:90000})
  try{await check(b)}finally{await b.close();if(footage)encode(footage)}
}
main().catch(e=>{console.error(String(e).slice(0,330),e.stack?.split('\n').filter(l=>l.includes('pinch.cjs')).slice(-3));process.exitCode=1})
