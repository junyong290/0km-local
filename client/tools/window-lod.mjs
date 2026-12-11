// Run from the client directory after a Blender export. Only distant views
// use this optional index stream. All original vertex attributes stay shared.
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {MeshoptSimplifier as simplify} from 'meshoptimizer'
await simplify.ready
simplify.useExperimentalFeatures=true
const b=fs.readFileSync('public/models/aircraft-cabin-studio.glb')
const size=b.readUInt32LE(12),doc=JSON.parse(b.toString('utf8',20,20+size)),base=28+size
function read(id){
 const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],T=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType]
 if(v.byteStride)throw Error('Expected packed Blender accessor')
 return new T(b.buffer,b.byteOffset+base+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
}
const chunks=[],seen=new Set()
for(const mesh of doc.meshes)for(const p of mesh.primitives){
 if(!/continuous high-resolution liners|continuous pressure-window reveals/.test(mesh.name))continue
 const pos=read(p.attributes.POSITION),idx=read(p.indices)
 if(idx.length<12000||doc.materials[p.material].alphaMode==='BLEND')continue
 const key=pos.length/3+':'+idx.length
 if(seen.has(key))throw Error('ambiguous primitive')
 seen.add(key)
 const scale=simplify.getScale(pos,3)
 const normals=read(p.attributes.NORMAL)
 const [small,error]=simplify.simplifyWithAttributes(new Uint32Array(idx),pos,3,normals,3,[.002,.002,.002],null,Math.floor(idx.length*.30/3)*3,.002/scale,['LockBorder'])
 console.log(mesh.name,key,idx.length/3,small.length/3,'error mm',error*scale*1000)
 if(small.length>=idx.length*.95)continue
 chunks.push(Buffer.from(new Uint32Array([pos.length/3,idx.length,small.length,...small]).buffer))
}
if(!chunks.length)throw Error('No suitable detail levels')
const sha=createHash('sha256').update(b).digest()
fs.writeFileSync('public/models/cabin-distance.bin',Buffer.concat([sha,...chunks]))
