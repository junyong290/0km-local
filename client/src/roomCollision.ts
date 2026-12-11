import { Box3, Matrix4, Mesh, Object3D, Ray, Triangle, Vector3 } from 'three';
import type { Layout } from './types';

// Sweep a sphere large enough to contain the camera's near plane. The closest
// point defines a separating plane, so advancing to that plane cannot skip a
// thin wall, even on a fast orbit. Both sides of the room geometry are solid.
const point = new Vector3(),
  normal = new Vector3(),
  triangle = new Triangle();
function contact(ray: Ray, radius: number, limit: number) {
  let t = 0;
  for (let i = 0; i < 12 && t < limit; i++) {
    ray.at(t, point);
    triangle.closestPointToPoint(point, normal);
    normal.subVectors(point, normal);
    const distance = normal.length();
    const closing = -normal.dot(ray.direction);
    if (distance <= radius + 0.0002) return t;
    if (closing <= 0) return limit;
    t += ((distance - radius) * distance) / closing;
  }
  return Math.min(t, limit);
}

const batch = 72; // 24 triangles per broad-phase box, including merged room meshes.
function surface(mesh: Mesh) {
  const { index, attributes } = mesh.geometry;
  const count = index?.count ?? attributes.position.count;
  const read = (i: number, out: Vector3) =>
    out.fromBufferAttribute(attributes.position, index ? index.getX(i) : i);
  const boxes: { local: Box3; world: Box3 }[] = [];
  for (let start = 0; start < count; start += batch) {
    const local = new Box3();
    for (let i = start; i < Math.min(count, start + batch); i++)
      local.expandByPoint(read(i, point));
    boxes.push({ local, world: new Box3() });
  }
  const bounds = new Box3(),
    expanded = new Box3(),
    matrix = new Matrix4();
  return (ray: Ray, radius: number, limit: number) => {
    // Animated stall doors and folding desks invalidate only their own boxes.
    if (bounds.isEmpty() || !matrix.equals(mesh.matrixWorld)) {
      matrix.copy(mesh.matrixWorld);
      bounds.makeEmpty();
      for (const box of boxes) bounds.union(box.world.copy(box.local).applyMatrix4(matrix));
    }
    function near(box: Box3) {
      expanded.copy(box).expandByScalar(radius);
      return (
        expanded.containsPoint(ray.origin) ||
        (ray.intersectBox(expanded, point) && point.distanceToSquared(ray.origin) < limit * limit)
      );
    }
    if (!near(bounds)) return limit;
    for (let j = 0; j < boxes.length; j++) {
      if (!near(boxes[j].world)) continue;
      const start = j * batch;
      for (let i = start; i < Math.min(count, start + batch); i += 3) {
        read(i, triangle.a).applyMatrix4(matrix);
        read(i + 1, triangle.b).applyMatrix4(matrix);
        read(i + 2, triangle.c).applyMatrix4(matrix);
        limit = contact(ray, radius, limit);
      }
    }
    return limit;
  };
}

export function roomCollision(model: Object3D, bounds: Layout['walkBounds']) {
  const surfaces: ReturnType<typeof surface>[] = [];
  model.traverseVisible((node) => {
    if (node instanceof Mesh && node.geometry.attributes.position) surfaces.push(surface(node));
  });
  const ray = new Ray();
  return (origin: Vector3, direction: Vector3, radius: number, length: number) => {
    ray.set(origin, direction);
    // Open-sided sets also need a boundary. Shorten along the boom, never clamp
    // individual coordinates (that would turn the view in a corner).
    for (const axis of ['x', 'z'] as const) {
      const d = direction[axis];
      if (Math.abs(d) < 1e-8) continue;
      const low = axis === 'x' ? bounds.minX : bounds.minZ;
      const high = axis === 'x' ? bounds.maxX : bounds.maxZ;
      const edge = d > 0 ? high + 0.28 - radius : low - 0.28 + radius;
      length = Math.min(length, Math.max(0, (edge - origin[axis]) / d));
    }
    for (const clip of surfaces) length = clip(ray, radius, length);
    return Math.max(0, length - 0.012);
  };
}
