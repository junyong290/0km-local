import { BufferGeometry, Object3D, SkinnedMesh } from 'three';

// At 13 m a 12 mm cell is about one screen pixel. Keep small parts (eyes,
// badges) intact. Never merge across a joint or material. The reduced index
// references the original vertex streams, including weights and normals.
export function distantGeometry(full: BufferGeometry) {
  const index = full.index,
    p = full.attributes.position,
    j = full.attributes.skinIndex;
  if (!index || !j || index.count < 900 || full.groups.length) return full;
  const cells = new Map<string, number>();
  const map = Array.from({ length: p.count }, (_, i) => {
    const key = [
      Math.round(p.getX(i) * 83),
      Math.round(p.getY(i) * 83),
      Math.round(p.getZ(i) * 83),
      j.getX(i),
      j.getY(i),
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
export function distanceModels() {
  const cache = new Map<BufferGeometry, BufferGeometry>();
  return {
    bind(root: Object3D) {
      const parts = new Map<SkinnedMesh, BufferGeometry>();
      root.traverse((n) => {
        if (n instanceof SkinnedMesh) parts.set(n, n.geometry);
      });
      let reduced = false;
      return (distanceSq: number) => {
        const next = distanceSq > (reduced ? 121 : 169);
        if (next === reduced) return;
        reduced = next;
        for (const [mesh, full] of parts) {
          if (next && !cache.has(full)) cache.set(full, distantGeometry(full));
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
