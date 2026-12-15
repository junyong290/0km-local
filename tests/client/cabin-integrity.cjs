// Offline contract check for the historical and current seat maps.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
const models = path.join(root, 'client/public/models')
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
function check(name) {
  const data = JSON.parse(fs.readFileSync(path.join(models, name + '.json')))
  const file = path.join(models, name + '.glb')
  assert.equal(data.sha256, sha(file))
  const bytes = fs.readFileSync(file)
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
  const nodes = new Map(gltf.nodes.map((n) => [n.name, n]))
  assert.equal(new Set(data.seats.map((s) => s.seatId)).size, 72)
  for (const s of data.seats) {
    assert(nodes.has(s.seatNode) && nodes.has(s.cameraNode))
    assert.deepEqual(s.cameraApproach.at(-1), s.camera)
    assert(s.camera.every(Number.isFinite))
    assert(s.look[2] < s.camera[2])
  }
  for (const n of [...data.cinematic.canopyNodes, ...data.cinematic.silhouetteNodes])
    assert(nodes.has(n))
  assert(fs.existsSync(path.join(root, data.sourceBlend)))
  return data
}
const old = check('aircraft-cabin')
const premium = check('aircraft-cabin-premium')
const current = check('aircraft-cabin-studio')
assert.notEqual(old.version, current.version)
assert.equal(premium.previousBlendSha256, sha(path.join(root, old.sourceBlend)))
assert.equal(current.previousBlendSha256, sha(path.join(root, premium.sourceBlend)))
assert.equal(current.cabinDesign.bookingLayoutVersion, premium.version)
assert.equal(current.version, premium.version)
assert.equal(current.assetVersion, '7.7.0')
assert.equal(current.parentAsset.assetVersion, '7.6.0')
assert.equal(current.layoutVersion, premium.layoutVersion)
assert.deepEqual(current.physicalRows, premium.physicalRows)
assert(current.seats.every(s=>Number.isFinite(s.aisleZ)))
assert.equal(current.aisle.bankShift,.55)
assert.deepEqual(current.seats.map(({aisleZ,...seat})=>seat),premium.seats.map(s=>{
  const shifted=([x,y,z])=>[+(x+Math.sign(s.camera[0])*current.aisle.bankShift).toFixed(6),y,z]
  return {...s,camera:shifted(s.camera),look:shifted(s.look),cameraApproach:s.cameraApproach.map(shifted)}
}))
assert.deepEqual(current.cinematic, { ...premium.cinematic, seatedOnlyNodes:[...premium.cinematic.seatedOnlyNodes,'AtlasExit'], seatedHideNodes: [] })
assert.equal(current.cabinDesign.physicalWindows, true)
assert.ok(current.requiredNodes.includes('CabinWindowReveals'))
assert.ok(current.requiredNodes.includes('CabinBlankLiners'))
assert.equal(current.cabinDesign.windows.length, 30)
for (const side of [-1, 1]) {
  const windows = current.cabinDesign.windows.filter((w) => w.side === side)
  const rows = current.physicalRows.map((ids) => current.seats.find((s) => s.seatId === ids[0]))
  assert.deepEqual(windows.map((w) => w.station), rows.map((s) => +(s.windowZ - 0.02).toFixed(6)))
  assert.ok(windows.every((w) => w.samples >= 80 && w.minDepth > 0 && w.maxDepth >= w.minDepth))
}
const audit = JSON.parse(fs.readFileSync(path.join(root, 'docs/cabin-studio-audit.json')))
assert.equal(audit.sha256, current.sha256)
assert.equal(audit.clearRaysThroughBothSkins, 270)
assert.equal(audit.solidSkinChecks, 120)
assert.equal(audit.sealedEndPanelRays, 76)
assert.equal(audit.matchingRevealColours, true)
assert.ok(audit.maxRevealNormalAngleDegrees < 0.1)
assert.ok(audit.maxCentreErrorMm < 0.1 && audit.maxRimGapMm < 0.1)
assert.equal(current.cabinDesign.pilot, false)
for (const row of ['01', '04', '07', '10', '13']) {
  assert(current.requiredNodes.includes('CabinService_' + row))
}
assert.deepEqual(current.physicalRows.flat().sort(), old.seats.map((s) => s.seatId).sort())
assert.deepEqual(
  current.physicalRows.map((r) => r.length),
  [2, 2, 2, 4, 4, 4, 6, 6, 6, 6, 6, 6, 6, 6, 6],
)
for (const s of current.seats) assert(current.physicalRows[s.physicalRow - 1].includes(s.seatId))
console.log(
  JSON.stringify({
    legacy: old.version,
    current: current.version,
    model: current.assetVersion,
    ids: 72,
    physicalRows: 15,
    sha256: current.sha256,
  }),
)
