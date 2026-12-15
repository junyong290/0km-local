import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { cabinWalk, seatPose } from '../../client/src/cabinWalk.ts'
import { jumpFrame, stridePose } from '../../client/src/stridePose.ts'
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { AnimationMixer, Vector3 } from '../../client/node_modules/three/build/three.module.js'

const read=name=>readFileSync(new URL('../../client/public/models/'+name,import.meta.url))
const layout=JSON.parse(read('aircraft-cabin-studio.json'))
const seat=id=>layout.seats.find(s=>s.seatId===id)
function frame(w,seconds,dir=0,run=false){
  for(let i=0;i<Math.round(seconds*60);i++)w.tick(1/60,dir,0,run)
}
function player(id,x,z,yaw){
  const w=cabinWalk(seat(id),layout.aisle)
  assert.ok(w.resume({x,z,yaw,motion:'idle',sit:0}))
  return w
}
test('GLB seat anchors, distance indices and swept aisle envelopes match the booking manifest',()=>{
  const file=read('aircraft-cabin-studio.glb')
  assert.equal(createHash('sha256').update(file).digest('hex'),layout.sha256)
  assert.equal(read('cabin-distance.bin').subarray(0,32).toString('hex'),layout.sha256)
  const g=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)))
  const byName=n=>g.nodes.find(x=>x.name===n)
  const widths={}
  for(const s of layout.seats){
    const row=byName(s.seatNode)
    assert.ok(Math.abs(row.translation[0]-s.camera[0])<.00001)
    assert.ok(Math.abs(row.translation[2]-s.windowZ)<.00001)
    for(const part of [row,...row.children.map(idx=>g.nodes[idx])]){
      for(const p of g.meshes[part.mesh].primitives){
        const bounds=g.accessors[p.attributes.POSITION]
        const clearance=Math.min(...[bounds.min[0],bounds.max[0]].map(x=>Math.abs(row.translation[0]+x)))
        widths[s.cabinClass]=Math.min(widths[s.cabinClass]??10,2*clearance)
        assert.ok(clearance>layout.aisle.halfWidth+.36)
        assert.ok(clearance>layout.aisle.cameraHalfWidth+.07)
      }
    }
  }
  assert.equal(layout.seats.length,72)
  assert.equal(new Set(layout.seats.map(s=>s.seatId)).size,72)
  assert.ok(Math.abs(byName('WalkerBounds').scale[0]-layout.aisle.halfWidth)<1e-6)
  console.log('Seat assembly widths (m)',widths)
})
test('two passengers yield and pass even when starting in the same lane, without a speed boost',()=>{
  for(const run of [false,true])for(const fps of [24,60,120]){
    const a=player('04C',-.4,-2,Math.PI), b=player('09C',-.4,2,0)
    const pair=[a,b]
    let others,nearest=10
    for(let i=0;i<fps*3.3;i++){
      if(i%Math.round(.12*fps)===0)others=pair.map((w,k)=>({...w.pose,seat:k?'09C':'04C'}))
      for(const [k,w] of pair.entries()){
        const {x,z}=w.pose
        w.tick(1/fps,1,0,run,[others[1-k]])
        assert.ok(Math.hypot(x-w.pose.x,z-w.pose.z)*fps<=2.041)
      }
      nearest=Math.min(nearest,Math.hypot(a.pose.x-b.pose.x,a.pose.z-b.pose.z))
    }
    assert.ok(a.pose.z>b.pose.z)
    assert.ok(nearest>.72,run+' '+fps+' '+nearest)
    for(const [k,w] of pair.entries()){
      w.returnHome()
      frame(w,14)
      assert.deepEqual(w.pose,seatPose(seat(k?'09C':'04C')))
    }
  }
})
test('1.7× run, no double jump, impact recovery, blur, seat and boundaries',()=>{
  const w=player('07C',0,4,0)
  frame(w,1,1)
  const z=w.pose.z
  frame(w,1,1)
  assert.ok(Math.abs(z-w.pose.z-1.2)<.001)
  frame(w,1,1,true)
  const r=w.pose.z
  frame(w,1,1,true)
  assert.ok(Math.abs(r-w.pose.z-2.04)<.001)
  w.jump();frame(w,.3)
  assert.ok(Math.abs(jumpFrame(.30,.225).height-.225)<1e-7)
  assert.ok(jumpFrame(.04,.225).bend>.95)
  assert.ok(jumpFrame(.59,.225).bend>.95)
  w.jump();frame(w,.4)
  assert.equal(w.pose.jump,undefined)
  w.stop()
  const at=w.pose.z
  frame(w,1)
  assert.equal(w.pose.z,at)
  frame(w,15,1,true)
  assert.equal(w.pose.z,layout.aisle.minZ)
  w.returnHome();frame(w,15);w.jump()
  assert.deepEqual(w.pose,seatPose(seat('07C')))
})
test('real GLB stride layer bends knees and arms, lifts the pelvis and resets without drift',async()=>{
  const b=read('atelier/boy.glb')
  const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(animations.find(a=>a.name==='CabinWalk')).play()
  mixer.setTime(0)
  const motion=stridePose(scene)
  const point=name=>scene.getObjectByName(name).getWorldPosition(new Vector3())
  const hip=point('Hip'), hand=point('HandL'), foot=point('FootL')
  motion.apply(1,0,-1,.22)
  assert.ok(hand.distanceTo(point('HandL'))>.03)
  assert.ok(foot.distanceTo(point('FootL'))>.02)
  motion.reset()
  for(let i=0;i<60;i++){
    motion.apply(0,0,.30,.22)
    assert.ok(Math.abs(point('Hip').y-hip.y-.22)<1e-6)
    motion.reset()
  }
  assert.ok(point('HandL').distanceTo(hand)<1e-6)
  assert.ok(point('FootL').distanceTo(foot)<1e-6)
})
