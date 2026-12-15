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
  const rightClosed=palm(true).map((p,i,a)=>i===4?{...a[8]}:p)
  const open=[l,r], left=[closed,r], right=[l,rightClosed], both=[closed,rightClosed]
  const size=Math.hypot((l[5].x-l[0].x)*W,(l[5].y-l[0].y)*H)
  const gap=(n,z=0)=>l.map((p,i)=>i===4?{x:l[8].x+n*size/W,y:l[8].y,z:z*size/W}:{...p,z:0})
  const scale=(h,s)=>h.map(p=>({x:.5+(p.x-.5)*s,y:.5+(p.y-.5)*s}))
  function sequence(){
    let t=-35, shots=0
    const tracker=new FrameTracker()
    function tick(hands=open,delta=35){
      const shot=tracker.update(hands,t+=delta)
      if(shot)shots++
      return shot
    }
    function prepare(hands=open){
      for(let i=0;i<5;i++)assert.equal(tick(hands),false)
      assert.ok(tracker.ready && tracker.valid)
    }
    return {tick,tracker,prepare,count:()=>shots}
  }

  // Left/right, simultaneous and reversed result order. Holding a pinch
  // cannot create a second shot even if the camera stays on.
  for(const factor of [.48,1,1.65]){
    for(const pinch of [left,right,both]){
      const s=sequence()
      const hands=pinch.map(h=>scale(h,factor))
      s.prepare(open.map(h=>scale(h,factor)))
      const composition={...s.tracker.frame}
      assert.equal(s.tick(hands),false)
      assert.equal(s.tracker.valid,false)
      assert.equal(s.tick([...hands].reverse()),true)
      assert.deepEqual(s.tracker.frame,composition,'closed geometry must not replace valid frame')
      for(let n=0;n<10;n++)s.tick(hands)
      assert.equal(s.count(),1)
      assert.equal(s.tracker.ready,false)
      // Retake. A held pinch stays disarmed even after a complete reset.
      s.tracker.clear()
      for(let n=0;n<12;n++)s.tick(hands)
      assert.equal(s.count(),1)
      s.prepare(open.map(h=>scale(h,factor)))
      s.tick(hands)
      s.tick(hands)
      assert.equal(s.count(),2)
    }
  }
  {
    const {tick,tracker,prepare,count}=sequence()
    for(let n=0;n<10;n++)tick(both)
    tick(open);tick(right);tick(right)
    assert.equal(count(),0,'a fleeting open pose does not arm')
    prepare()
    tick(left);tick(right);tick(left);tick(open)
    tick(left);tick([gap(.30),r]);tick([gap(.19),r]);tick(open)
    tick([gap(0,.8),r]);tick([gap(0,.8),r])
    assert.equal(count(),0,'different hands, noise, separated in depth')
    tick(left);tick(left,0);tick(left,8)
    assert.equal(count(),0,'repeated sample and brief recognition glitch')
    tick([gap(.20),r],19)
    assert.equal(count(),1)
    for(const n of [.3,.42,.25,.2,.49,.19,.1])tick([gap(n),r])
    assert.equal(count(),1,'jitter does not rearm')
    assert.equal(tracker.ready,false)
  }
  {
    const {tick,tracker,prepare,count}=sequence()
    for(const missing of [[l],[],[l,l],[l,r.slice(1)],[l,r.map(p=>({...p,x:NaN}))]]){
      prepare()
      tick(left)
      tick(missing)
      assert.equal(tracker.ready,false)
      assert.equal(tracker.valid,false)
      tick(left);tick(left)
      assert.equal(count(),0,'open again after loss')
    }
    prepare()
    tick([])
    assert.ok(tracker.frame,'brief visual hold')
    tick([],360)
    assert.equal(tracker.frame,undefined)
    tick(both);tick(both)
    assert.equal(count(),0)
    prepare()
    tick(left,900);tick(left)
    assert.equal(count(),0,'missing inference samples disarm shutter')
    tracker.adjustLatency(615)
    tracker.adjustLatency(245)
    assert.ok(tracker.tolerance>=800 && tracker.tolerance<1000)
  }
  {
    const {tick,tracker,prepare,count}=sequence()
    prepare()
    const cross=[l.map((p,i)=>i===4?r[8]:p),r]
    for(let n=0;n<4;n++)tick(cross)
    assert.equal(count(),0,'touching the other hand cannot trigger')
    // Several seconds of motion, including opposing Ls and a tilted frame.
    for(let n=0;n<250;n++){
      const a=Math.sin(n/15)*.36
      tick([palm(false,false,a),palm(true,false,a)])
    }
    assert.ok(tracker.frame && tracker.valid && tracker.ready)
    assert.notEqual(tracker.frame.angle,0)
    tick([wideL,wideR]);tick([wideL,wideR])
    assert.equal(count(),0,'open hands never take a timed shot')
  }
  {
    const {tick,tracker,prepare,count}=sequence()
    prepare()
    const squeeze=(f)=>l.map((p,i)=>i===4?{
      x:l[8].x+(p.x-l[8].x)*f,y:l[8].y+(p.y-l[8].y)*f
    }:p)
    tick([squeeze(.92),r])
    assert.equal(tracker.valid,true,'do not freeze a still valid composition')
    const lastGood={...tracker.frame}
    for(const f of [.54,.52,.50,.50]){
      tick([squeeze(f),r],20)
      assert.equal(tracker.valid,false,'do not overwrite the valid candidate with a collapsing frame')
      assert.deepEqual(tracker.frame,lastGood)
    }
    tick(left);tick(left)
    assert.equal(count(),1)
  }
  {
    // Fingers can be bent inward, asymmetric and at different heights.
    const shift=(hand,x,y)=>hand.map(p=>({...p,x:p.x+x/W,y:p.y+y/H}))
    const bent=l.map((p,i)=>i===8?{x:p.x+128/W,y:p.y+115/H}:p)
    const other=shift(r,70,-106)
    const angle=handFrame([bent,other])
    assert.ok(angle && angle.angle<-.16 && angle.w>350)
    const wide=[shift(l,-390,0),shift(r,390,0)]
    assert.ok(handFrame(wide).w>1160)
    for(const a of [-.9,.88]){
      const f=handFrame([palm(false,false,a),palm(true,false,a)])
      assert.ok(Math.abs(f.angle-a)<.001 && Math.abs(f.w-pose.w)<1)
    }
    for(const s of [.29,.45,1,1.54]){
      const f=handFrame(open.map(hand=>scale(hand,s)))
      assert.ok(Math.abs(f.w/s-pose.w)<.01 && Math.abs(f.h/s-pose.h)<.01)
    }
    const {tick,tracker,prepare}=sequence()
    prepare()
    let jitter=0
    for(let i=0;i<24;i++){
      const hands=open.map(hand=>shift(hand,i%2?5:-5,0))
      tick(i%2?hands:hands.reverse())
      jitter=Math.max(jitter,Math.abs(tracker.frame.x-W/2))
      assert.ok(tracker.landmarks[0][0].x<tracker.landmarks[1][0].x)
    }
    assert.ok(jitter<2,'damp alternating low-amplitude motion')
    tick(open.map(hand=>shift(hand,144,0)))
    assert.ok(tracker.frame.x-W/2>110,'follow a rapid sweep in a single update')
    const latest=structuredClone(tracker.landmarks)
    const closing=left.map(hand=>shift(hand,144,0))
    tick(closing)
    assert.ok(tick(closing))
    assert.deepEqual(tracker.landmarks,latest,'mask stays paired with pre-pinch composition')
    tick([])
    assert.deepEqual(tracker.landmarks,latest)
    tick([],400)
    assert.deepEqual(tracker.landmarks,[])
    prepare()
    tracker.clear()
    assert.deepEqual(tracker.landmarks,[])
  }
  console.log('PASS adaptive frame geometry, mask consistency, pinch, loss, retake and composition safety')
}
check().catch(error=>{console.error(error);process.exitCode=1})
