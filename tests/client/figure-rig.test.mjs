import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {walkingInput,slide} from '../../client/src/walk.ts'
const dir=new URL('../../client/public/models/atelier/',import.meta.url)
const rigs=JSON.parse(readFileSync(new URL('sockets.json',dir)))
const catalog=JSON.parse(readFileSync(new URL('../wardrobe.json',dir)))
test('All saved kind IDs retain their rig, fit anchors and study animations',()=>{
  assert.equal(Object.keys(rigs).length,9)
  assert.deepEqual(Object.keys(rigs).sort(),Object.keys(catalog.slots.kind).sort())
  for(const [kind,{height,stride,sha256,sockets}] of Object.entries(rigs)){
    const glb=readFileSync(new URL(kind+'.glb',dir))
    assert.equal(createHash('sha256').update(glb).digest('hex'),sha256)
    const g=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)))
    const root=g.nodes.find(x=>x.name==='Study_rig').extras
    assert.equal(root.character,kind)
    assert.ok(Math.abs(root.height-height)<1e-5&&Math.abs(root.stride-stride)<1e-5)
    assert.equal(g.animations.length,18)
    for(const action of ['Idle','Walk','Turn','CabinWalk','CabinSitDown','SitDown','StandUp','Study','Read','Write','Type']){
      assert.ok(g.animations.some(a=>a.name===action&&a.channels.length>0),kind+' '+action)
    }
    for(const {bone,position} of Object.values(sockets)){
      assert.ok(g.nodes.some(n=>n.name===bone)&&position.every(Number.isFinite))
    }
    assert.equal(sockets.eyeL.position[0],-sockets.eyeR.position[0])
    assert.equal(sockets.eyeL.position[1],sockets.bridge.position[1]-.017)
  }
})
test('A wide figure eases into a shelf, can still walk along it and back away',()=>{
  const l={walkBounds:{minX:-3,maxX:3,minZ:-3,maxZ:3},colliders:[{minX:0,maxX:2,minZ:-2,maxZ:2}]}
  const start=[-.36,0,0]
  const input=(x,z,r)=>walkingInput(start,x,z,l,rigs.hamster.stride,r)
  assert.ok(input(1,0,.537)[0]<input(1,0,.37)[0])
  assert.equal(input(1,1,.537)[1],input(0,1,.537)[1])
  assert.equal(input(-1,0,.537)[0],input(-1,0,.37)[0])
  let p=start
  for(let i=0;i<120;i++){
    const [dx,dz]=walkingInput(p,1,.25,l,rigs.hamster.stride,.537)
    p=slide(p,dx*.04,dz*.04,l)
    assert.ok(p[0]<=-.26)
  }
  assert.ok(p[2]>.5)
})
