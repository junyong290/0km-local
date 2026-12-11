// Loaded by departure.cjs chime on the isolated server. Only advance the
// test browser's journey phase. All three media files play naturally at 1x.
const assert = require('node:assert/strict')
const fs = require('node:fs')

exports.instrument = async p => {
  await p.addInitScript(recordEvents)
}
exports.observe = async (p,out) => {
  const requests=[]
  p.on('request',r=>{
    const url=new URL(r.url())
    if(url.pathname.startsWith('/audio/'))requests.push(url.pathname)
  })
  let phase='DEPARTURE'
  await p.route('**/api/v1/journeys/*',async route=>{
    if(route.request().method()!=='GET')return route.continue()
    const response=await route.fetch(), trip=await response.json()
    await route.fulfill({response,json:{...trip,phase}})
  })
  await exports.instrument(p)
  return run
  async function run(btn){
    await p.waitForFunction(()=>evidence.bells.length===1)
    phase='CRUISE'
    await p.waitForFunction(()=>evidence.bells[0]?.endedAfter,null,{timeout:50000})
    await btn('개인 환경음').click()
    assert.equal(await p.getByLabel('기내 차임',{exact:true}).inputValue(),'0.5')
    assert.equal(await p.getByText('기장 안내',{exact:true}).count(),0)
    await p.screenshot({path:out+'/mixer.png'})
    await btn('개인 환경음').click()
    await btn('영상 일시정지').click()
    await btn('영상 재생').click()
    if(await p.evaluate(()=>!!document.fullscreenElement))await p.evaluate(()=>document.exitFullscreen())
    await btn('전체화면').click()
    await p.waitForFunction(()=>evidence.films.some(f=>f.src.includes('cruise')),null,{timeout:40000})
    await p.waitForTimeout(5500)
    await p.waitForFunction(()=>evidence.finished.some(f=>f.src.includes('cruise')),null,{timeout:110000})
    await p.waitForFunction(()=>evidence.films.filter(f=>f.src.includes('cruise')).length>=2)
    phase='LANDING'
    // A server landing indication during cruise must not start the bell early.
    await p.waitForTimeout(3000)
    assert.equal(await p.evaluate(()=>evidence.bells.length),2)
    await p.waitForFunction(()=>evidence.bells[2]?.endedAfter,null,{timeout:95000})
    await p.screenshot({path:out+'/landing.png'})
    await btn('영상 일시정지').click()
    await btn('영상 재생').click()
    await p.waitForFunction(()=>evidence.finished.some(f=>f.src.includes('landing')),null,{timeout:25000})
    // Finish any in-flight journey poll before Playwright disposes its response.
    await p.unrouteAll({behavior:'wait'})
    const audio=await p.evaluate(async()=>{rec.stop();return await data})
    fs.writeFileSync(out+'/flight.webm',Buffer.from(audio.split(',')[1],'base64'))
    const proof=await p.evaluate(()=>({...evidence,starts:log.sounds,zero:log.zero,
      preload:performance.getEntriesByType('resource').find(e=>e.name.endsWith('/cabin-chime.mp3'))?.responseEnd,
      release:log.up}))
    proof.requests=requests
    fs.writeFileSync(out+'/proof.json',JSON.stringify(proof,null,2))
    assert(proof.preload<proof.release)
    assert.equal(requests.filter(x=>x.endsWith('cabin-chime.mp3')).length,1)
    assert(!requests.some(x=>/captain|welcome/.test(x)))
    assert.equal(proof.bells.length,3)
    assert.equal(proof.starts.filter(([,loop])=>!loop).length,4) // tear and three bells
    assert(proof.starts.some(([d,loop])=>loop && d===16))
    for(const [i,stage] of ['departure','cruise','landing'].entries()){
      const b=proof.bells[i]
      assert(b.src.includes(stage))
      assert.equal(b.rate,1)
      assert.equal(b.loop,false)
      assert.equal(b.channels,2)
      assert(Math.abs(b.gain-.45*.5)<.001)
      assert(b.endedAfter>=b.duration-.06)
    }
    const cruise=proof.films.find(f=>f.src.includes('cruise'))
    const landing=proof.films.find(f=>f.src.includes('landing'))
    const departure=proof.films.find(f=>f.src.includes('departure'))
    const delay=proof.bells.map((b,i)=>b.at-[departure,cruise,landing][i].at)
    console.log({delay})
    // A stall after "playing" must not count as one second of cruise.
    // Report wall time separately so a decoder stall remains visible.
    assert(Math.abs(delay[0])<500 && Math.abs(delay[2])<500)
    assert(proof.bells[0].mediaTime<.5 && proof.bells[2].mediaTime<.5)
    assert(proof.bells[1].mediaTime>=.98 && proof.bells[1].mediaTime<1.25)
    assert.equal(proof.finished.length,4)
    assert(proof.finished.every(f=>f.rate===1 && f.muted && Math.abs(f.duration-f.time)<.1))
    console.log('PASS one full stereo chime on each live boundary',proof.bells)
  }
}

function recordEvents(){
    const evidence=window.evidence={bells:[],films:[],finished:[]}
    const start=AudioBufferSourceNode.prototype.start,connect=AudioNode.prototype.connect
    const gains=new WeakMap()
    AudioNode.prototype.connect=function(to){
      if(this instanceof AudioBufferSourceNode && to instanceof GainNode)gains.set(this,to)
      return connect.apply(this,arguments)
    }
    AudioBufferSourceNode.prototype.start=function(){
      if(Math.abs(this.buffer?.duration-3.144)<.002){
        const v=document.querySelector('.flight-film video')
        const row={src:v && new URL(v.currentSrc).pathname,mediaTime:v?.currentTime,
          at:performance.now(),audio:this.context.currentTime,rate:this.playbackRate.value,
          loop:this.loop,duration:this.buffer.duration,channels:this.buffer.numberOfChannels,
          gain:gains.get(this)?.gain.value}
        evidence.bells.push(row)
        this.addEventListener('ended',()=>{row.endedAfter=this.context.currentTime-row.audio})
      }
      return start.apply(this,arguments)
    }
    for(const type of ['playing','ended'])document.addEventListener(type,e=>{
      const v=e.target
      if(!(v instanceof HTMLVideoElement)||!v.closest('.flight-film'))return
      const entry={src:new URL(v.currentSrc).pathname,at:performance.now(),time:v.currentTime,
        duration:v.duration,rate:v.playbackRate,muted:v.muted}
      if(type==='ended')evidence.finished.push(entry)
      else evidence.films.push(entry)
    },true)
  }
