// Finish only the two street GLBs. Some UV poles have no unique tangent.
// Preserve Blender's handedness and project the basis onto the smooth normal.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const source='work/street/build/',dest='client/public/models/atelier/'
const socket=JSON.parse(fs.readFileSync(dest+'sockets.json'))
for(const id of ['croc','leopard']){
 const b=fs.readFileSync(source+id+'.glb')
 const end=20+b.readUInt32LE(12),g=JSON.parse(b.subarray(20,end))
 function stream(index,size){
   const a=g.accessors[index],v=g.bufferViews[a.bufferView]
   assert.equal(a.componentType,5126)
   assert(!v.byteStride||v.byteStride===size*4)
   return new Float32Array(b.buffer,b.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*size)
 }
 const done=new Set()
 let changes=0
 for(const mesh of g.meshes)for(const p of mesh.primitives){
   const {TANGENT,NORMAL}=p.attributes
   if(done.has(TANGENT))continue
   done.add(TANGENT)
   const n=stream(NORMAL,3),t=stream(TANGENT,4)
   for(let j=0,k=0;j<n.length;j+=3,k+=4){
     const x=n[j],y=n[j+1],z=n[j+2],dot=x*t[k]+y*t[k+1]+z*t[k+2]
     if(Math.abs(dot)<1e-5)continue
     let a=t[k]-dot*x,b=t[k+1]-dot*y,c=t[k+2]-dot*z
     if(Math.hypot(a,b,c)<1e-5)[a,b,c]=Math.abs(x)<.8?[0,z,-y]:[-y,x,0]
     const norm=Math.hypot(a,b,c)
     assert(norm>0)
     t[k]=a/norm;t[k+1]=b/norm;t[k+2]=c/norm
     changes++
   }
 }
 const meta=JSON.parse(fs.readFileSync(source+id+'.json'))
 meta.sha256=crypto.createHash('sha256').update(b).digest('hex')
 socket[id]=meta
 fs.writeFileSync(source+id+'.json',JSON.stringify(meta,null,2)+'\n')
 fs.writeFileSync(source+id+'.glb',b)
 fs.writeFileSync(dest+id+'.glb',b)
 console.log(id,changes,'tangents corrected')
}
fs.writeFileSync(dest+'sockets.json',JSON.stringify(socket,null,2)+'\n')
