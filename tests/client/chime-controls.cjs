// Exercise the actual mixer and browser audio graph independently of the
// full departure.cjs chime run. No account, database writes or policy bypass.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
async function main(){
  const browser=await chromium.launch({channel:'chrome',timeout:120000})
  try{
    const ctx=await browser.newContext()
    async function setup(p){
      await p.route('**/cue-test',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
      await p.goto('http://127.0.0.1:18390/cue-test')
      await p.evaluate(async()=>{
        document.body.innerHTML='<button>Enable</button>'
        window.AudioContext=class extends AudioContext { constructor(...args){super(...args);window.output=this} }
        window.f=await import('/src/flightSound.ts')
        window.graph={audioState:()=>output.state,sharedAudioOutput:()=>({audio:output})}
        const start=AudioBufferSourceNode.prototype.start
        window.bells=[]
        AudioBufferSourceNode.prototype.start=function(){
          if(Math.abs(this.buffer?.duration-3.144)<.002)bells.push(this)
          return start.apply(this,arguments)
        }
        f.prepareSound('test')
        document.querySelector('button').onclick=f.unlockSound
      })
      await p.getByRole('button').click()
      await p.waitForFunction(()=>graph.audioState()==='running')
    }
    const p=await ctx.newPage()
    await setup(p)
    assert.equal(await p.evaluate(()=>f.sound.chime),.5)
    await p.evaluate(()=>{
      f.presentSound('A','CRUISE',false)
      f.presentSound('A','DEPARTURE',true)
      f.sound.enabled=false
      f.presentSound('B','CRUISE',true)
    })
    await p.waitForTimeout(350)
    await p.evaluate(()=>{
      f.sound.enabled=true
      f.presentSound('B','CRUISE',true)
      f.sound.chime=.37
    })
    await p.waitForTimeout(250)
    assert.equal(await p.evaluate(()=>bells.length),0)
    await p.evaluate(()=>{
      for(let i=0;i<4;i++)f.presentSound('A','LANDING',true)
    })
    await p.waitForFunction(()=>bells.length===1)
    await p.evaluate(()=>{
      window.bellEnded=false
      bells[0].addEventListener('ended',()=>{window.bellEnded=true})
      f.toggleSound()
    })
    await p.waitForFunction(()=>window.bellEnded,null,{timeout:1800})
    await p.evaluate(()=>f.toggleSound())
    const q=await ctx.newPage()
    await setup(q)
    assert.equal(await q.evaluate(()=>f.sound.chime),.37)
    await q.evaluate(()=>f.presentSound('A','LANDING',true))
    await q.waitForTimeout(300)
    assert.equal(await q.evaluate(()=>bells.length),0)
    await Promise.all([p,q].map(tab=>tab.evaluate(()=>f.presentSound('C','CRUISE',true))))
    await q.waitForTimeout(600)
    const count=async()=>await p.evaluate(()=>bells.length)+await q.evaluate(()=>bells.length)
    assert.equal(await count(),2)
    await q.bringToFront()
    await q.evaluate(async()=>{
      await graph.sharedAudioOutput().audio.suspend()
      f.presentSound('D','LANDING',true)
    })
    await q.waitForTimeout(100)
    await q.getByRole('button').click()
    // Wait for the actual resume and source start. Browser task delivery can
    // be slower than 450 ms under paging, especially with the other tab open.
    const before=await p.evaluate(()=>bells.length)
    await q.waitForFunction(n=>graph.audioState()==='running' && bells.length===3-n,before,{timeout:2600})
    assert.equal(await count(),3)
    await q.evaluate(()=>{
      f.presentSound('E','CRUISE',true)
      f.stopSound()
    })
    await q.waitForTimeout(250)
    assert.equal(await count(),3)
    await q.evaluate(()=>{
      f.warmCue('fresh','DEPARTURE')
      f.presentSound('fresh','DEPARTURE',true)
      f.presentSound('fresh','DEPARTURE',true)
    })
    await q.waitForFunction(n=>bells.length===n,4-before,{timeout:6000})
    await q.reload()
    await setup(q)
    await q.evaluate(()=>f.presentSound('fresh','DEPARTURE',true))
    await q.waitForTimeout(500)
    assert.equal(await q.evaluate(()=>bells.length),0)
    console.log('PASS default 50%, persisted 37%, mute, reload, simultaneous tabs, suspended resume, early playing during lock acquisition and disposal')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
