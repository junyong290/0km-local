import * as THREE from 'three';
import { ticketBackdrop } from './ticketBackdrop';
import { seatRadiance } from './seatRadiance';
import { aircraftBackdrop } from './aircraftBackdrop';
import { cabinLight } from './cabinLight';
import { installSeams } from './cabinSeams';
import { aircraftModel, cabinLayout, type CabinLayout, type CabinSeat } from './aircraftAssets';
import { cabinWorld, defaults, parked, skyIndex, type Controls, type Instruments } from './cabinWorld';
import { bindLook } from './look';
import { batchCabinSeats } from './aircraftSeats';
import { windowRanges,distanceIndices } from './windowRanges';
import type { Project } from './headAnchor'
import { cabinTraffic } from './cabinTraffic';
import { seatPose, type BodyPose, type WalkState } from './cabinWalk';
import { classOf, premiumAsset } from './cabinLayout';
import {avatarAsset,type Outfit} from './wardrobe';
import { prepareTicket, type BoardingPaper, type PassDetails } from './boardingTicket';

export type BoardingView = 'exterior' | 'cutaway' | 'seated' | 'ticket';
export interface TearLine {
  slope: number;
  left: number;
  top: number;
  height: number;
}
export interface StageState {
  view: BoardingView;
  zone?:string;
  seat: string;
}
interface Events {
  project?: Project;
  chatting?: () => boolean;
  walk: (state:WalkState) => void;
  rig: (ready:boolean) => void;
  localOutfit?: () => Promise<Outfit> | undefined;
  status: (s: string, failed?: boolean) => void;
  mode: (s: BoardingView | 'transition') => void;
  pick: (id: string) => void;
  hover: (id: string, x: number, y: number) => void;
  tear: (line: TearLine | undefined) => void;
}
interface Transition {
  began: number;
  previous: number;
  duration: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromQ: THREE.Quaternion;
  toQ: THREE.Quaternion;
  startFov: number;
  endFov: number;
  openFrom: number;
  openTo: number;
  path?: THREE.CurvePath<THREE.Vector3>;
  seatApproach: boolean;
}
// Stop input and detach the scene immediately. Spread driver deletion calls
// across short tasks when the full cabin is retired during live video.
type Releasable = { dispose(): void }
function retire(resources: Releasable[]) {
  let index = 0
  function slice() {
    const end = performance.now() + 3
    do { resources[index++].dispose() }
    while (index < resources.length && (document.hidden || performance.now() < end))
    if (index < resources.length) schedule()
  }
  function schedule() {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(slice, { timeout: 64 })
    else window.setTimeout(slice, 16)
  }
  if (resources.length) schedule()
}
function release(obj: THREE.Object3D, queue?: Releasable[]) {
  const drop = (resource: Releasable) => queue ? queue.push(resource) : resource.dispose()
  const materials = new Set<THREE.Material>(),
    geometries = new Set<THREE.BufferGeometry>(),
    textures = new Set<THREE.Texture>();
  obj.traverse((n) => {
    if (n instanceof THREE.Mesh) {
      if (n instanceof THREE.InstancedMesh) drop(n);
      geometries.add(n.geometry);
      for (const material of ([] as THREE.Material[]).concat(n.material)) materials.add(material);
    }
  });
  for (const material of materials) {
    for (const t of Object.values(material)) if (t instanceof THREE.Texture) textures.add(t);
    drop(material);
  }
  for (const t of textures) drop(t);
  for (const g of geometries) drop(g);
}
function reflection(webgl: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0xc9c4b8);
  for (const [x, y, z, w, h, c] of [
    [-5, 5, -2, 6, 3, 0xffefce],
    [4, 3, 2, 2, 5, 0xf3f8ff],
    [1, -3, 0, 7, 7, 0x55554e],
  ]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  }
  const gen = new THREE.PMREMGenerator(webgl),
    target = gen.fromScene(room, 0.04);
  gen.dispose();
  release(room);
  return target;
}
export function makeBoardingScene(host: HTMLElement, events: Events) {
  const mark=(event:string)=>performance.mark('boarding.'+event)
  mark('context-start')
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(43, 1, 0.018, 800);
  host.appendChild(renderer.domElement);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const cache = seatRadiance(renderer);
  const still=ticketBackdrop(renderer);
  const backdrop = aircraftBackdrop();
  scene.add(backdrop.mesh);
  const lighting = cabinLight();
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  scene.background = new THREE.Color(0xe7ddca);
  const hemisphere = new THREE.HemisphereLight(0xfff5e6, 0x9ba3a6, 2.35),
    sun = new THREE.DirectionalLight(0xffe6be, 2);
  sun.position.set(12, 13, -8);
  sun.layers.enable(1);
  hemisphere.layers.enable(1);
  renderer.info.autoReset = false;
  scene.add(camera, hemisphere, sun);
  // The paper has its own depth pass. Do not traverse the entire aircraft
  // (including all seat matrices) to draw these three meshes on each drag.
  const paperScene = new THREE.Scene(), holder = new THREE.Group();
  const paperSun = sun.clone(), paperSky = hemisphere.clone();
  holder.matrixAutoUpdate = false;
  paperScene.add(holder, paperSun, paperSky);
  mark('reflection-start')
  const environment = reflection(renderer);
  mark('reflection-end')
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.61;
  let asset = '',
    version = 0,
    disposed = false,
    root: THREE.Object3D | undefined,
    layout: CabinLayout | undefined,
    skyPromise: Promise<void> | undefined;
  let state: StageState = { view: 'exterior', seat: '' },
    mode: BoardingView | 'transition' = 'exterior',
    move: Transition | undefined,
    raf = 0,
    shellOpen = 0;
  let yaw = 0,
    pitch = 0,
    phase = '',
    touchEnabled = true;
  const neutral = new THREE.Euler(0, 0, 0, 'YXZ'),
    aim = new THREE.Euler(0, 0, 0, 'YXZ'),
    targetCamera = new THREE.PerspectiveCamera();
  let samples = new Float64Array(0);
  const center = new THREE.Vector3(),
    ray = new THREE.Raycaster(),
    pointer = new THREE.Vector2(),
    look = new THREE.Vector3();
  let covers: THREE.Object3D[] = [],
    rim: THREE.Object3D[] = [],
    inside: THREE.Object3D[] = [],
    outside: THREE.Object3D[] = [];
  const shellMaterials = new Map<THREE.Material, number>(),
    seatRoots: THREE.Object3D[] = [],
    seatIds = new Map<THREE.Object3D, string>(),
    seats = new Map<string, CabinSeat>();
  let seatBatches: ReturnType<typeof batchCabinSeats> | undefined;
  const traffic=cabinTraffic(scene,camera,seats,events.walk,()=>{cache.invalidate();still.invalidate();schedule();});
  let peerMotion=false;
  const partitions:THREE.Mesh[]=[]
  // Thin backrest bounds from the unbatched GLB. No triangle tests on the
  // dozens of repeated seat meshes, and no label through a headrest.
  const seatBacks:THREE.Box3[]=[], obstruction=new THREE.Vector3()
  const sight=new THREE.Raycaster(), hits:THREE.Intersection[]=[]
  function blocked(origin:THREE.Vector3,direction:THREE.Vector3,length:number){
    sight.set(origin,direction)
    sight.far=length-.03
    for(const back of seatBacks){
      if(sight.ray.intersectBox(back,obstruction) && origin.distanceTo(obstruction)<sight.far)return true
    }
    hits.length=0
    return sight.intersectObjects(partitions,false,hits).length>0
  }
  let passengerEpoch = 0;
  function clearPassenger() {
    passengerEpoch++;
    traffic.dispose();
    events.rig(false);
  }
  async function preparePassenger() {
    const outfit = events.localOutfit?.() ?? Promise.resolve({kind:'boy',color:'21665b',top:'hood'});
    const epoch = passengerEpoch;
    let model: THREE.Object3D | undefined;
    try {
      const look=await outfit
      const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js')
      const gltf=await new GLTFLoader().loadAsync(avatarAsset(look?.kind))
      model = gltf.scene;
      if (disposed || epoch !== passengerEpoch) {
        release(model);
        return;
      }
      traffic.load(gltf,look);
      events.rig(true);
    } catch {
      // An unavailable outfit must never block seat selection or boarding.
      if (model) release(model);
    }
  }
  let highlighted = '',
    hovered = '';
  let paper: BoardingPaper | undefined,
    requestedPass: PassDetails | undefined,
    paperEpoch = 0,
    paperStart = 0,
    paperKey = '',
    tearProgress = 0, displayed = 0, released = 0, releaseStart = 0,
    ticketBusy = false;
  let world: ReturnType<typeof cabinWorld> | undefined;
  let preparing = false, warmingInterior=false, cacheAfter = 0;
  let controls = defaults(),
    instruments = parked,
    goalYaw = 0,
    goalPitch = 0,
    lastFrame = 0;
  const warm = new THREE.Color(0xffce96),
    daylight = new THREE.Color(0xfff2df);
  const reduced = () => document.documentElement.hasAttribute('data-still');
  // A stalled GPU must not queue more full-cabin draws ahead of input and
  // passenger heartbeats. Keep advancing the simulation while a frame is in flight.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let cabinFrame: WebGLSync | null = null;
  function roomForFrame() {
    if (!cabinFrame) return true;
    if (gl.clientWaitSync(cabinFrame, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(cabinFrame);
    cabinFrame = null;
    return true;
  }
  function render(firstExterior=false) {
    // A resize or texture callback during linking used to force synchronous
    // program reflection on the entire model before the first frame.
    if (disposed || warmingInterior || (preparing && root && !firstExterior)) return;
    renderer.info.reset();
    const frozen=!!paper && mode==='ticket' && instruments===parked && !move && !peerMotion &&
      !traffic.moving && !world?.moving
    if(frozen && still.draw(camera)){drawPaper();return}
    if(!frozen)still.invalidate()
    backdrop.align(camera, reduced(), scene.backgroundIntensity*lighting.shade(), !world?.group.visible);
    seatBatches?.prepare(camera,renderer.domElement.height);
    const occupied = seats.get(state.seat);
    lighting.update(
      !!world?.group.visible,
      traffic.pose?.x ?? occupied?.camera[0] ?? 0,
      traffic.pose?.z ?? occupied?.windowZ ?? 0,
      world?.blindAmount ?? 0,
      Math.min(1, instruments.height / 25000),
      skyIndex(controls.sky),
    );
    const bg = scene.background;
    if (world?.group.visible) {
      scene.background = null;
      // Preview is already event-driven. Allocating six HDR views for a still
      // seat caused a large memory spike on first entry on integrated GPUs.
      const stable = instruments !== parked && !traffic.moving && !peerMotion && !move && performance.now() >= cacheAfter && (mode === 'seated' || mode === 'ticket');
      const signature = stable
        ? [
            state.seat,
            phase,
            controls.shade,
            controls.tray,
            controls.lamp,
            controls.sky,
            Math.round(sun.position.y * 8),
            Math.round(instruments.height / 250),
          ].join('|')
        : '';
      if (!cache.draw(scene, camera, world, signature)) renderer.render(scene, camera);
    } else renderer.render(scene, camera);
    if(mode==='seated'&&!move)events.project?.(camera,traffic.findHead,blocked)
    scene.background = bg;
    if(frozen)still.capture(camera)
    drawPaper()
  }
  function drawPaper(){
    if (!paper) return;
    // The paper is held in front of the eyes. Retain its own fold/depth occlusion
    // while preventing a nearby window rim from cutting through the sheet.
    holder.matrix.copy(camera.matrixWorld);
    holder.matrixWorldNeedsUpdate = true;
    paperScene.environment = scene.environment;
    paperScene.environmentIntensity = scene.environmentIntensity;
    paperSun.position.copy(sun.position);
    paperSun.color.copy(sun.color);
    paperSun.intensity = sun.intensity;
    paperSky.color.copy(hemisphere.color);
    paperSky.intensity = hemisphere.intensity;
    renderer.autoClear = false;
    camera.layers.set(1);
    renderer.clearDepth();
    renderer.render(paperScene, camera);
    camera.layers.set(0);
    renderer.autoClear = true;
  }
  function clearHighlight() {
    seatBatches?.tint(highlighted, false);
    highlighted = '';
  }
  function highlight(id: string) {
    if (highlighted === id) return;
    clearHighlight();
    if (!id) return;
    if(state.zone)seatBatches?.tint(id, true);
    highlighted = id;
  }
  function shell(amount: number, seated: boolean) {
    seatBatches?.overview(true);
    shellOpen = THREE.MathUtils.clamp(amount, 0, 1);
    for (const obj of covers) {
      obj.userData.restY ??= obj.position.y;
      obj.position.y = obj.userData.restY + shellOpen * 3.1;
      obj.visible = shellOpen < 0.995 && !seated;
    }
    if (world) world.group.visible = seated;
    // The exterior shader already supplies distance haze. Keep a single
    // PBR program per surface across the roof transition (no second fog pass).
    for (const [material, initial] of shellMaterials) {
      material.opacity = initial * (1 - shellOpen);
      const fading = shellOpen > 0.001 && shellOpen < 0.995;
      material.depthWrite = !fading;
    }
    for (const obj of rim) obj.visible = shellOpen > 0.05 && !seated;
    for (const obj of inside) obj.visible = seated;
    if (seated) {
      const z = traffic.pose?.z ?? seats.get(state.seat)?.camera[2];
      for (const roof of inside) for (const bay of roof.children) {
        if (!bay.name.startsWith('CabinService_')) continue;
        const {minZ,maxZ}=bay.userData;
        bay.visible = z === undefined || !Number.isFinite(minZ+maxZ) || (z >= minZ-5 && z <= maxZ+5);
      }
    }
    for (const obj of outside) obj.visible = !seated;
    const landing = phase === 'LANDING';
    renderer.toneMappingExposure = (landing ? 0.88 : 1) * (seated ? 0.94 : 1.01);
    scene.backgroundIntensity =
      (landing ? 0.78 : phase === 'CRUISE' ? 1.1 : 1) * (seated ? 1 : 0.9);
  }
  let accentZone=''
  const emptyPool=new THREE.Vector4(0,0,0,0)
  function updatePool(){
    if(mode!=='cutaway'){lighting.focus(emptyPool);return}
    const seat=state.zone && seats.get(highlighted)
    if(seat){
      const suite=seat.cabinClass==='First',business=seat.cabinClass==='Business'
      lighting.focus(new THREE.Vector4(seat.camera[0],seat.camera[2],suite?.68:business?.39:.25,suite?.72:business?.49:.34))
      return
    }
    const rows=accentZone?[...seats.values()].filter(s=>s.cabinClass===accentZone):[]
    if(!rows.length){lighting.focus(emptyPool);return}
    const zs=rows.map(r=>r.camera[2]),a=Math.min(...zs),b=Math.max(...zs)
    lighting.focus(new THREE.Vector4(0,(a+b)/2,2.4+(layout?.aisle?.bankShift??0),(b-a)/2+.45))
  }
  function accent(zone:string){
    accentZone=zone
    updatePool()
    schedule()
  }
  function reserved(ids:string[]){
    seatBatches?.reserve(ids)
    schedule()
  }
  let closeUp = false;
  let sideView = false;
  function fit(view: 'exterior' | 'cutaway') {
    // Derive each shot from the exact seat anchors in this revision. The
    // portrait shot looks down the aisle, the wide shot across the fuselage.
    const rows=view==='cutaway'&&state.zone?[...seats.values()].filter(s=>s.cabinClass===state.zone):[]
    if(rows.length){
      const bounds=new THREE.Box3().setFromPoints(rows.map(s=>new THREE.Vector3().fromArray(s.camera)))
      const target=bounds.getCenter(new THREE.Vector3()).setY(.82)
      const portrait=camera.aspect<1.06
      const direction=(portrait?new THREE.Vector3(.035,1,.31):new THREE.Vector3(.43,1,.12)).normalize()
      const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize()
      const up=new THREE.Vector3().crossVectors(direction,right)
      const half=Math.tan(THREE.MathUtils.degToRad(targetCamera.fov/2))
      // Fit both ends of each row at cushion and head height. Leave space for
      // the class strip and dock on short displays without changing seat IDs.
      const usable=Math.max(.52,1-(portrait?262:158)/Math.max(1,host.clientHeight))
      let distance=0
      const edge=2.42+(layout?.aisle?.bankShift??0)
      for(const x of [-edge,edge])for(const y of [.38,1.38])
        for(const z of [bounds.min.z-.78,bounds.max.z+.68]){
          const p=new THREE.Vector3(x,y,z).sub(target)
          distance=Math.max(distance,p.dot(direction)+Math.max(
            Math.abs(p.dot(right))/(half*camera.aspect*.94),Math.abs(p.dot(up))/(half*usable)))
        }
      targetCamera.position.copy(target).addScaledVector(direction,distance)
      targetCamera.lookAt(target)
      return
    }
    const direction = new THREE.Vector3();
    if (view === 'exterior' && sideView)
      direction.set(1, 0.31, -0.18);
    else if (view === 'exterior')
      direction.fromArray(layout?.cinematic?.fullViewDirection ?? [1.28, -0.36, -1.02]);
    else {
      direction.fromArray(layout?.cinematic?.overviewDirection ?? [0.76, 1.18, -0.12]);
      if(camera.aspect<.94)direction.set(.045,1,.26)
      else if(camera.aspect>1.15)direction.y*=1.42
    }
    direction.normalize();
    const right = new THREE.Vector3()
        .crossVectors(new THREE.Vector3(0, 1, 0), direction)
        .normalize(),
      up = new THREE.Vector3().crossVectors(direction, right);
    const slope = Math.tan(THREE.MathUtils.degToRad(targetCamera.fov / 2));
    // Each projected vertex bounds the possible camera centre at a given depth.
    // Intersecting those bounds keeps the near wing tip and the nose inside the viewport.
    const scaleX = slope * camera.aspect * 0.935,
      scaleY = slope * Math.max(.62,1-134/Math.max(host.clientHeight,1));
    let minX = -Infinity,
      maxX = Infinity,
      minY = -Infinity,
      maxY = Infinity;
    let distance = 1;
    const p = new THREE.Vector3();
    for (let i = 0; i < samples.length; i += 3) {
      p.fromArray(samples, i);
      const x = p.dot(right),
        y = p.dot(up),
        z = p.dot(direction);
      minX = Math.max(minX, x + scaleX * z);
      maxX = Math.min(maxX, x - scaleX * z);
      minY = Math.max(minY, y + scaleY * z);
      maxY = Math.min(maxY, y - scaleY * z);
      distance = Math.max(distance, z + 0.05);
    }
    distance = Math.max(distance, (minX - maxX) / (2 * scaleX), (minY - maxY) / (2 * scaleY));
    const target = center
      .clone()
      .addScaledVector(right, (minX + maxX) / 2)
      .addScaledVector(up, (minY + maxY) / 2);
    if (view === 'cutaway' && closeUp) {
      const bounds = new THREE.Box3().setFromPoints(
        [...seats.values()].map((r) => new THREE.Vector3().fromArray(r.camera)),
      );
      bounds.getCenter(target);
      const size = bounds.getSize(new THREE.Vector3());
      distance = Math.max((size.z + 2.1) / (2 * scaleX), (size.x + 3) / (2 * scaleY)) + 1;
    }
    targetCamera.position.copy(target).addScaledVector(direction, distance);
    targetCamera.lookAt(target);
  }
  function setMode(next: typeof mode) {
    if (mode !== next) {
      mode = next;
      events.mode(next);
    }
  }
  function applySeatLook() {
    aim.set(THREE.MathUtils.clamp(neutral.x + pitch, -1.38, 1.38), neutral.y + yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(aim);
  }
  function face(windowSide: boolean) {
    if (mode !== 'seated') return;
    const rec = seats.get(state.seat);
    if (!rec) return;
    goalYaw = (windowSide ? -Math.sign(rec.camera[0]) * 1.43 : 0) - neutral.y;
    goalPitch = (windowSide ? -0.055 : -0.3) - neutral.x;
    schedule();
  }
  function resetLook() {
    if (mode !== 'seated') return;
    yaw = pitch = goalYaw = goalPitch = 0;
    applySeatLook();
    schedule();
  }
  function removePass() {
    still.clear()
    ++paperEpoch;
    paperKey = '';
    ticketBusy = false;
    paperStart = 0;
    events.tear(undefined);
    if (paper) {
      holder.remove(paper.root);
      release(paper.root);
      paper = undefined;
    }
  }
  function placePass(entrance: number) {
    if (!paper) return;
    const z = 0.42,
      h = 2 * z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)),
      w = h * camera.aspect;
    const scale = Math.min((w * (camera.aspect < 0.85 ? 0.9 : 0.63)) / 3.2, (h * 0.45) / 1.25);
    paper.root.scale.setScalar(scale);
    paper.root.position.set(0, h * (-0.016 - 0.28 * (1 - entrance)), -z - 0.025 * (1 - entrance));
    paper.root.rotation.set(-0.07 - 0.16 * (1 - entrance), -0.035, 0.012 * (1 - entrance));
    camera.updateMatrixWorld();
    holder.matrix.copy(camera.matrixWorld);
    holder.updateMatrixWorld(true);
    if (entrance < 0.999 || !host.clientWidth || !host.clientHeight) return;
    const top = new THREE.Vector3(0.75, 0.625, 0)
      .applyMatrix4(paper.root.matrixWorld)
      .project(camera);
    const end = new THREE.Vector3(0.75, -0.625, 0)
      .applyMatrix4(paper.root.matrixWorld)
      .project(camera);
    const wpx = host.clientWidth,
      hpx = host.clientHeight;
    events.tear({
      left: ((top.x + end.x + 2) * wpx) / 4 - 36,
      slope: (end.x-top.x)*wpx/2,
      top: ((1 - top.y) * hpx) / 2 - 22,
      height: ((top.y - end.y) * hpx) / 2 + 44,
    });
  }
  let suspended=false;
  function draw(time: number) {
    raf = 0;
    if (disposed || suspended) return;
    const delta = time - lastFrame,
      dt = Math.min(0.12, Math.max(0.001, delta / 1000));
    lastFrame = time;
    if (move) {
      const m = move;
      // A paging pause or a background tab must not teleport the camera
      // through the last metre. Only the visual path pauses, never study time.
      m.began += Math.max(0, time - m.previous - 80);
      m.previous = time;
      const t = THREE.MathUtils.clamp((time - m.began) / m.duration, 0, 1),
        s = t * t * (3 - 2 * t);
      // Advance in apparent scale during the long descent. A linear metre per
      // frame approach races through the last metre immediately above the headrest.
      const u = m.seatApproach ? -Math.expm1(-1.55*s)/-Math.expm1(-1.55) : s;
      if (m.path !== undefined) m.path.getPoint(u, camera.position);
      else camera.position.lerpVectors(m.from, m.to, s);
      const passenger=traffic.local;
      if (passenger) {
        const seat = m.seatApproach && state.view === 'seated' && seats.get(state.seat);
        if (seat) passenger.pose(seat, t, camera.position);
        else passenger.hide();
      }
      camera.quaternion.slerpQuaternions(
        m.fromQ,
        m.toQ,
        m.seatApproach ? THREE.MathUtils.smoothstep(t,.16,.97) : s,
      );
      camera.fov = THREE.MathUtils.lerp(m.startFov, m.endFov, s);
      camera.updateProjectionMatrix();
      shell(THREE.MathUtils.lerp(m.openFrom, m.openTo, s), (m.seatApproach || (state.view==='cutaway' && m.from.y>1 && m.from.y<1.62)) && camera.position.y < 1.62);
      if (t >= 1) {
        camera.position.copy(m.to);
        camera.quaternion.copy(m.toQ);
        move = undefined;
        cacheAfter = time + 180;
        clearHighlight();
        setMode(state.view);
        shell(m.openTo, state.view === 'seated' || state.view === 'ticket');
        if (state.view === 'ticket' && requestedPass && !paper && !ticketBusy)
          void setTicket(requestedPass);
      }
    }
    if (paper && paperStart) {
      const t = reduced() ? 1 : Math.min(1, (time - paperStart) / 430);
      placePass(1 - (1 - t) ** 3);
      if (t >= 1) paperStart = 0;
    }
    if(mode!=='cutaway')lighting.focus(emptyPool)
    let active = lighting.advance(reduced()?1:Math.min(.04,dt));
    if (paper && (displayed !== tearProgress || (tearProgress===1 && released<1))) {
      const previous=displayed
      const diff=tearProgress-displayed
      displayed=reduced() || Math.abs(diff)<.004 ? tearProgress : displayed+diff*(1-Math.exp(-dt*42))
      if(tearProgress===1) {
        released=reduced()?1:THREE.MathUtils.clamp((time-releaseStart)/320,0,1)
        if(released>.25) displayed=1
      } else released=0
      if(previous!==displayed)paper.update(displayed)
      paper.separate(reduced()?0:released)
      active=true
    }
    if(traffic.moving){
      traffic.advance(dt);
      shell(1,true);
      active=true;
    } else if (mode === 'seated' && Math.abs(yaw - goalYaw) + Math.abs(pitch - goalPitch) > 0.0001) {
      const a = reduced() ? 1 : 1 - Math.exp(-dt * 19);
      yaw += (goalYaw - yaw) * a;
      pitch += (goalPitch - pitch) * a;
      applySeatLook();
      active = true;
    }
    if (world?.group.visible) {
      const sky = skyIndex(controls.sky);
      hemisphere.intensity = [1.63,1.44,1.04][sky];
      hemisphere.color.set([0xf5f8ff,0xfff3e4,0xffdfbd][sky]);
      sun.intensity = [1.94,1.63,0.28][sky];
      scene.environmentIntensity = [0.5,0.42,0.24][sky];
      const altitude = Math.min(1, instruments.height / 25000);
      sun.color.copy(warm).lerp(daylight, sky===0 ? 1 : altitude*.42);
      sun.position.set(13, sky === 0 ? 10 + 4 * altitude : 3.8 + 1.2 * altitude, -6);
      active = world.update(dt, instruments, traffic.moving ? {...controls,tray:false} : controls, reduced(), delta / 1000) || active;
    } else {
      hemisphere.intensity = 1.25;
      hemisphere.color.set(0xdfe8ff);
      sun.intensity = 2.12; sun.color.set(0xffd3ab); sun.position.set(13,8,-6);
      scene.environmentIntensity = 0.48;
    }
    peerMotion=traffic.passengers(dt,mode==='seated'||mode==='ticket');
    const inCabin = instruments !== parked && mode === 'seated' && !move;
    if (!roomForFrame()) {
      schedule();
      return;
    }
    render();
    if (inCabin) cabinFrame = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (peerMotion || move || paperStart || active || (instruments !== parked && time < cacheAfter)) schedule();
  }
  function schedule() {
    if (!raf && !disposed && !suspended) raf = requestAnimationFrame(draw);
  }
  // At rest only the distant cloud deck moves. Avoid a full-rate cabin
  // redraw and never wake a detached, cached preview or a study session.
  const skyTick=window.setInterval(()=>{
    if(!disposed && !document.hidden && !reduced() && !move && !raf &&
      (mode==='exterior'||mode==='cutaway') && host.isConnected &&
      renderer.domElement.getClientRects().length) schedule()
  },120)
  function chooseView(next: StageState, animate = true, reframe = false) {
    const old = state;
    if(next.view!=='seated'||next.seat!==old.seat)traffic.stop();
    if (next.view === 'exterior') closeUp = false;
    else sideView = false;
    state = next;
    if (next.view !== 'ticket' && (paper || ticketBusy)) removePass();
    if (!root || preparing) return;
    if (!reframe && animate && next.view === old.view && next.seat === old.seat && (mode === next.view || move) && next.view !== 'cutaway') return;
    if (
      next.view === 'seated' &&
      old.view === 'ticket' &&
      next.seat === old.seat &&
      mode === 'ticket'
    ) {
      setMode('seated');
      render();
      return;
    }
    if (next.view === 'ticket' && next.seat === old.seat && mode === 'seated') {
      move = undefined;
      input.stop();
      setMode('ticket');
      return;
    }
    if (next.view === 'ticket' && mode === 'ticket' && next.seat === old.seat && animate) return;
    const rec = seats.get(next.seat),
      seated = (next.view === 'seated' || next.view === 'ticket') && !!rec;
    const toOpen = next.view === 'exterior' ? 0 : 1;
    traffic.local?.hide();
    input.stop();
    hovered = '';
    events.hover('', 0, 0);
    clearHighlight();
    targetCamera.fov = seated ? (camera.aspect < 1 ? 76 : 65) : next.view === 'exterior' ? 42 : 34;
    if (seated && rec) {
      if (!world) return;
      cache.invalidate();
      world.place(rec,layout?.aisle?.bankShift);
      // The seat number changes a 1536 × 816 canvas. Rasterize and submit it
      // before descent instead of flushing the canvas at the roof threshold.
      world.update(0,instruments,controls,false,0)
      const display=world.screen.material.map
      if(controls.display && display)renderer.initTexture(display)
      schedule();
      targetCamera.position.fromArray(rec.camera);
      targetCamera.lookAt(look.fromArray(rec.look));
      neutral.setFromQuaternion(targetCamera.quaternion, 'YXZ');
      neutral.z = 0;
      // A portrait crop between the screen and window shows only the wall.
      if(rec.cabinClass && Math.abs(rec.camera[0])>=1.45+(layout?.aisle?.bankShift??0)){
        neutral.y=-Math.sign(rec.camera[0])*1.14
        neutral.x=-.085
      }
      if (camera.aspect < 0.83 && rec.cabinClass) {
        const windowSeat = Math.abs(rec.camera[0]) > 1.38+(layout?.aisle?.bankShift??0);
        neutral.y = windowSeat ? -Math.sign(rec.camera[0]) * 1.43 : 0;
        neutral.x = windowSeat ? -0.055 : -0.3;
      }
      targetCamera.quaternion.setFromEuler(neutral);
    } else fit(next.view === 'exterior' ? 'exterior' : 'cutaway');
    yaw = pitch = goalYaw = goalPitch = 0;
    const source = camera.position.clone(),
      to = targetCamera.position.clone(),
      distance = source.distanceTo(to);
    if (animate && !reduced() && (distance > 0.015 || camera.quaternion.angleTo(targetCamera.quaternion)>.001)) {
      let path: THREE.CurvePath<THREE.Vector3> | undefined;
      if (seated) {
        // Finish vertically in the seat's own clear column. A single curve
        // has no velocity kink at the old approach/overhead join.
        const high=to.clone().setY(Math.max(3.5,Math.min(7,source.y*.4)))
        const lift=source.clone().lerp(high,.54)
        lift.y=Math.max(4.2,source.y*.65)
        path=new THREE.CurvePath()
        path.add(new THREE.CubicBezierCurve3(source,lift,high,to))
      } else if ((source.y<3 && old.view!=='exterior') || old.view === 'seated' || old.view === 'ticket') {
        const lift = source.clone().add(new THREE.Vector3(0, 4.1, 0));
        path = new THREE.CurvePath();
        path.add(new THREE.CubicBezierCurve3(source, lift, to.clone().lerp(lift, 0.27), to));
      }
      path?.getLength();
      const began = performance.now();
      move = {
        began,
        previous: began,
        duration: seated ? 1320 : next.zone ? 1720 : 1080,
        from: source,
        to,
        fromQ: camera.quaternion.clone(),
        toQ: targetCamera.quaternion.clone(),
        startFov: camera.fov,
        endFov: targetCamera.fov,
        openFrom: shellOpen,
        openTo: toOpen,
        path,
        seatApproach: seated,
      };
      setMode('transition');
      shell(shellOpen, old.view==='seated' || old.view==='ticket');
      schedule();
    } else {
      move = undefined;
      camera.position.copy(to);
      cache.invalidate();
      camera.quaternion.copy(targetCamera.quaternion);
      camera.fov = targetCamera.fov;
      camera.updateProjectionMatrix();
      shell(toOpen, seated);
      setMode(next.view);
      render();
    }
  }
  function findSeat(e: PointerEvent) {
    if (mode !== 'cutaway' || state.view !== 'cutaway' || shellOpen < 0.98) return '';
    const r = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(pointer, camera);
    return seatBatches?.pick(ray.ray) || '';
  }
  function focusSeat(id: string) {
    if (mode !== 'cutaway') return;
    highlight(id);
    updatePool();
    schedule();
  }
  const life = new AbortController();
  const keyboard=(e:KeyboardEvent)=>{
    if(e.type==='keydown'&&(suspended || document.documentElement.classList.contains('break-open') || events.chatting?.()||document.querySelector('dialog[open]')||host.closest('[inert]'))) {traffic.blur();return;}
    if(e.type==='keydown'&&(e.metaKey||e.ctrlKey||e.altKey||
      (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true]'))))return;
    if(e.type==='keydown'&&e.repeat){if(traffic.moving&&e.code==='Space')e.preventDefault();return;}
    if(traffic.key(e.code,e.type==='keydown'))e.preventDefault();
  };
  window.addEventListener('keydown',keyboard,{signal:life.signal});
  window.addEventListener('keyup',keyboard,{signal:life.signal});
  window.addEventListener('blur',traffic.blur,{signal:life.signal});
  document.addEventListener('visibilitychange',traffic.blur,{signal:life.signal});
  renderer.domElement.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch' || e.buttons || mode !== 'cutaway') return;
      const id = findSeat(e);
      if (id !== hovered) {
        hovered = id;
        focusSeat(id);
      }
      const r = host.getBoundingClientRect();
      events.hover(id, e.clientX - r.left, e.clientY - r.top);
    },
    { signal: life.signal },
  );
  renderer.domElement.addEventListener(
    'pointerleave',
    () => {
      if (hovered) {
        hovered = '';
        events.hover('', 0, 0);
        focusSeat('');
      }
    },
    { signal: life.signal },
  );
  renderer.domElement.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||mode!=='cutaway')return
    hovered=findSeat(e)
    focusSeat(hovered)
    const r=host.getBoundingClientRect()
    events.hover(hovered,e.clientX-r.left,e.clientY-r.top)
  },{signal:life.signal})
  const input = bindLook(renderer.domElement, {
    hold:traffic.hold,release:traffic.release,
    enabled: () => touchEnabled && (mode === 'cutaway' || mode === 'seated'),
    drag(dx, dy) {
      if (mode !== 'seated') return;
      if(traffic.moving){traffic.drag(dx,dy);return;}
      goalYaw = THREE.MathUtils.clamp(goalYaw - dx * 0.005, -1.52 - neutral.y, 1.52 - neutral.y);
      goalPitch = THREE.MathUtils.clamp(goalPitch - dy * 0.004, -0.88, 0.92);
      schedule();
    },
    click(e) {
      const id = findSeat(e);
      if (id) events.pick(id);
    },
  });
  const resize = new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h || disposed) return;
    const ratio=Math.min(devicePixelRatio,1.5);
    if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio);
    still.clear()
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!move && root && (mode === 'exterior' || mode === 'cutaway')) chooseView(state, false);
    if (move && (state.view === 'exterior' || state.view === 'cutaway')) {
      targetCamera.fov = move.endFov;
      fit(state.view);
      move.to.copy(targetCamera.position);
      move.toQ.copy(targetCamera.quaternion);
      for (const curve of move.path?.curves ?? []) curve.updateArcLengths();
      move.path?.updateArcLengths();
    }
    if (paper) placePass(1);
    render();
  });
  renderer.domElement.addEventListener(
    'webglcontextrestored',
    () => {
      still.clear()
      cache.dispose();
      schedule();
    },
    { signal: life.signal },
  );
  resize.observe(host);
  renderer.domElement.addEventListener('webglcontextlost',()=>{
    events.tear(undefined);
    events.status('그래픽 연결이 끊겼습니다. 다시 시도하거나 텍스트 탑승권으로 계속할 수 있어요.',true);
  },{signal:life.signal});
  // Three's compileAsync timer dereferences disposed materials when a user
  // leaves mid-load. Submit compilation, then wait on a cancellable WebGL
  // fence instead. The scissored warm-up below still exercises every draw.
  async function linkPrograms(view:THREE.Camera,id:number){
    // The source chairs are hidden picking proxies. Compile the live
    // instances, not 72 additional non-instanced chairs. Yield between
    // material groups so progress, cancellation and navigation stay usable.
    const jobs:THREE.Object3D[]=[]
    scene.traverseVisible(o=>{if(o instanceof THREE.Mesh)jobs.push(o)})
    const batch=new THREE.Group()
    let start=performance.now()
    for(let i=0;i<jobs.length;i+=20){
      if(disposed || id!==version)return
      // A temporary draw list only. Never reparent the live model.
      // Group work to avoid a full light traversal for every seat part.
      batch.children=jobs.slice(i,i+20)
      renderer.compile(batch,view,scene)
      if(performance.now()-start>14){
        await new Promise(resolve=>setTimeout(resolve,0))
        start=performance.now()
      }
    }
    batch.children=[]
    // Submit existing maps while the driver links programs. The same texture
    // may be referenced by many seats. Never allocate another copy.
    const maps=new Set<THREE.Texture>()
    for(const obj of jobs){
      if(!(obj instanceof THREE.Mesh))continue
      for(const mat of ([] as THREE.Material[]).concat(obj.material))
        for(const value of Object.values(mat))
          if(value instanceof THREE.Texture && value.image && !value.isRenderTargetTexture)maps.add(value)
    }
    for(const texture of maps){
      if(disposed || id!==version)return
      renderer.initTexture(texture)
      if(performance.now()-start>12){
        await new Promise(resolve=>setTimeout(resolve,0))
        start=performance.now()
      }
    }
    mark('textures-submitted')
    // Three r179 exposes KHR completion on its program wrappers, but omits
    // that method in @types. Fall back to the draw fence on other revisions.
    const pending=()=>renderer.info.programs?.some(program=>{
      const p=program as unknown as {isReady?:()=>boolean}
      return p.isReady?.()===false
    })
    while(!disposed && id===version && pending())await new Promise(resolve=>setTimeout(resolve,16))
    // Chrome CPU profiling showed first-use uniform reflection dominating
    // the initial draw. Resolve it incrementally on compatible Three versions.
    for(const program of renderer.info.programs??[]){
      if(disposed || id!==version)return
      const linked=program as unknown as {getUniforms?:()=>unknown}
      linked.getUniforms?.()
      if(performance.now()-start>12){
        await new Promise(resolve=>setTimeout(resolve,0))
        start=performance.now()
      }
    }
    mark('uniforms-ready')
  }
  async function waitForGPU(id:number) {
    const gl=renderer.getContext() as WebGL2RenderingContext;
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if (!fence) return;
    const deadline=performance.now()+12000;
    gl.flush();
    try {
      while (!disposed && id===version && performance.now()<deadline &&
             gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED) {
        await new Promise(resolve=>setTimeout(resolve,12));
      }
    } finally {gl.deleteSync(fence);}
  }
  // Prepare both shader variants and upload textures before enabling seat input.
  // Only the small warm-up scissor is discarded. Live frames keep the full DPR.
  async function primeCabin(id:number) {
    const rec = seats.get('08A') ?? seats.values().next().value;
    if (!rec || !root) return;
    if (!world) {
      world = cabinWorld(() => {cache.invalidate();still.invalidate();schedule()});
      scene.add(world.group);
    }
    await world.ready;
    mark("world-loaded")
    if (disposed || id !== version) return;
    const probe=camera.clone()
    renderer.setScissor(0,0,2,2)
    for(const seat of new Set([rec,seats.get('01A'),seats.get('02A')])){
      if(!seat)continue
      world.place(seat,layout?.aisle?.bankShift)
      world.update(0,instruments,controls,true,0)
      probe.position.fromArray(seat.camera)
      probe.lookAt(new THREE.Vector3().fromArray(seat.look))
      probe.updateMatrixWorld()
      shell(1,true)
      backdrop.mesh.visible=false
      seatBatches?.prepare(probe)
      world.view.align(probe,null)
      if(seat===rec){
        await linkPrograms(probe,id)
        if(disposed || id!==version)return
        mark('interior-linked')
        shell(1,true)
        backdrop.mesh.visible=false
        seatBatches?.prepare(probe)
        world.view.align(probe,null)
      }
      const bg=scene.background
      scene.background=null
      renderer.setScissorTest(true)
      try {renderer.render(scene,probe);mark('probe-'+seat.seatId)}
      finally {
        renderer.setScissorTest(false)
        scene.background=bg
        shell(0,false)
      }
      await waitForGPU(id)
      if(disposed || id!==version)return
    }
    shell(1,false)
    // Draw the cutaway once too, so opening it doesn't upload hidden seats.
    fit('cutaway');
    seatBatches?.prepare(targetCamera);
    const passenger=traffic.local;
    passenger?.pose(rec, 0.5, targetCamera.position);
    renderer.setScissorTest(true);
    try {renderer.render(scene,targetCamera);}
    finally {passenger?.hide();renderer.setScissorTest(false);shell(0,false);}
    // A submitted warm-up draw can still be uploading textures on an integrated
    // GPU. Poll a fence without gl.finish or a CPU readback. Yield to input and
    // bound this wait if the browser throttles a background tab.
    await waitForGPU(id);
  }
  async function setAsset(name: string) {
    const id = ++version;
    clearPassenger();
    const ready = name === premiumAsset ? preparePassenger() : undefined;
    asset = name;
    warmingInterior=false
    preparing = true;
    move = undefined;
    events.status('기체를 준비하고 있습니다…');
    if (!skyPromise)
      skyPromise = Promise.all(['/media/cabin-sky.jpg','/media/archipelago-75.webp'].map(url=>new THREE.TextureLoader().loadAsync(url)))
        .then(([t,bank]) => {
          if (disposed) {
            bank.dispose();
            t.dispose();
            return;
          }
          backdrop.set(t,bank);
          still.invalidate();
          lighting.reflect(t);
          render();
        })
        .catch(() => {});
    let loaded: THREE.Object3D | undefined;
    try {
      const levels=name===premiumAsset?fetch('/models/cabin-distance.bin').then(r=>r.ok?r.arrayBuffer():undefined).catch(()=>undefined):undefined
      const [gltf,manifest,indices] = await Promise.all([aircraftModel(name), name.startsWith('aircraft-cabin') ? cabinLayout(name) : undefined,levels]);
      mark('parsed')
      loaded = gltf.scene;
      await skyPromise;
      if (disposed || id !== version) {
        release(loaded);
        return;
      }
      clearHighlight();
      if (root) {
        scene.remove(root);
        release(root);
      }
      root = loaded;
      partitions.length=0
      seatBacks.length=0
      root.traverse(o=>{
        if(o instanceof THREE.Mesh && /partition|bulkhead|privacy|divider/i.test(o.name))partitions.push(o)
      })
      layout = manifest;
      scene.add(root);
      root.updateMatrixWorld(true);
      seats.clear();
      seatIds.clear();
      seatRoots.length = 0;
      for (const s of manifest?.seats ?? []) {
        if(name===premiumAsset && classOf(s.seatId)!==s.cabinClass)throw Error('Cabin layout mismatch')
        seats.set(s.seatId, s);
        const node = root.getObjectByName(s.seatNode) || root.getObjectByName('Seat_' + s.seatId);
        if (node) {
          seatIds.set(node, s.seatId);
          seatRoots.push(node);
          const cushion=node.getObjectByName('Bolster_'+s.seatId)
          const trim=node.getObjectByName('Finish_'+s.seatId)
          if(cushion && trim && events.project) {
            const bounds=new THREE.Box3().setFromObject(cushion)
            bounds.max.y=Math.max(bounds.max.y,new THREE.Box3().setFromObject(trim).max.y)
            seatBacks.push(bounds)
          }
        }
      }
      const nodes = (names: string[] | undefined) =>
        (names ?? []).map((n) => root!.getObjectByName(n)).filter((v): v is THREE.Object3D => !!v);
      const spec = manifest?.cinematic;
      covers = nodes(spec?.canopyNodes);
      rim = nodes(spec?.cutRimNodes);
      inside = nodes(spec?.seatedOnlyNodes ?? ['CabinClosed_Ceiling', 'CabinClosed_Bulkheads']);
      outside = nodes(spec?.seatedHideNodes);
      const box = new THREE.Box3().setFromObject(root);
      box.getCenter(center);
      shellMaterials.clear();
      const copy = new Map<THREE.Material, THREE.Material>();
      for (const group of covers)
        group.traverse((n) => {
          if (n instanceof THREE.Mesh) {
            const mat = (m: THREE.Material) => {
              let v = copy.get(m);
              if (!v) {
                v = m.clone();
                v.transparent = true;
                copy.set(m, v);
                shellMaterials.set(v, v.opacity);
              }
              return v;
            };
            n.material = Array.isArray(n.material) ? n.material.map(mat) : mat(n.material);
          }
        });
      // Only the airframe defines the silhouette. Exclude nested seat trim too.
      const internal=new Set<THREE.Object3D>()
      for(const seat of seatRoots)seat.traverse(n=>internal.add(n))
      const stride = (count: number) => Math.max(1, Math.floor(count / 160));
      let count = 0;
      root.traverse((n) => {
        if (!(n instanceof THREE.Mesh) || internal.has(n)) return;
        const size = n.geometry.getAttribute('position')?.count ?? 0;
        count += Math.ceil(size / stride(size));
      });
      samples = new Float64Array(count * 3);
      const point = new THREE.Vector3();
      let cursor = 0;
      root.traverse((n) => {
        if (!(n instanceof THREE.Mesh) || internal.has(n)) return;
        const pos = n.geometry.getAttribute('position');
        if (!pos) return;
        const step = stride(pos.count);
        for (let i = 0; i < pos.count; i += step) {
          point.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld).sub(center);
          point.toArray(samples, cursor);
          cursor += 3;
        }
      });
      // Bake soft contact falloff into one shared alpha texture per cabin.
      const pad = document.createElement('canvas');
      pad.width = pad.height = 64;
      const c = pad.getContext('2d')!,
        fade = c.createRadialGradient(32, 32, 2, 32, 32, 32);
      fade.addColorStop(0, '#140d12db');
      fade.addColorStop(.38, '#140d1299');
      fade.addColorStop(.72, '#140d1235');
      fade.addColorStop(1, '#09070700');
      c.fillStyle = fade;
      c.fillRect(0, 0, 64, 64);
      const shadows = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(pad),
          transparent: true,
          depthWrite: false,
        }),
        seats.size,
      );
      let index = 0;
      for (const r of seats.values()) {
        const o = new THREE.Object3D();
        o.rotation.x = -Math.PI / 2;
        o.scale.set(r.cabinClass === 'First' ? 1.78 : r.cabinClass === 'Business' ? 1.16 : .94, 1.15, 1);
        o.position.set(r.camera[0], 0.022, r.camera[2]);
        o.updateMatrix();
        shadows.setMatrixAt(index++, o.matrix);
      }
      root.add(shadows);
      seatBatches = batchCabinSeats(root, seatIds, windowRanges(root,distanceIndices(indices,(manifest as {sha256?:string}|undefined)?.sha256)));
      if (name === 'aircraft-cabin-studio' && !root.getObjectByName('CabinBlankLiners')) installSeams(root);
      lighting.install(
        root,
        [...seats.values()].map((s) => s.windowZ ?? s.camera[2]),
        layout?.aisle?.bankShift,
      );
      mark('batched')
      await ready;
      if (disposed || id !== version) return;
      // Texture callbacks can repaint before preparation completes. Give those
      // paints a valid exterior camera instead of the default origin in the hull.
      targetCamera.fov = 42;
      fit('exterior');
      camera.position.copy(targetCamera.position);
      camera.quaternion.copy(targetCamera.quaternion);
      camera.fov = 42;
      camera.updateProjectionMatrix();
      shell(0, false);
      // Queue shader linking, then yield while Chrome's parallel compiler runs.
      // A page exit can dispose the materials while waiting, so only inspect
      // the live program list and check ownership before each poll.
      seatBatches?.prepare(camera)
      await linkPrograms(camera,id)
      if(disposed || id!==version)return
      mark('linked')
      render(true);
      mark('exterior')
      warmingInterior=true
      try {await primeCabin(id)}
      finally {if(id===version)warmingInterior=false}
      if (disposed || id !== version) return;
      mark('ready')
      preparing = false;
      chooseView(state, state.view === 'cutaway');
      schedule();
      if (state.view === 'ticket' && requestedPass) void setTicket(requestedPass);
      events.status('');
    } catch {
      if (loaded && loaded !== root) release(loaded);
      if (!disposed && id === version)
        events.status('기체를 불러오지 못했습니다. 좌석표와 텍스트 탑승권으로 계속할 수 있어요.',true);
    }
  }
  async function setTicket(data: PassDetails | undefined) {
    requestedPass = data;
    if (!data) {
      if (paper || ticketBusy) removePass();
      return;
    }
    if (!root || mode !== 'ticket') return;
    const key = JSON.stringify(data);
    if (key === paperKey) return;
    removePass();
    const id = ++paperEpoch;
    paperKey = key;
    ticketBusy = true;
    let loaded: THREE.Object3D | undefined;
    try {
      loaded = (await aircraftModel('boarding-pass')).scene;
      if (disposed || id !== paperEpoch || state.view !== 'ticket') {
        release(loaded);
        return;
      }
      paper = prepareTicket(loaded, data);
      holder.add(loaded);
      displayed=tearProgress; released=0;
      paper.update(tearProgress);
      paperStart = performance.now();
      placePass(reduced() ? 1 : 0);
      schedule();
    } catch {
      if (loaded && loaded !== paper?.root) release(loaded);
      if (id === paperEpoch)
          events.status('3D 탑승권을 불러오지 못했습니다. 텍스트 탑승권의 절취 버튼을 사용할 수 있어요.',true);
    } finally {
      if (id === paperEpoch) ticketBusy = false;
    }
  }
  return {
    setAsset,
    stand(){
      const s=seats.get(state.seat);
      if(!s||!layout?.aisle||mode!=='seated'||move||preparing)return false;
      input.stop();goalYaw=yaw;goalPitch=pitch;
      return traffic.stand(s,layout.aisle);
    },
    suspend(value:boolean){
      suspended=value;traffic.blur();input.stop();
      if(!value){lastFrame=performance.now();schedule();}
    },
    resume(p:BodyPose){
      const s=seats.get(state.seat);
      return !!s && !!layout?.aisle && mode==='seated' && !move && !preparing && traffic.resume(s,layout.aisle,p);
    },
    returnHome:traffic.back,restoreSeat:traffic.restoreSeat,
    changing:traffic.redress,
    nearExit(){
      const a=layout?.exit,p=traffic.pose,node=a&&root?.getObjectByName(a.anchor);
      if(!a||!node||!p)return false;
      const v=node.getWorldPosition(new THREE.Vector3());
      return Math.hypot(p.x-v.x,p.z-v.z)<=a.reach;
    },
    stopKeys:traffic.blur,
    walkKey:traffic.key,
    neighbours:traffic.sync,
    position(){
      const s=seats.get(state.seat);
      return s&&!preparing?(traffic.pose??seatPose(s)):undefined;
    },
    clearPassenger,
    chooseView,
    accent,reserved,
    interrupt(){
      traffic.blur();
      move=undefined
      input.stop()
      clearHighlight()
      events.hover('',0,0)
      schedule()
    },
    setTicket,
    focusSeat,
    resetLook,
    face,
    restPreview() {
      sideView = false;
      input.stop();
      removePass();
      chooseView({ view: 'exterior', seat: '' }, false);
      cancelAnimationFrame(raf);
      raf = 0;
    },
    inspectWindows(value: boolean) {
      if (mode !== 'exterior') return;
      sideView = value;
      chooseView({ ...state }, true, true);
    },
    zoom(value: boolean) {
      if (mode !== 'cutaway') return;
      closeUp = value;
      chooseView({ ...state });
    },
    configure(c: Controls, g: Instruments) {
      still.invalidate();
      controls = c;
      instruments = g;
      schedule();
    },
    setPhase(value: string) {
      still.invalidate();
      phase = value;
      shell(shellOpen, mode === 'seated' || mode === 'ticket');
      schedule();
    },
    setProgress(v: number) {
      if(v===1 && tearProgress!==1)releaseStart=performance.now();
      tearProgress = v;
      if(v===0 && paper){displayed=released=0;paper.update(0);paper.separate(0)}
      schedule();
    },
    retry() {
      if (state.view === 'ticket') paperKey = '';
      return setAsset(asset);
    },
    dispose() {
      if (disposed) return;
      const retiring: Releasable[] | undefined =
        mode === 'ticket' && tearProgress === 1 ? [] : undefined;
      disposed = true;
      if (cabinFrame) gl.deleteSync(cabinFrame);
      window.clearInterval(skyTick);
      clearPassenger();
      ++version;
      cancelAnimationFrame(raf);
      input.dispose();
      life.abort();
      resize.disconnect();
      removePass();
      clearHighlight();
      if (root) release(root, retiring);
      if (world) {
        world.dispose();
        release(world.group, retiring);
      }
      scene.clear();
      scene.background = null;
      scene.environment = null;
      root = undefined;
      seatBatches = undefined;
      seats.clear();
      seatRoots.length = 0;
      seatIds.clear();
      shellMaterials.clear();
      samples = new Float64Array(0);
      covers = [];
      inside = [];
      outside = [];
      rim = [];
      still.dispose()
      backdrop.dispose();
      cache.dispose();
      renderer.domElement.remove();
      // Dispose the renderer last so Three still owns the release listeners.
      if (retiring) {
        retiring.push(environment, renderer);
        retire(retiring);
      } else {
        environment.dispose();
        renderer.dispose();
      }
    },
  };
}
