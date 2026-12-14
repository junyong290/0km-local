// Rebuild the wearable index after exporting the rigs and Chrome thumbnails.
// This index is for review and tooling. The game reads wardrobe.json directly.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const root = 'client/public/models/atelier/'
const doc = JSON.parse(fs.readFileSync(root+'../wardrobe.json'))
const rigs = JSON.parse(fs.readFileSync(root+'sockets.json'))
const points = {top:['chest','shoulderL','shoulderR'],bottom:['waist','tail'],foot:['footL','footR'],hat:['crown','earL','earR'],bag:['back','shoulderL','shoulderR'],neck:['neck'],eyes:['bridge','eyeL','eyeR','earL','earR'],audio:['earL','earR','head'],pin:['chest']}
const dyes = {top:'color',bottom:'pants',foot:'shoes'}
const items = []
const byKind = {},street={}
const streetParts=['shell','racer','washed','racerArm','washedArm','wideDenim','wideCargo','court']
for(const [kind, rig] of Object.entries(rigs)){
  const file = kind+'.glb'
  const glb = fs.readFileSync(root+file)
  assert.equal(crypto.createHash('sha256').update(glb).digest('hex'),rig.sha256,kind)
  const gltf = JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)))
  byKind[kind] = new Set(gltf.nodes.map(n=>n.extras?.part))
  if(!byKind[kind].has('racer')){
    const file=kind+'.glb'
    const bytes=fs.readFileSync(root+'../street/'+file)
    const kit=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
    const bones=g=>g.skins[0].joints.map(j=>g.nodes[j].name)
    assert.deepEqual(bones(kit),bones(gltf),kind)
    const parts=kit.nodes.flatMap(n=>n.extras?.part?[n.extras.part]:[])
    assert.deepEqual(parts.sort(),streetParts.slice().sort())
    assert.equal(kit.animations?.length??0,0)
    assert.ok(kit.materials.every(m=>/^Fit(Detail|Top|Pants|Shoes)$/.test(m.name)))
    for(const name of ['FitPants','FitTop'])assert.ok(kit.materials.find(m=>m.name===name).normalTexture)
    street[kind]={file:'../street/'+file,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}
    for(const part of parts)byKind[kind].add(part)
  }
  for(const set of Object.values(points))for(const key of set)assert.ok(rig.sockets[key], kind+' '+key)
}
for(const [slot,sockets] of Object.entries(points)){
  for(const [id,label] of Object.entries(doc.slots[slot])){
    if(id==='none' || /^[TBF]\d{3}$/.test(id)) continue // indexed with cuts and looks in fashion.json
    const compatible = Object.keys(doc.slots.kind).filter(k=>!doc.exclusions[k][slot]?.includes(id))
    for(const kind of compatible)assert.ok(byKind[kind].has(id), kind+' '+id)
    const thumbnail = 'thumb-'+id+'.webp'
    assert.ok(fs.existsSync(root+thumbnail), thumbnail)
    const excludes = slot==='hat'?'audio':slot==='audio'?'hat':null
    items.push({id,label,slot,sockets,compatible,thumbnail,
      palette:id==='star'?null:dyes[slot]??null,excludes,unlock:doc.rules[id]?.label??null})
  }
}
const index = {
  catalogVersion:doc.version,street,
  models:Object.fromEntries(Object.entries(rigs).map(([id,rig])=>[id,{model:id+'.glb',version:rig.version,anchors:'sockets.json#/'+id+'/sockets'}])),
  fit:'Baked per rig in rest space. Read offsets from the anchor tables and skin weights from each GLB. Do not reapply offsets.',
  palettes:Object.fromEntries(Object.values(dyes).map(key=>[key,doc.slots[key]])),items,
}
const result = JSON.stringify(index,null,2)+'\n'
if(process.argv.includes('--check'))assert.equal(fs.readFileSync(root+'items.json','utf8').replaceAll('\r\n','\n'),result)
else fs.writeFileSync(root+'items.json',result)
console.log(items.length,'items,',items.reduce((n,i)=>n+i.compatible.length,0),'fits')
