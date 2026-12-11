// Run from Studio via scripts/check-memory.ps1 -Suite Party. No production endpoints.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const {chromium}=require('playwright-core')
const {call,prepare,accounts,cleanup,setBooking}=require('./study-flight.cjs')
const {instrument}=require('./flight-chime.cjs')
const origin='http://127.0.0.1:18390',out=process.env.ZERO_STUDY_EVIDENCE
assert(out && !process.env.ZERO_TEST_ORIGIN)
const state=path.resolve('server/.runtime/check')
const write=(name,data)=>fs.writeFileSync(path.join(out,name),JSON.stringify(data,null,2))
function shorten(id,host){
  for(const key of [id,host])assert.match(key,/^[a-f0-9-]{32,36}$/i)
  const db=path.join(process.env.ZKM_V5_MYSQL_HOME||'server/.runtime/mysql-tools','bin/mysql.exe')
  const sql=q=>execFileSync(db,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P13388','-uzkm_v5_app','-NB','zkm_v5_studio','-e',q],
    {encoding:'utf8',env:{...process.env,MYSQL_PWD:fs.readFileSync(path.join(state,'app.pass'),'utf8').trim()}}).trim()
  assert.equal(path.resolve(sql('SELECT @@datadir')).toLowerCase(),path.join(state,'mysql').toLowerCase())
  const start=Date.now()+24000
  // Only change this freshly created two-person fixture before the scheduler boards anyone.
  assert.equal(sql("UPDATE study_flight SET departure="+start+",arrival="+(start+116000)+
    " WHERE id='"+id+"' AND host_id='"+host+"' AND name='QA chimes' AND phase='SCHEDULED' AND departure>="+start+
    " AND (SELECT COUNT(*) FROM study_passenger WHERE flight_id='"+id+"' AND journey_id IS NULL)=2; SELECT ROW_COUNT()"),'1')
  return start
}
async function capture(p){
  await instrument(p)
  await p.addInitScript(()=>{
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(to){
      if(to===this.context.destination&&!window.recording){
        const bus=this.context.createMediaStreamDestination()
        connect.call(this,bus)
        const rec=window.recording=new MediaRecorder(bus.stream)
        window.audioData=new Promise(resolve=>rec.ondataavailable=e=>{
          const reader=new FileReader()
          reader.onload=()=>resolve(reader.result.split(',')[1])
          reader.readAsDataURL(e.data)
        })
        const begin=()=>{
          if(this.context.state==='running'&&!window.startedRecording){
            window.startedRecording=true
            window.zero=this.context.currentTime
            rec.start()
          }
        }
        this.context.addEventListener('statechange',begin)
        begin()
      }
      return connect.apply(this,arguments)
    }
  })
}
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  const pages=[],errors=[]
  try{
    for(const role of ['host','guest']){
      const c=await browser.newContext({viewport:{width:1120,height:720},reducedMotion:'reduce'})
      const p=await c.newPage()
      pages.push(p)
      p.setDefaultTimeout(65000)
      p.on('pageerror',e=>errors.push(e.message))
      await capture(p)
      await p.goto(origin+'/#/auth')
      const tag=randomUUID().slice(0,8)
      const user={email:tag+'@test.invalid',nickname:'동행'+tag,password:randomUUID()}
      const me=await call(p,'/auth/signup',user)
      accounts.set(c,{...user,id:me.id})
      if(role==='guest')await p.evaluate(id=>localStorage.setItem('0km:sound:5.2:'+id+':flight',
        JSON.stringify({enabled:true,chime:.35,mix:{master:.45,tracks:{engine:{on:true,volume:.82}}}})),me.id)
    }
    const [a,b]=pages
    const route=(await call(a,'/routes')).find(r=>r.arrivalAirport==='CJU')
    const r=await call(a,'/study-flights',{name:'QA chimes',routeId:route.id,routeVersion:route.routeVersion,capacity:2,zone:'UTC',local:new Date(Date.now()+900000).toISOString().slice(0,19)})
    const room='/study-flights/'+r.id
    setBooking(room)
    const invitation=await call(a,room)
    assert.match(invitation.inviteToken,/^[a-f0-9]{64}$/)
    assert.equal((await call(b,room+'/accept',{invite:invitation.inviteToken,revision:invitation.revision})).count,2)
    for(const [i,p] of pages.entries()){
      await p.goto(origin+'/#'+room)
      await p.reload()
      await prepare(p,['04A','04F'][i])
    }
    const ready=await call(a,room)
    assert(ready.people.every(x=>x.readyMs))
    for(const p of pages)assert.equal(await p.evaluate(()=>evidence.bells.length),0)
    const start=shorten(r.id,accounts.get(a.context()).id)
    console.log('Both ready and silent. Scheduled',new Date(start))
    const report={chrome:browser.version(),scheduled:start,fixtureSeconds:116,passengers:[]}
    await Promise.all(pages.map(async(p,i)=>{
      const name=i?'guest':'host',dir=path.join(out,name)
      fs.mkdirSync(dir)
      await p.waitForFunction(()=>evidence.bells.length>0)
      const trip=(await call(p,'/me/active-state')).journey
      assert.equal(trip.startedMs,start)
      const delay=await p.evaluate(()=>performance.timeOrigin+evidence.bells[0].at)-start
      console.log(name,'departure ms',delay)
      assert(delay>=0)
      await p.waitForFunction(()=>evidence.bells[2]?.endedAfter,null,{timeout:145000})
      const proof=await p.evaluate(()=>({...evidence,zero:window.zero}))
      write(name+'/proof.json',proof)
      const audio=await p.evaluate(()=>{recording.stop();return audioData})
      fs.writeFileSync(path.join(dir,'flight.webm'),Buffer.from(audio,'base64'))
      require('./party-proof.cjs')(proof,i)
      execFileSync(process.execPath,[path.join(__dirname,'verify-three-chimes.cjs'),dir,process.env.FFMPEG||'ffmpeg','--audio-only'],{stdio:'inherit'})
      report.passengers[i]={name,delay,mediaSeconds:proof.bells.map(b=>b.mediaTime),gain:proof.bells[0].gain}
    }))
    assert.deepEqual(errors,[])
    write('passed.json',report)
    execFileSync(process.execPath,[path.join(__dirname,'party-review.cjs'),out])
    console.log('PASS',report)
  }finally{
    for(const [i,p] of pages.entries()){
      console.log(i,await p.evaluate(()=>({hidden:document.hidden,bells:evidence?.bells,films:evidence?.films})).catch(()=>null))
      await cleanup(p.context()).catch(e=>console.error('fixture cleanup',e.message))
    }
    await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
