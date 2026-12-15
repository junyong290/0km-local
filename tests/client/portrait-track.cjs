// Synthetic coordinates and mocked resource boundaries only. No camera or remote I/O.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('../../client/node_modules/typescript')
const code=ts.transpileModule(fs.readFileSync(require.resolve('../../client/src/portraitTrack.ts'),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}
}).outputText.replace('import.meta.url',JSON.stringify(require('node:url').pathToFileURL(__filename).href))
const pt=(x,y,z=0)=>({x:x/1440,y:y/960,z:z/1440})
function features(x=640,y=400,angle=0){
  const roll=(dx,dy)=>pt(x+dx*Math.cos(angle)-dy*Math.sin(angle),y+dx*Math.sin(angle)+dy*Math.cos(angle))
  return {
    eyes:[roll(-85,0),roll(-40,0),roll(40,0),roll(85,0)],
    cheeks:[roll(-135,60),roll(135,60)],nose:roll(0,80),chin:roll(0,200),
    shoulders:[roll(235,250),roll(-235,250)],blink:0,smile:0,mouth:0
  }
}
const near=(a,b)=>assert(Math.abs(a-b)<.00001)
async function verify(){
  const {portraitPose,smoothPortrait,startPortrait}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
  const base=portraitPose(features())
  near(base.x,640);near(base.y,400);near(base.width,270)
  near(base.angle,0);near(base.shoulder,0);near(base.pitch,0);near(base.yaw,0)
  near(base.shoulders[0].x,405);near(base.shoulders[1].x,875)
  near(base.shoulders[0].y,650);near(base.bodyYaw,0)
  const turn=features()
  turn.worldShoulders=[{x:.16,y:0,z:.12},{x:-.16,y:0,z:-.12}]
  near(portraitPose(turn).bodyYaw,Math.atan2(.24,.32))
  turn.worldShoulders[0].z=-.22
  assert(portraitPose(turn).bodyYaw<0)
  turn.bodyNose=pt(1180,440)
  assert.equal(portraitPose(turn).shoulders,undefined)

  // Independent head direction, expressions, mirrored x and jaw movement.
  for(const [yaw,pitch] of [[.44,-.24],[-.54,.16],[0,0]]){
    const head=features(710,370)
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cx=Math.cos(pitch),sx=Math.sin(pitch)
    head.matrix=[cy,0,-sy,0, sy*sx,cx,cy*sx,0, sy*cx,-sx,cy*cx,0, 1,2,-32,1]
    head.chin=pt(710,655)
    head.mouth=.83
    const rotated=portraitPose(head)
    near(rotated.yaw,yaw);near(rotated.pitch,pitch);near(rotated.mouth,.83)
    near(rotated.shoulder,0);near(rotated.bodyYaw,0)
    head.matrix[2]=NaN
    near(portraitPose(head).yaw,0)
  }
  const tilted=portraitPose(features(900,300,.27))
  near(tilted.x,900);near(tilted.y,300);near(tilted.width,270)
  near(tilted.angle,.27);near(tilted.shoulder,.27);near(tilted.yaw,0);near(tilted.pitch,0)
  const right=features()
  right.nose=pt(668,510)
  right.eyes[3].z=.05
  right.shoulders[0].y+=.06
  right.blink=.86;right.smile=.68;right.mouth=1.1
  const pose=portraitPose(right)
  assert(pose.yaw>0&&pose.pitch>0&&pose.shoulder>0)
  near(pose.blink,.86);near(pose.smile,.68);near(pose.mouth,1)
  right.shoulders[0].visibility=.1
  near(portraitPose(right).shoulder,0)
  assert.equal(portraitPose(right).shoulders,undefined)
  assert.equal(portraitPose({...right,nose:pt(0,NaN)}),undefined)
  const mix=smoothPortrait(base,pose,60)
  assert(mix.yaw>0&&mix.yaw<pose.yaw)
  assert(mix.blink/pose.blink>mix.yaw/pose.yaw)
  assert.equal(smoothPortrait(base,pose,400),pose)

  // Compare deterministic samples at identical cadence with the previous
  // fixed 68 ms filter. This measures math only, not camera or inference FPS.
  const motion=Array.from({length:60},(_,i)=>640+i*12)
  const resting=Array.from({length:60},(_,i)=>640+(i%2===0?2:-2))
  function error(points,fixed){
    let old=base,loss=0
    for(const x of points){
      const now=portraitPose(features(x,400))
      old=fixed ? {...now,x:old.x+(now.x-old.x)*(1-Math.exp(-40/68))} : smoothPortrait(old,now,40)
      loss+=Math.abs(old.x-(points===motion?x:640))
    }
    return loss/points.length
  }
  for(const [name,points] of [['motion',motion],['rest',resting]]){
    const before=error(points,true),after=error(points,false)
    assert(after<before)
    console.log('Synthetic 40 ms '+name+' mean error '+before.toFixed(2)+' -> '+after.toFixed(2)+' px')
  }

  let runner,removed=false,images=0,closed=0,crashes=0
  const worker=class {
    constructor(){runner=this}
    terminate(){removed=true}
    postMessage({image}){image.close()}
  }
  const canvas={getContext:()=>({drawImage(){},clearRect(){}})}
  global.document={createElement:()=>canvas}
  global.window={createImageBitmap:true,OffscreenCanvas:true,setTimeout}
  global.Worker=worker
  global.createImageBitmap=async()=>{images++;return {close(){closed++}}}
  if(!global.navigator)global.navigator={hardwareConcurrency:4}
  const events=[]
  const start=()=>startPortrait(value=>events.push(value),()=>crashes++)
  const session=start()
  runner.onmessage({data:{ready:true}})
  const time=performance.now()
  session.sample({},time)
  session.sample({},time+150)
  await Promise.resolve()
  assert.equal(images,1) // only one in flight
  const sparse=features()
  const {shoulders}=sparse
  delete sparse.shoulders
  runner.onmessage({data:{face:sparse,time,pendingBody:true}})
  near(events[0].x,640)
  near(events[0].time,time)
  assert.equal(events[0].shoulders,undefined)
  session.sample({},time+130)
  await Promise.resolve()
  assert.equal(images,1) // pending pose still owns the bitmap
  runner.onmessage({data:{time,body:{shoulders}}})
  near(events[1].shoulders[0].x,405)
  near(events[1].time,time)
  // Results are immutable once published. No face-only double counts or
  // overwrites from an old body sample.
  assert.equal(events[0].shoulders,undefined)
  session.sample({},time+110)
  await Promise.resolve()
  runner.onmessage({data:{time,body:{shoulders}}})
  assert.equal(events.length,2)
  runner.onmessage({data:{face:sparse,time:time+110}})
  near(events[2].shoulders[1].x,875)
  near(events[2].time,time+110)
  session.sample({},time+1000)
  assert.equal(events[3],undefined)
  session.stop()
  await Promise.resolve()
  assert(removed)
  assert.equal(images,closed)
  assert.equal(canvas.width,0)
  runner.onmessage({data:{face:features(),time}})
  assert.equal(events.length,4)
  removed=false
  const broken=start()
  runner.onmessage({data:{failed:true}})
  broken.stop()
  assert(removed)
  assert.equal(crashes,1)
  console.log('PASS portrait coordinates, expressions, shoulders, latency, loss and cleanup')
}
verify().catch(e=>{console.error(e.message);process.exitCode=1})
