// Verify the packed web library without opening or touching a personal account.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {items,looks,styles}=require('../../client/src/fashion.json')
const wardrobe=require('../../client/public/models/wardrobe.json')
const base='client/public/models/fashion/'
const totals={},geometry=new Map(),positions=new Map()
function asset(p){return (p.slot==='top'?p.id:p.slot+'-'+p.cut)+'.glb'}
function file(s){
 const data=fs.readFileSync(base+s)
 assert(data.length>256,s)
 if(s.endsWith('.webp'))assert.equal(data.toString('ascii',8,12),'WEBP')
 return data
}
for(const [i,l] of looks.entries()){
 assert.equal(l.id,String(Math.floor(i/5)+1).padStart(2,'0')+String(i%5+1))
 assert(styles[l.style])
 file(l.id+'.webp')
 for(const s of ['top','bottom','foot']){
   const p=items[l[s]]
   if(s==='bottom'&&items[l.top].joined){assert.equal(l.bottom,'');continue}
   assert(p&&p.slot===s&&p.styles.includes(l.style),l.id+' '+s)
   assert.equal(wardrobe.slots[s][p.id],p.name)
   assert(/^[0-9a-f]{6}$/.test(p.dye))
   file(p.id+'.webp')
   const name=asset(p)
   if(geometry.has(name))continue
   const b=file(name),length=b.readUInt32LE(12)
   const gltf=JSON.parse(b.subarray(20,20+length))
   assert.equal(gltf.skins[0].joints.length,18,name)
   const hash=crypto.createHash('sha256')
   for(const m of gltf.meshes)for(const {attributes:a} of m.primitives){
     for(const k of ['POSITION','NORMAL','JOINTS_0','WEIGHTS_0','TEXCOORD_0'])assert(Number.isInteger(a[k]),k)
     const v=gltf.bufferViews[gltf.accessors[a.POSITION].bufferView]
     const at=28+length+(v.byteOffset||0)
     hash.update(b.subarray(at,at+v.byteLength))
   }
   const sig=hash.digest('hex')
   if(positions.has(sig))console.log('same geometry',name,positions.get(sig))
   positions.set(sig,name)
   geometry.set(name,b.length)
   totals[s]=(totals[s]||0)+1
 }
}
assert.equal(looks.length,60)
assert.equal(new Set(looks.map(l=>[l.top,l.bottom,l.foot].join('/'))).size,60)
assert.equal(positions.size,geometry.size,'Store recolors as separate item entries sharing one GLB')
assert.deepEqual(new Set(looks.flatMap(l=>[l.top,l.bottom,l.foot]).filter(Boolean)),new Set(Object.keys(items)))
const totalsByStyle=Object.fromEntries(Object.keys(styles).map(k=>[k,looks.filter(l=>l.style===k).length]))
console.log('GLB',totals,geometry.size,'distinct position buffers',positions.size,'by style',totalsByStyle)
const sizes=looks.map(l=>[l.top,l.bottom,l.foot].filter(Boolean).reduce((sum,id)=>sum+geometry.get(asset(items[id])),0))
console.log('GLB bytes',Math.min(...sizes),Math.max(...sizes),[...geometry.values()].reduce((a,b)=>a+b))
