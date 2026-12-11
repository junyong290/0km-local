const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const THREE = createRequire(path.join(root, 'client/package.json'))('three');
const evidence = path.join(root, 'tests/evidence/v52/flight');
const data = fs.readFileSync(path.join(root, 'client/public/models/aircraft-cabin.glb'));
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'client/public/models/aircraft-cabin.json'), 'utf8'),
);
const jsonSize = data.readUInt32LE(12),
  gltf = JSON.parse(data.toString('utf8', 20, 20 + jsonSize));
const bin = 20 + jsonSize + 8;
function attribute(i, width) {
  const accessor = gltf.accessors[i],
    view = gltf.bufferViews[accessor.bufferView];
  const type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[
    accessor.componentType
  ];
  if (!type || (view.byteStride && view.byteStride !== type.BYTES_PER_ELEMENT * width))
    throw Error('Unsupported interleaved geometry');
  const bytes = new type(
    data.buffer,
    data.byteOffset + bin + (view.byteOffset || 0) + (accessor.byteOffset || 0),
    accessor.count * width,
  );
  return new THREE.BufferAttribute(bytes, width);
}
const models = gltf.meshes.map((mesh) =>
  mesh.primitives.map((p) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', attribute(p.attributes.POSITION, 3));
    if (p.indices !== undefined) geometry.setIndex(attribute(p.indices, 1));
    return new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        side: gltf.materials[p.material]?.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      }),
    );
  }),
);
const nodes = gltf.nodes.map((n) => {
  const group = new THREE.Group();
  group.name = n.name || '';
  if (n.translation) group.position.fromArray(n.translation);
  if (n.rotation) group.quaternion.fromArray(n.rotation);
  if (n.scale) group.scale.fromArray(n.scale);
  if (n.matrix) {
    group.matrix.fromArray(n.matrix);
    group.matrix.decompose(group.position, group.quaternion, group.scale);
  }
  for (const part of models[n.mesh] || []) group.add(part.clone());
  return group;
});
gltf.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
const scene = new THREE.Group();
gltf.scenes[gltf.scene].nodes.forEach((i) => scene.add(nodes[i]));
scene.updateMatrixWorld(true);
const seats = new Map(manifest.seats.map((s) => [s.seatId, scene.getObjectByName(s.seatNode)]));
const roots = [...seats.values()];
const sampler = new THREE.Raycaster(),
  v = new THREE.Vector3(),
  c = new THREE.Vector3(),
  pointer = new THREE.Vector2();
const results = {
  layout: manifest.layoutVersion,
  seatCount: seats.size,
  source:
    'Actual GLB seat triangles and measured browser cutaway camera; frontend pointer picking ray at whole CSS pixels.',
  viewports: [],
};
for (const name of ['guest', 'tablet', 'mobile']) {
  const record = JSON.parse(
    fs.readFileSync(path.join(evidence, name + '.json'), 'utf8'),
  ).checks.find((c) => c.stage === 'cutaway');
  if (!record?.viewport) continue;
  const { width, height } = record.viewport.canvas;
  const camera = new THREE.PerspectiveCamera(34, width / height, 0.018, 800);
  camera.position.fromArray(record.camera);
  camera.quaternion.fromArray(record.quaternion);
  camera.updateMatrixWorld(true);
  const unavailable = [],
    clickable = {};
  for (const [id, seat] of seats) {
    const probes = [new THREE.Box3().setFromObject(seat).getCenter(new THREE.Vector3())];
    seat.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const a = mesh.geometry.getAttribute('position');
      for (let i = 0; i < a.count; i += Math.max(1, Math.floor(a.count / 30)))
        probes.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(mesh.matrixWorld));
    });
    for (const point of probes) {
      v.copy(point).project(camera);
      const x = Math.round(((v.x + 1) * width) / 2),
        y = Math.round(((1 - v.y) * height) / 2);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      sampler.setFromCamera(pointer.set((2 * x) / width - 1, 1 - (2 * y) / height), camera);
      let n = sampler.intersectObjects(roots, true)[0]?.object;
      while (n && n !== seat) n = n.parent;
      if (n === seat) {
        clickable[id] = [x, y];
        break;
      }
    }
    if (!clickable[id]) unavailable.push(id);
  }
  results.viewports.push({
    name,
    width,
    height,
    reachable: Object.keys(clickable).length,
    unavailable,
    clickable,
  });
}
fs.writeFileSync(path.join(evidence, 'seat-hit-test.json'), JSON.stringify(results, null, 2));
console.log(
  results.viewports.map(({ name, reachable, unavailable }) => ({ name, reachable, unavailable })),
);
if (results.seatCount !== 72 || results.viewports.some((v) => v.unavailable.length))
  process.exitCode = 1;
