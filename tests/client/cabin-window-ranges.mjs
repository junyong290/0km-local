// node --experimental-strip-types tests/client/cabin-window-ranges.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from '../../client/node_modules/three/build/three.module.js'
import { windowRanges } from '../../client/src/windowRanges.ts'

const root=new T.Group()
const base=new URL('../../client/public/models/aircraft-cabin-studio.glb',import.meta.url)
const data=readFileSync(base)
const end=20+data.readUInt32LE(12)
const gltf=JSON.parse(data.toString('utf8',20,end))
const layout=JSON.parse(readFileSync(new URL('aircraft-cabin-studio.json',base)))
function attribute(i,size){
  const a=gltf.accessors[i],v=gltf.bufferViews[a.bufferView]
  const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType]
  assert(!v.byteStride||v.byteStride===Type.BYTES_PER_ELEMENT*size)
  return new T.BufferAttribute(new Type(data.buffer,data.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),size*a.count),size)
}
const originals=[]
for(const n of gltf.nodes){
  if(!['CabinWindowReveals','Daylight • moulded window liners'].includes(n.name))continue
  const group=new T.Group()
  group.name=T.PropertyBinding.sanitizeNodeName(n.name)
  root.add(group)
  for(const p of gltf.meshes[n.mesh].primitives){
    const g=new T.BufferGeometry().setIndex(attribute(p.indices,1)).setAttribute('position',attribute(p.attributes.POSITION,3))
    const transparent=gltf.materials[p.material].alphaMode==='BLEND'
    originals.push({g,transparent,index:g.index})
    group.add(new T.Mesh(g,new T.MeshBasicMaterial({transparent})))
  }
}
assert.equal(originals.length,5)
root.updateMatrixWorld(true)
const prepare=windowRanges(root)
function faces(index){
  const keys=[]
  for(let i=0;i<index.count;i+=3)keys.push(index.getX(i)+','+index.getX(i+1)+','+index.getX(i+2))
  return keys.sort()
}
for(const {g,index,transparent} of originals){
  if(transparent)assert.equal(g.index,index)
  else assert.deepEqual(faces(g.index),faces(index))
}
const camera=new T.PerspectiveCamera(65,1216/665,.018,800)
const pt=new T.Vector3(),box=new T.Box3()
for(const seat of ['01A','03A','08A','08F']){
  camera.position.fromArray(layout.seats.find(s=>s.seatId===seat).camera)
  for(const yaw of [0,-Math.sign(camera.position.x)*1.43]){
    camera.rotation.set(-.055,yaw,0,'YXZ')
    camera.updateMatrixWorld()
    const vp=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
    const frustum=new T.Frustum().setFromProjectionMatrix(vp)
    prepare(vp)
    let drawn=0,total=0
    for(const {g,transparent} of originals){
      if(transparent){assert.equal(g.drawRange.count,Infinity);continue}
      const {start,count}=g.drawRange
      drawn+=count/3;total+=g.index.count/3
      for(let i=0;i<g.index.count;i+=3){
        if(i>=start&&i<start+count)continue
        box.makeEmpty()
        for(let k=0;k<3;k++)box.expandByPoint(pt.fromBufferAttribute(g.attributes.position,g.index.getX(i+k)))
        assert(!frustum.intersectsBox(box),'A visible triangle was dropped')
      }
    }
    if(yaw)assert(drawn<total*.5)
    console.log(seat,yaw?'window':'forward',drawn,'of',total,'opaque window triangles')
  }
}
