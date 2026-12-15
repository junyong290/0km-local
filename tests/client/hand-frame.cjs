// Geometry and timing regression checks. No camera access or recorded data.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('../../client/node_modules/typescript')
const code = ts.transpileModule(fs.readFileSync(require.resolve('../../client/src/handFrame.ts'), 'utf8'), {
  compilerOptions: {target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext}
}).outputText

async function check() {
  const {W,H,handFrame,FrameTracker} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  function palm(right=false, inverted=false, angle=0) {
    const points = Array.from({length:21}, () => [-300,240])
    points[2] = [-215,155]
    points[3] = [-155,145]
    points[4] = [-82,130]
    for (let i=5; i<=8; i++) points[i] = [-235,60-76*(i-5)]
    return points.map(([dx,dy]) => {
      const x=right?-dx:dx, y=inverted?-dy:dy
      return {x:.5+(x*Math.cos(angle)-y*Math.sin(angle))/W,
              y:.5+(x*Math.sin(angle)+y*Math.cos(angle))/H}
    })
  }
  const l=palm(), r=palm(true)
  const pose=handFrame([l,r])
  assert.ok(pose && pose.w>350 && pose.h>230 && pose.w<470 && pose.h<296)
  assert.ok(Math.abs(pose.x-W/2)<1 && Math.abs(pose.y-H/2)<32)
  assert.deepEqual(handFrame([r,l]),pose)
  assert.ok(handFrame([l,palm(true,true)]))
  const wideL=l.map((p,i)=>i===4?{...p,x:.6}:p)
  const wideR=palm(true,true).map((p,i)=>i===4?{...p,x:.4}:p)
  assert.ok(handFrame([wideL,wideR]))
  const tilted=handFrame([palm(false,false,.36),palm(true,false,.36)])
  assert.ok(Math.abs(tilted.angle-.36)<1e-6 && Math.abs(tilted.w-pose.w)<1)
  assert.equal(handFrame([l]),undefined)
  assert.equal(handFrame([l,l]),undefined)
  assert.equal(handFrame([l,r.map(p=>({...p,x:p.x-.23}))]),undefined)
  assert.equal(handFrame([l,r.map(p=>({...p,x:NaN}))]),undefined)
  // Fingertips can lean inward with the thumbs still opening a wide frame.
  const broad=palm().map((p,i)=>({
    x:p.x-(i===8?110:240)/W, y:p.y
  }))
  const mirrored=broad.map(p=>({x:1-p.x,y:p.y}))
  assert.ok(handFrame([broad,mirrored]))
  const closed=palm().map((p,i,a)=>i===4?{...a[8]}:p)
  assert.equal(handFrame([closed,r]),undefined)
  const tracker=new FrameTracker()
  for(let t=0;t<=3400;t+=100){
    assert.equal(tracker.update(t===900?undefined:pose,t),false)
    if(t%1000===500)assert.equal(tracker.countdown,3-Math.floor(t/1000))
  }
  assert.equal(tracker.update(pose,3500),true)
  assert.equal(tracker.update(tilted,3600),false)
  assert.equal(tracker.countdown,0)
  assert.ok(tracker.frame.angle>0 && tracker.frame.angle<tilted.angle)
  for(let t=3700;t<=4300;t+=100)tracker.update(tilted,t)
  assert.equal(tracker.countdown,3)
  tracker.update(undefined,4400)
  tracker.update(undefined,4500)
  assert.ok(tracker.frame)
  assert.equal(tracker.countdown,0)
  tracker.update(undefined,4700)
  assert.equal(tracker.frame,undefined)
  assert.equal(tracker.update(pose,9000),false)
  tracker.adjustLatency(615)
  tracker.adjustLatency(245)
  assert.ok(tracker.tolerance>=800 && tracker.tolerance<1000)
  tracker.update(pose,9800)
  assert.equal(tracker.countdown,3)
  tracker.update(undefined,10200)
  assert.equal(tracker.frame,undefined)
  console.log('PASS hand-frame geometry, pose loss, countdown and reset')
}
check().catch(error=>{console.error(error);process.exitCode=1})
