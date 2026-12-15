import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Vec3 } from './types';

// Only bytes are shared; a view owns and disposes its own GPU resources and editable ticket geometry.
const binaries = new Map<string, Promise<ArrayBuffer>>();
export interface CabinSeat {
  seatId: string;
  seatNode: string;
  windowZ?: number;
  cabinClass?: string;
  physicalRow?: number;
  aisleZ?: number;
  camera: Vec3;
  look: Vec3;
  cameraApproach?: Vec3[];
}
export interface CabinLayout {
  exit?: {anchor:string;camera:string;reach:number};
  aisle?: { minZ:number; maxZ:number; halfWidth:number; cameraHalfWidth:number; bankShift?:number };
  seats: CabinSeat[];
  cinematic?: {
    canopyNodes: string[];
    cutRimNodes: string[];
    seatedOnlyNodes: string[];
    seatedHideNodes: string[];
    overviewDirection?: Vec3;
    fullViewDirection?: Vec3;
  };
}
const cabinLayouts = new Map<string, Promise<CabinLayout>>();
const loader = new GLTFLoader();
export function warmAircraftAsset(asset: string) {
  let bytes = binaries.get(asset);
  if (!bytes) {
    bytes = fetch('/models/' + encodeURIComponent(asset) + '.glb', { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw Error('Model ' + r.status);
        return r.arrayBuffer();
      })
      .catch((e) => {
        if (binaries.get(asset) === bytes) binaries.delete(asset);
        throw e;
      });
    binaries.set(asset, bytes);
    if (binaries.size > 4) binaries.delete(binaries.keys().next().value!);
  }
  return bytes;
}
export async function aircraftModel(asset: string) {
  const pending = warmAircraftAsset(asset);
  try {
    return await loader.parseAsync(await pending, '/models/');
  } finally {
    // Parsed meshes own their buffers. Let the browser HTTP cache handle a
    // future visit instead of pinning a second copy of a large GLB in JS.
    if (binaries.get(asset) === pending) binaries.delete(asset);
  }
}
export function cabinLayout(asset: string) {
  let layout = cabinLayouts.get(asset);
  if (!layout) {
    layout = fetch('/models/' + encodeURIComponent(asset) + '.json', { cache: 'no-cache' })
      .then(async (r) => {
        if (!r.ok) throw Error('Layout ' + r.status);
        return (await r.json()) as CabinLayout;
      })
      .catch((e) => {
        cabinLayouts.delete(asset);
        throw e;
      });
    cabinLayouts.set(asset, layout);
  }
  return layout;
}
