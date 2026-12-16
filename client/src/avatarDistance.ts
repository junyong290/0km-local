import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferGeometry, Material, Object3D, SkinnedMesh } from 'three';

// A skinned character can have more than fifty switchable garments. Only
// reduce visible pieces. Retain the original vertex attributes and joints,
// keeping tiny details (stripes, eye rims, buttons) separate by colour.
export function distantGeometry(full: BufferGeometry, grid = 83) {
  const index = full.index,
    p = full.attributes.position,
    j = full.attributes.skinIndex;
  if (!index || !j || index.count < 900 || full.groups.length) return full;
  // Keep open edge loops at their authored positions even after batching.
  // Interior edges appear twice, so neighbouring vertex ids cancel in XOR.
  // Collapsing either side independently would reopen a fitted armhole.
  const boundary = new Uint32Array(p.count);
  for(let i = 0; i < index.count; i+=3) {
    const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
    boundary[a] ^= b ^ c;
    boundary[b] ^= c ^ a;
    boundary[c] ^= a ^ b;
  }
  const color = full.attributes.color;
  const cells = new Map<string, number>();
  const map = Array.from({ length: p.count }, (_, i) => {
    if (boundary[i]) return i;
    const key = [
      Math.round(p.getX(i) * grid),
      Math.round(p.getY(i) * grid),
      Math.round(p.getZ(i) * grid),
      j.getX(i),
      j.getY(i),
      color ? Math.round(31 * color.getX(i)) : 0,
      color ? Math.round(31 * color.getY(i)) : 0,
      color ? Math.round(31 * color.getZ(i)) : 0,
    ].join('/');
    const v = cells.get(key);
    if (v !== undefined) return v;
    cells.set(key, i);
    return i;
  });
  const triangles: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = map[index.getX(i)],
      b = map[index.getX(i + 1)],
      c = map[index.getX(i + 2)];
    if (a !== b && a !== c && b !== c) triangles.push(a, b, c);
  }
  if (!triangles.length || triangles.length === index.count) return full;
  const low = new BufferGeometry();
  for (const key of Object.keys(full.attributes)) low.setAttribute(key, full.attributes[key]);
  low.setIndex(triangles);
  return low;
}
// In a room a look is stable between wardrobe changes. Fold compatible
// opaque trims into one draw per rig/material. Do not fold eyelids, which
// must switch independently, or make copies of every item in the wardrobe.
// Actors wearing the same pieces share attribute/index buffers. Dye choices
// remain on the individual materials. Release on the last outfit change.
const sets=new Map<string,{geometry:BufferGeometry,users:number}>()
export function batchTrims(root: Object3D) {
  const groups = new Map<Material, SkinnedMesh[]>();
  const restore: Array<() => void> = [];
  root.traverseVisible((n) => {
    if (!(n instanceof SkinnedMesh) || Array.isArray(n.material) || n.material.transparent ||
        !n.geometry.index) return;
    const key = n.userData.part || n.parent?.userData.part || '';
    if (!key || /open|closed|eyes|smile/i.test(key)) return;
    const group = groups.get(n.material) ?? [];
    group.push(n);
    groups.set(n.material, group);
  });
  for (const meshes of groups.values()) {
    const first = meshes[0];
    if (meshes.length < 2 || !first.parent) continue;
    // All current Atelier garments are in the same rest space. Unknown rigs
    // and nested transforms keep their individual draw calls.
    const same = meshes.filter((m) => {
      if (!m.bindMatrix.equals(first.bindMatrix) ||
        !m.skeleton.bones.every((b, i) => b === first.skeleton.bones[i])) return false;
      for (let p: Object3D | null = m; p && p !== root; p = p.parent) {
        p.updateMatrix();
        if (p.matrix.elements.some((x, i) => Math.abs(x - (i % 5 === 0 ? 1 : 0)) > .00001)) return false;
      }
      return true;
    });
    if (same.length < 2) continue;
    const signature=same.map(m=>m.geometry.uuid).join(':')
    let shared=sets.get(signature)
    if(!shared){
      const sources = same.map((m) => {
        const g = new BufferGeometry();
        for (const [name, attr] of Object.entries(m.geometry.attributes)) {
          if (name !== 'uv' || (m.material as {map?:unknown}).map) g.setAttribute(name, attr);
        }
        return g.setIndex(m.geometry.index);
      });
      // Packed GLBs and older outfits can encode the same weights with
      // different typed arrays. Keep incompatible trims on their own rig.
      const layout = (g: BufferGeometry) => Object.entries(g.attributes).sort(([a],[b])=>a.localeCompare(b))
        .map(([key,a])=>[key,a.itemSize,a.normalized,a.array.constructor.name].join(':')).join('|');
      const expected = layout(sources[0]);
      if (sources.some(g=>layout(g)!==expected)) continue;
      const merged = mergeGeometries(sources);
      if (!merged) continue;
      shared={geometry:merged, users:0}
      sets.set(signature,shared)
    }
    const entry=shared
    entry.users++
    const joined = new SkinnedMesh(entry.geometry, first.material);
    joined.userData.batched = true;
    joined.bind(first.skeleton, first.bindMatrix);
    joined.castShadow = first.castShadow;
    joined.frustumCulled = false;
    root.add(joined);
    for (const m of same) m.visible = false;
    restore.push(() => {
      joined.removeFromParent();
      if(--entry.users===0){sets.delete(signature);entry.geometry.dispose()}
      for (const m of same) m.visible = true;
    });
  }
  return () => { for (const fn of restore) fn(); };
}

export function distanceModels() {
  const cache = new Map<BufferGeometry, BufferGeometry>();
  return {
    bind(root: Object3D) {
      const parts = new Map<SkinnedMesh, BufferGeometry>();
      root.traverseVisible((n) => {
        if (n instanceof SkinnedMesh && n.visible && n.geometry.index &&
            n.geometry.index.count > 1650 && !/eyes|open|closed|glasses|reader/i.test(n.name)) parts.set(n, n.geometry);
      });
      let reduced = false;
      return (distanceSq: number) => {
        const next = distanceSq > (reduced ? 49 : 72);
        if (next === reduced) return;
        reduced = next;
        for (const [mesh, full] of parts) {
          if (next && !cache.has(full)) {
            const low=distantGeometry(full,41)
            cache.set(full,low)
            if(mesh.userData.batched||mesh.userData.fitted)full.addEventListener('dispose',()=>{
              cache.delete(full)
              if(low!==full)low.dispose()
            })
          }
          mesh.geometry = next ? cache.get(full)! : full;
        }
      };
    },
    dispose() {
      for (const [a, b] of cache) if (a !== b) b.dispose();
      cache.clear();
    },
  };
}
