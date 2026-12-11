// Node 24. Authenticated virtual people against the disposable local test instance.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import WebSocket from 'ws';

const run=promisify(execFile);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const check=process.env.STUDIO_CHECK==='1';
if(!check)throw Error('Use Verify-Capacity.ps1 with the isolated check API and MySQL. Refusing the personal API port.');
const serverPort=18389,mysqlPort=13388;
const out=path.join(root,check?'server/.runtime/check/load':process.env.ZKM_LOAD_RELEASE==='v52'?'tests/evidence/v52/load':'tests/evidence/load');
fs.mkdirSync(out,{recursive:true});
const api='http://127.0.0.1:'+serverPort;
const duration=Number(process.env.ZKM_LOAD_SECONDS||1800);
const small=process.env.ZKM_LOAD_SMOKE==='1';
const gpu=process.env.ZKM_LOAD_GPU==='1';
const seatDiagnostic=process.env.ZKM_LOAD_SEAT_DIAGNOSTIC==='1';
const probeRounds=process.env.ZKM_LOAD_RELEASE==='v52'?5:1;
const setupTimeoutMs=90000;
const steadyTimeoutMs=15000;
const signupConcurrency=1;
const entryConcurrency=process.env.ZKM_LOAD_RELEASE==='v52'?1:2;
const signupSpacingMs=100;
const slugs=['hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study'];
const displaySlug=process.env.ZKM_GPU_SLUG||slugs[0];
if(gpu&&!slugs.includes(displaySlug))throw Error('Unknown display room');
const distribution=gpu?slugs.map(s=>s===displaySlug?29:0):small?[2,2,2,2]:[30,30,30,10];
const prefix=gpu?'gpu-support':small?'smoke':'run';
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const dir=path.join(out,prefix+'-'+stamp);fs.mkdirSync(dir);
const eventLoopDelay=monitorEventLoopDelay({resolution:20});
const log=s=>fs.appendFileSync(path.join(dir,'observations.ndjson'),JSON.stringify({at:new Date().toISOString(),...s})+'\n');
const storage=check?path.join(root,'server/.runtime/check'):path.resolve(process.env.ZKM_V5_RUNTIME||'work/load-runtime');
const listeners=(await run('netstat.exe',['-ano','-p','tcp'],{windowsHide:true})).stdout.split(/\r?\n/);
const processIds=[serverPort,mysqlPort].map(port=>{
  const row=listeners.find(line=>line.trim().split(/\s+/)[1]==='127.0.0.1:'+port&&line.trim().split(/\s+/)[2]==='0.0.0.0:0');
  const pid=row&&Number(row.trim().split(/\s+/).at(-1));
  if(!Number.isSafeInteger(pid)||pid<1)throw Error('No dedicated listener on '+port);
  return pid;
});
const people=[],latencies=new Map(),errors=[],moves=new Set(),batchRates=new Map(),chatSeen=new Set(),seatPending=new Map();
const seatEventPending=new Map();
const errorsByCode={};const bytes={incoming:0,outgoing:0};
const totals={http:0,unexpectedHTTP:0,moveSent:0,backpressuredMove:0,chatSent:0,batches:0,chatReceived:0,seatReceived:0,unexpectedClose:0,unexpectedStomp:0,recovered:0,lostMemberships:0};
const rooms=[];let started=0,ending=false,activeMeasure=false,expectedFull=0,maxActive=0,minConnected=Infinity;
let initialPhase='setup',maxPhaseTicks=0,normalTicks=0,minFour=Infinity,staleSamples=0,staleSince=0,lastDriverTick=0;
let displayObserved=false,displayLeft=false;
const maxMovers=new Set();
const memory=[];
function noteError(kind,detail){
  errorsByCode[kind]=(errorsByCode[kind]||0)+1;
  if(errors.length<40){errors.push({kind,detail:String(detail).slice(0,210)});log({kind,detail:String(detail).slice(0,210)});}
}
class Histogram{
  constructor(){this.bins=new Uint32Array(120001);this.n=0;this.max=0;this.sum=0;this.negativeSamples=0;}
  add(v){if(!Number.isFinite(v))return;if(v<0){this.negativeSamples++;return;}this.n++;this.sum+=v;this.max=Math.max(this.max,v);this.bins[Math.min(120000,Math.ceil(v))]++;}
  result(){let p=.95*this.n,sum=0;let p95=null;for(let i=0;i<this.bins.length;i++){sum+=this.bins[i];if(this.n&&sum>=p){p95=i;break;}}
    return {n:this.n,negativeSamples:this.negativeSamples,p95Ms:p95,maxMs:+this.max.toFixed(1),meanMs:this.n?+(this.sum/this.n).toFixed(2):null};}
}
function measure(name,value){if(!latencies.has(name))latencies.set(name,new Histogram());latencies.get(name).add(value);}
async function request(p,method,url,body,tag,expect=200){
  const headers={Accept:'application/json'};
  if(p.cookies.size)headers.Cookie=[...p.cookies].map(([k,v])=>k+'='+v).join('; ');
  if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-TOKEN']=p.csrf;headers['Idempotency-Key']=randomUUID();}
  const begin=performance.now();totals.http++;
  try{
    const timeoutMs=activeMeasure?steadyTimeoutMs:setupTimeoutMs;
    const res=await fetch(api+'/api/v1'+url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs)});
    for(const str of res.headers.getSetCookie()){const pair=str.split(';',1)[0],split=pair.indexOf('=');p.cookies.set(pair.slice(0,split),pair.slice(split+1));}
    const text=await res.text();measure('http.'+tag,performance.now()-begin);
    if(activeMeasure)measure('http.steady',performance.now()-begin);
    if(res.status!==expect)throw Error(tag+' '+res.status+' '+text.slice(0,130));
    return text?JSON.parse(text):{};
  }catch(e){totals.unexpectedHTTP++;noteError('http.'+tag,e.message);throw e;}
}
function frame(p,name,body){const text='SEND\ndestination:/app/rooms/'+name+'\ncontent-type:application/json\n\n'+JSON.stringify(body)+'\0';p.ws.send(text);bytes.outgoing+=Buffer.byteLength(text);}
function command(p){return {roomId:p.room.id,controllerVersion:p.member.controllerVersion,tabId:p.tab};}
const tempPerson=()=>({cookies:new Map(),csrf:'',seq:0,tab:randomUUID(),position:null,lastBatch:0,closed:false,member:null});
async function register(room,i){
  const p=tempPerson();p.room=room;p.i=i;people.push(p);room.people.push(p);
  const label=randomUUID().replaceAll('-','').slice(0,14);
  p.csrf=(await request(p,'GET','/auth/csrf',undefined,'csrf')).token;
  p.user=(await request(p,'POST','/auth/signup',{email:'bench-'+label+'@test.invalid',password:randomUUID(),nickname:'L'+label},'signup')).id;
  p.csrf=(await request(p,'GET','/auth/csrf',undefined,'csrf')).token;
  return p;
}
async function enter(p){
  p.member=await request(p,'POST','/rooms/'+p.room.id+'/join',{tabId:p.tab,transitionIntent:'ENTER_ONLY'},'join');
  p.position=p.member.position;
  await connect(p);
}
async function recover(p){
  if(p.recovering||ending)return;
  p.recovering=true;
  const begun=Date.now();
  while(!ending&&Date.now()-begun<55000){
    await delay(900);
    try{
      const snap=await request(p,'GET','/rooms/'+p.room.id+'/snapshot',undefined,'recoverSnapshot');
      if(snap.self.id!==p.member.id||snap.self.controllerVersion!==p.member.controllerVersion)throw Error('Membership changed');
      p.member=snap.self;p.seq=0;
      await connect(p);
      totals.recovered++;log({phase:'same-membership-recovered',room:p.room.slug,elapsedMs:Date.now()-begun});p.recovering=false;return;
    }catch{await delay(1600);}
  }
  p.recovering=false;
  if(!ending){totals.lostMemberships++;log({phase:'grace-exhausted',room:p.room.slug});}
}
async function connect(p){
  const room=p.room;
  const headers={Cookie:[...p.cookies].map(([k,v])=>k+'='+v).join('; '),Origin:api};
  await new Promise((resolve,reject)=>{
    p.ready=false;
    const ws=new WebSocket(api.replace('http:','ws:')+'/ws',{headers,perMessageDeflate:false,handshakeTimeout:10000});p.ws=ws;
    const timer=setTimeout(()=>{ws.terminate();reject(Error('STOMP timeout'));},process.env.ZKM_LOAD_RELEASE==='v52'?60000:18000);
    ws.onopen=()=>ws.send('CONNECT\naccept-version:1.2\n'+(p.i===0?'':'movement-format:rows-1\n')+'host:localhost\nheart-beat:0,0\ntabId:'+p.tab+'\ncontrollerVersion:'+p.member.controllerVersion+'\n\n\0');
    ws.onerror=e=>{clearTimeout(timer);if(!ending)noteError('ws',e.message);reject(Error(e.message||'WS error'));};
    ws.onclose=e=>{if(p.ws!==ws)return;p.closed=true;p.ready=false;clearTimeout(timer);if(!ending){totals.unexpectedClose++;noteError('wsClose',e.code);if(activeMeasure)void recover(p);}reject(Error('ws closed '+e.code));};
    ws.onmessage=e=>{
      const txt=e.data;bytes.incoming+=Buffer.byteLength(txt);const lines=txt.slice(txt.indexOf('\n\n')+2).replace(/\0+$/,'');
      if(txt.startsWith('CONNECTED')){ws.send('SUBSCRIBE\nid:room\ndestination:/user/queue/room-events\nack:auto\n\n\0');}
      else if(txt.startsWith('ERROR')){totals.unexpectedStomp++;noteError('stomp',lines);reject(Error('STOMP ERROR'));}
      else if(txt.startsWith('MESSAGE')){
        try{
          const now=Date.now();
          if(p.i!==1&&lines.includes('"type":"MOVEMENT_BATCH"')){
            // One legacy recipient per room. Check the negotiated shape before
            // using the driver's normal low-allocation fast path.
            if(!p.checkedFormat){
              const first=JSON.parse(lines);
              const expected=p.i===0?'members':'rows1';
              if(first.roomId!==room.id||!Array.isArray(first.payload[expected]))throw Error('Unexpected movement format');
              p.checkedFormat=true;
              bytes[expected+'Recipients']=(bytes[expected+'Recipients']||0)+1;
            }
            totals.batches++;
            if(activeMeasure&&p.lastBatch)measure('ws.batchInterval',now-p.lastBatch);
            p.lastBatch=now;
            if(!p.ready){p.ready=true;p.closed=false;clearTimeout(timer);resolve();}
            return;
          }
          const ev=JSON.parse(lines);
          if(ev.roomId!==room.id)throw Error('Cross-room event');
          if(ev.type==='MOVEMENT_BATCH'){
            if(!ev.payload.rows1)throw Error('Compact observer received an unexpected format');
            if(ev.payload.rows1){
              const rows=ev.payload.rows1;
              ev.payload.members=rows.map(([userId,membershipId,position,seq,movementVersion,seatVersion,seatId])=>
                ({userId,membershipId,position,seq,movementVersion,seatVersion,seatId}));
              if(rows.length>(bytes.sample?.members||0))bytes.sample={members:rows.length,rowsBytes:Buffer.byteLength(JSON.stringify({rows1:rows})),objectBytes:Buffer.byteLength(JSON.stringify({members:ev.payload.members}))};
            }
            totals.batches++;
            for(const tracked of ev.payload.members){
              const subject=room.people.find(m=>m.user===tracked.userId);
              if(!subject)continue;
              if(subject.position&&activeMeasure&&Math.hypot(tracked.position[0]-subject.position[0],tracked.position[2]-subject.position[2])>.02){
                moves.add(subject.user);if(initialPhase==='all-moving')maxMovers.add(subject.user);
              }
              subject.position=tracked.position;
            }
            if(p.lastBatch&&activeMeasure)measure('ws.batchInterval',now-p.lastBatch);
            p.lastBatch=now;p.lastPopulation=ev.payload.members.length;
            if(!p.ready){p.ready=true;p.closed=false;clearTimeout(timer);resolve();}
            if(activeMeasure){
              measure('ws.emitToDelivery',now-Date.parse(ev.serverTime));
              if(p.i===1)for(const m of ev.payload.members){const wanted=seatPending.get(m.userId);
                if(wanted&&m.seatId===wanted.seat){measure('seat.requestToPeerBatch',now-wanted.time);totals.seatReceived++;seatPending.delete(m.userId);}}
            }
          }else if(ev.type==='SEAT_CHANGED'&&activeMeasure&&p.i===1){
            const m=ev.payload.member, wanted=seatEventPending.get(m.userId);
            if(wanted&&wanted.seat===m.seatId){
              const publishedMs=Date.parse(ev.serverTime);
              measure('seat.requestToPeerEvent',now-wanted.time);
              measure('seat.commitToPeer',now-ev.payload.committedMs);
              measure('seat.requestToCommit',ev.payload.committedMs-wanted.time);
              measure('seat.commitToPublish',publishedMs-ev.payload.committedMs);
              measure('seat.publishToPeer',now-publishedMs);
              log({phase:'seat-event',room:room.slug,occupied:m.seatId!==null,roomVersion:ev.roomVersion,
                requestToPeerMs:now-wanted.time,commitToPeerMs:now-ev.payload.committedMs,
                requestToCommitMs:ev.payload.committedMs-wanted.time,commitToPublishMs:publishedMs-ev.payload.committedMs,publishToPeerMs:now-publishedMs});
              seatEventPending.delete(m.userId);
            }
          }else if(ev.type==='CHAT'&&activeMeasure&&ev.payload.userId!==p.user){
            const parts=String(ev.payload.text).split('|');
            if(parts[0]==='load'&&parts.length===3){totals.chatReceived++;measure('chat.sendToPeer',now-Number(parts[1]));measure('chat.emitToPeer',now-Date.parse(ev.serverTime));chatSeen.add(parts[2]);}
          }
        }catch(err){noteError('frame',err.message);}
      }
    };
  });
}
async function parallel(items,limit,fn){
  let next=0,firstError;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(next<items.length&&!firstError){const i=next++;try{await fn(items[i],i);}catch(error){firstError=error;}}
  }));
  if(firstError)throw firstError;
}
async function memSample(){
  try{
    const result=await run(process.env.ZKM_LOAD_PYTHON||'py',[path.join(root,'tests/load/windows-sampler.py'),...processIds.map(String)],{timeout:45000,windowsHide:true});
    const sample={elapsedSeconds:started?Math.round((Date.now()-started)/1000):0,...JSON.parse(result.stdout),driverRss:process.memoryUsage().rss};
    memory.push(sample);log({kind:'memory',...sample});
  }catch(e){noteError('memory-sample',e.message);}
}
async function snapshots(){
  await Promise.all(rooms.map(async room=>{
    const p=room.people[1];if(!p)return;
    const snap=await request(p,'GET','/rooms/'+room.id+'/snapshot',undefined,'snapshot');
    if(gpu&&room.slug===displaySlug){
      if(snap.members.length===30)displayObserved=true;
      if(displayObserved&&snap.members.length===29)displayLeft=true;
    }
    if(snap.members.length!==room.n&&!(gpu&&snap.members.length===30))noteError('snapshot-population',room.slug+' '+snap.members.length);
    await request(p,'GET','/spaces/'+room.slug,undefined,'detail');
  }));
}
function chat(){for(const room of rooms){const p=room.people[1];if(p?.ready&&!p.closed){
  frame(p,'chat',{...command(p),text:'load|'+Date.now()+'|'+randomUUID()});totals.chatSent++;
}}}
async function seatProbe(p){
  // The test subject physically follows the same Blender approach that UI uses.
  const rec=p.room.layout.seats[0];p.probe={path:rec.approachPath.map(a=>[...a]),index:0};
  const deadline=Date.now()+65000;
  while(p.probe.index<p.probe.path.length&&Date.now()<deadline&&!ending)await delay(100);
  if(ending)return;
  if(p.probe.index<p.probe.path.length)throw Error('Seat approach timed out');
  const endpoint='/rooms/'+p.room.id+'/seat';
  const ctrl={...command(p),assetVersion:p.member.assetVersion,expectedVersion:p.member.version};
  seatPending.set(p.user,{seat:rec.seatId,time:Date.now()});
  seatEventPending.set(p.user,seatPending.get(p.user));
  p.member=await request(p,'PUT',endpoint,{...ctrl,seatId:rec.seatId},'sit');
  await delay(2000);
  seatPending.set(p.user,{seat:null,time:Date.now()});
  seatEventPending.set(p.user,seatPending.get(p.user));
  p.member=await request(p,'DELETE',endpoint,{...ctrl,expectedVersion:p.member.version},'stand');
  p.probe=null;
}
function tick(elapsed){
  const time=performance.now();
  if(lastDriverTick)measure('driver.inputTickInterval',time-lastDriverTick);
  lastDriverTick=time;
  const all=small||gpu||((elapsed>=300000&&elapsed<360000)||(elapsed>=1440000&&elapsed<1500000));
  initialPhase=all?'all-moving':'mixed';if(all)maxPhaseTicks++;else normalTicks++;
  for(const p of people){
    if(!p.ready||p.closed)continue;
    if(p.ws.bufferedAmount>4096){totals.backpressuredMove++;continue;}
    let dx=0,dz=0;
    if(p.probe){
      const goal=p.probe.path[p.probe.index];
      if(goal){const x=goal[0]-p.position[0],z=goal[2]-p.position[2],d=Math.hypot(x,z);
        if(d<.27)p.probe.index++;else{dx=x/Math.max(.53,d);dz=z/Math.max(.53,d);}}
    }else if(all||p.i%5===0){
      // Oscillate within the left aisle. Confirm actual displacement from received snapshots.
      const base=p.room.layout.spawn[2];const goal=base-(Math.floor(elapsed/2200)%2===0?4.1:.3);
      const dzDelta=goal-p.position[2];dz=Math.max(-1,Math.min(1,dzDelta/.44));
    }else if(p.i%5!==0&&elapsed%2200>=110){continue;}
    frame(p,'move',{...command(p),seq:++p.seq,dx,dz});totals.moveSent++;
  }
}
const environment={node:process.version,os:os.type()+' '+os.release(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,hostMemoryBytes:os.totalmem(),network:'127.0.0.1 loopback; no WAN, TLS or proxy',driver:'Node ws 8.23.1 STOMP 1.2, permessage-deflate disabled, all receive packets, 1 observer/room decodes all actor positions',springJvm:check?'Studio check process (flags not sampled)':'-Xms128m -Xmx768m -XX:ActiveProcessorCount=4',
  jarSha256:createHash('sha256').update(fs.readFileSync(path.join(storage,'studio-api.jar'))).digest('hex'),serverPort,mysqlPort,db:'MySQL 8.4.13 dedicated data directory',fps:'Separate browser measurement required'};
let stopReason=null,heldSeconds=0,endedAt=null,overflowVerified=false;
try{
  await memSample();
  const guard=()=>{
    if(check && os.freemem()<1024**3)throw Error('Stopped to protect Windows: available RAM below 1 GiB');
    const last=memory.at(-1);
    if(!last || !Number.isFinite(last.commitHeadroomMiB) || last.commitHeadroomMiB<2048)
      throw Error('Missing Windows memory sample or commit headroom below 2 GiB');
  };
  guard();
  const guest=tempPerson();let list=await request(guest,'GET','/spaces',undefined,'catalog');
  if(gpu){
    const waitUntil=Date.now()+180000;
    while(list.find(s=>s.slug===displaySlug)?.occupancy===0&&Date.now()<waitUntil){
      await delay(1200);list=await request(guest,'GET','/spaces',undefined,'displayClient');
    }
    if(list.find(s=>s.slug===displaySlug)?.occupancy!==1)throw Error('GPU run requires the real display client to enter first');
  }
  for(const [i,slug] of slugs.entries()){
    const space=list.find(s=>s.slug===slug);
    const hasDisplayClient=gpu&&slug===displaySlug&&space?.occupancy===1;
    if(!space?.ready||(space.occupancy!==0&&!hasDisplayClient))throw Error('Unexpected initial room occupancy '+slug+': '+JSON.stringify([space?.ready,space?.occupancy]));
    const l=JSON.parse(fs.readFileSync(path.join(root,'client/public/models',slug+'.json'),'utf8'));
    rooms.push({id:space.roomId,slug,n:distribution[i],people:[],layout:l});
  }
  // Finish password hashing before opening the 100 live room sessions.
  const slots=[];
  for(let i=0;i<Math.max(...distribution);i++){
    for(const room of rooms)if(i<room.n)slots.push({room,i});
  }
  await parallel(slots,signupConcurrency,async({room,i},index)=>{
    guard();
    await register(room,i);
    if((index+1)%10===0||index===slots.length-1)log({phase:'accounts-created',count:index+1});
    await delay(signupSpacingMs);
  });
  let connectedCount=0;
  await parallel(people,entryConcurrency,async p=>{
    guard();
    await enter(p);connectedCount++;
    if(connectedCount%10===0||connectedCount===people.length)log({phase:'ramp',connected:connectedCount});
  });
  if(!small&&!gpu){
    const overflow=tempPerson(),label=randomUUID().slice(0,16);
    overflow.csrf=(await request(overflow,'GET','/auth/csrf',undefined,'csrf')).token;
    await request(overflow,'POST','/auth/signup',{email:'cap-'+label+'@test.invalid',password:randomUUID(),nickname:'X'+label},'signup');
    overflow.csrf=(await request(overflow,'GET','/auth/csrf',undefined,'csrf')).token;
    const denial=await request(overflow,'POST','/rooms/'+rooms[0].id+'/join',{tabId:overflow.tab,transitionIntent:'ENTER_ONLY'},'overflow-expected',409);
    overflowVerified=denial.code==='ROOM_FULL';if(!overflowVerified)throw Error('Unexpected overflow response '+denial.code);
  }
  started=Date.now();activeMeasure=true;log({phase:'hold-start',distribution});await snapshots();
  const timers=[];let snapshotBusy=false,probeRound=0;
  eventLoopDelay.enable();
  timers.push(setInterval(()=>{
    log({kind:'driver-event-loop',elapsed:Math.round((Date.now()-started)/1000),
      p95Ms:Math.round(eventLoopDelay.percentile(95)/1e6),maxMs:Math.round(eventLoopDelay.max/1e6)});
    eventLoopDelay.reset();
  },30000));
  timers.push(setInterval(()=>{try{tick(Date.now()-started);}catch(e){noteError('tick',e.message);}},100));
  timers.push(setInterval(chat,6000));
  timers.push(setInterval(async()=>{if(snapshotBusy)return;snapshotBusy=true;try{await snapshots();}catch{}finally{snapshotBusy=false;}},7000));
  timers.push(setInterval(()=>void memSample(),60000));
  try{
    while(Date.now()-started<duration*1000){
      guard();
      await delay(Math.min(5000,Math.max(1,duration*1000-(Date.now()-started))));
      const now=Date.now();heldSeconds=(now-started)/1000;
      const live=people.filter(p=>p.ready&&!p.closed).length;
      const fresh=people.filter(p=>p.ready&&!p.closed&&now-p.lastBatch<3500).length;
      minConnected=Math.min(minConnected,live);maxActive=Math.max(maxActive,live);minFour=Math.min(minFour,fresh);
      if(Math.floor(heldSeconds/30)>Math.floor((heldSeconds-5)/30)||heldSeconds>=duration){
        log({phase:initialPhase,heldSeconds,connected:live,fresh,moveSent:totals.moveSent,batches:totals.batches,errors:{...errorsByCode},incomingMiB:Math.round(bytes.incoming/1048576)});
      }
      const probeAt=seatDiagnostic?12+probeRound*35:200+probeRound*315;
      if((!small||seatDiagnostic)&&!gpu&&probeRound<probeRounds&&heldSeconds>=probeAt){
        const participant=small?0:probeRound*2;
        probeRound++;
        for(const r of rooms)void seatProbe(r.people[participant]).catch(e=>{noteError('seatProbe',e.message);r.people[participant].probe=null;});
      }
      if(fresh<people.length*.9){staleSamples++;if(!staleSince)staleSince=now;}
      else staleSince=0;
      const pressure=memory.length>=2&&memory.slice(-2).every(s=>s.freeMiB<384);
      if(pressure||(staleSince&&now-staleSince>300000&&fresh===0))throw Error('Sustained host memory pressure or complete loss of broadcast for five minutes: live='+live+' fresh='+fresh+' memoryPressure='+pressure);
      if(gpu&&displayLeft)break;
    }
    await snapshots();
  }finally{eventLoopDelay.disable();for(const t of timers)clearInterval(t);}
}catch(e){stopReason=e.message;log({phase:'stopped',reason:stopReason});}
finally{
  endedAt=new Date().toISOString();activeMeasure=false;ending=true;
  await parallel(people,5,async p=>{
    if(p.member)try{await request(p,'POST','/rooms/'+p.room.id+'/leave',{...command(p),expectedVersion:p.member.version},'leave');}catch{}
    if(p.ws?.readyState===1)p.ws.close(1000,'test complete');
  });
  await memSample();
}
const post=await request(tempPerson(),'GET','/spaces',undefined,'after').catch(()=>[]);
const hist=Object.fromEntries([...latencies].map(([k,v])=>[k,v.result()]));
const result={environment,setup:{setupTimeoutMs,steadyTimeoutMs,signupConcurrency,entryConcurrency,signupSpacingMs},durationTargetSeconds:duration,small,gpuSupport:gpu,distribution,staleSamples,holdStartedAt:started?new Date(started).toISOString():null,holdEndedAt:endedAt,heldSeconds,
  minConnected:Number.isFinite(minConnected)?minConnected:null,minFresh:Number.isFinite(minFour)?minFour:null,maxConnected:maxActive,
  allMovingIntervalsSeconds:small||gpu?[[0,duration]]:[[300,360],[1440,1500]],allMovingTicks:maxPhaseTicks,mixedTicks:normalTicks,
  physicallyMovedDuringMax:maxMovers.size,physicallyMoved:moves.size,uniqueChatEventsAtPeers:chatSeen.size,overflowVerified,
  totals,bytes,latencies:hist,errorsByCode,errors,stopReason,memory,roomAssetHashes:Object.fromEntries(rooms.map(r=>[r.slug,r.layout.sha256])),
  occupantsAfterCleanup:post.map(s=>({slug:s.slug,n:s.occupancy})),
  notes:['emitToPeer starts at server serialization; sendToPeer includes upstream, validation, persistence and downstream.','seat.requestToPeerBatch includes both HTTP request travel and next observed peer occupancy snapshot.','HTTP p95 in milliseconds incl. body; 1ms bins capped at 120000.','RAM values are process working set and private bytes, not proofs of leak absence.']};
fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify({dir,heldSeconds,stopReason,errorsByCode,totals,minConnected:result.minConnected,physicallyMoved:moves.size}));
process.exitCode=stopReason?1:0;
