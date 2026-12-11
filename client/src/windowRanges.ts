import * as T from 'three';

// The liners and reveals span the whole cabin. A single mesh sphere therefore
// passes almost every camera test. Arrange opaque triangles once, in order
// round the cabin perimeter. Change only drawRange when the camera moves.
// The transparent panes keep their original order and blending.
export function distanceIndices(data?:ArrayBuffer,hash?:string) {
  const result=new Map<string,Uint32Array>()
  if(!data || data.byteLength<32 || data.byteLength%4)return result
  const signature=Array.from(new Uint8Array(data,0,32),v=>v.toString(16).padStart(2,'0')).join('')
  if(signature!==hash)return result
  const words=new Uint32Array(data,32)
  for(let i=0;i+3<=words.length;){
    const vertices=words[i++],full=words[i++],count=words[i++]
    if(!count || count%3 || i+count>words.length)break
    const indices=words.subarray(i,i+count)
    if(indices.every(v=>v<vertices))result.set(vertices+':'+full,indices)
    i+=count
  }
  return result
}
export function windowRanges(root: T.Object3D, distant=new Map<string,Uint32Array>()) {
  type Bin = { key: number; box: T.Box3; count: number; start: number; next: number };
  const walls: { mesh: T.Mesh; bins: Bin[]; full:number; distant:number }[] = [];
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (const name of ['CabinWindowReveals', 'Daylight • moulded window liners']) {
    const wall = root.getObjectByName(T.PropertyBinding.sanitizeNodeName(name));
    wall?.traverse(mesh => {
      if (!(mesh instanceof T.Mesh) || Array.isArray(mesh.material) || mesh.material.transparent) return;
      const g: T.BufferGeometry = mesh.geometry;
      const indices = g.index;
      if (!indices || g.groups.length || g.drawRange.start || g.drawRange.count !== Infinity) return;
      // GLTFLoader may reuse an index accessor. Give this primitive its own
      // index before the first GPU upload. All vertex attributes remain shared.
      const pos = g.getAttribute('position');
      const cells = new Map<number, Bin>();
      const order = new Int32Array(indices.count / 3);
      for (let i = 0; i < indices.count; i += 3) {
        a.fromBufferAttribute(pos, indices.getX(i));
        b.fromBufferAttribute(pos, indices.getX(i + 1));
        c.fromBufferAttribute(pos, indices.getX(i + 2));
        const z = Math.floor((a.z + b.z + c.z) / 3);
        // Join both sides at the nose so a forward view spans adjacent bins.
        const key = a.x + b.x + c.x < 0 ? -z : 1000 + z;
        let cell = cells.get(key);
        if (!cell) {
          cell = { key, box: new T.Box3(), count: 0, start: 0, next: 0 };
          cells.set(key, cell);
        }
        // Include all three positions, even if the triangle spans many cells.
        cell.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
        cell.count += 3;
        order[i / 3] = key;
      }
      const bins = [...cells.values()].sort((x, y) => x.key - y.key);
      let offset = 0;
      for (const cell of bins) {
        cell.start = cell.next = offset;
        offset += cell.count;
        cell.box.expandByScalar(0.001);
      }
      const sorted = indices.clone();
      for (let i = 0; i < indices.count; i += 3) {
        const cell = cells.get(order[i / 3])!;
        for (let k = 0; k < 3; k++) sorted.setX(cell.next + k, indices.getX(i + k));
        cell.next += 3;
      }
      const low=distant.get(pos.count+':'+indices.count)
      if(low){
        const packed=pos.count<65535?new Uint16Array(indices.count+low.length):new Uint32Array(indices.count+low.length)
        packed.set(sorted.array);packed.set(low,indices.count)
        g.setIndex(new T.BufferAttribute(packed,1))
        g.setDrawRange(0,indices.count)
      }else g.setIndex(sorted)
      walls.push({mesh,bins,full:indices.count,distant:low?.length??0});
    });
  }
  const frustum = new T.Frustum(), local = new T.Matrix4();
  return (viewProjection: T.Matrix4, far=false) => {
    for (const { mesh, bins,full,distant } of walls) {
      frustum.setFromProjectionMatrix(local.multiplyMatrices(viewProjection, mesh.matrixWorld));
      let start = Infinity, end = 0;
      for (const bin of bins) {
        if (!frustum.intersectsBox(bin.box)) continue;
        start = Math.min(start, bin.start);
        end = bin.start + bin.count;
      }
      // Draw any intervening bins too. This preserves a single call per material.
      if(far && distant && distant<end-start)mesh.geometry.setDrawRange(full,distant)
      else mesh.geometry.setDrawRange(end ? start : 0, end ? end - start : 0);
    }
  };
}
