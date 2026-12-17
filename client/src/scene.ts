import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parseModel, roomFile, surround } from './roomAssets'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Layout, Seat, Vec3, Membership } from './types';
import { bindLook } from './look';
import { stridePose } from './stridePose';
import { passable, slide, walkingInput } from './walk';
import { ease, RoomHeading, shortest } from './roomHeading';
import { headAnchor, type Anchor, type Project } from './headAnchor'
import { roomCollision } from './roomCollision';
import { batchTrims, distanceModels } from './avatarDistance';
import { avatarAsset, crewKind, dresser, type Outfit } from './wardrobe';
export async function createRoomScene(
  host: HTMLElement,
  layout: Layout,
  signal: AbortSignal,
  controls: { enabled: () => boolean; preview: boolean; project?:Project },
) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  if (localStorage.getItem('0km:room:quality') === 'low') renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  let highQuality = localStorage.getItem('0km:room:quality') !== 'low';
  renderer.shadowMap.enabled = highQuality;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  let nextShadowFrame = 0, restShadow=false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.replaceChildren(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(57, 1, 0.04, 320);
  scene.background = new THREE.Color(layout.slug === 'gwangalli-ocean' ? 0xb0cdd6 : 0xf1c8a1);
  const coastal=layout.slug==='gwangalli-ocean'
  const gallery=layout.slug==='louvre-secret-study'
  scene.add(new THREE.HemisphereLight(coastal?0xe9f4ff:0xfff2df, coastal?0xc2b8a5:0xaf9880, 1.88));
  const sun = new THREE.DirectionalLight(coastal?0xfff0d5:0xffdfb9, 2.14);
  sun.position.set(-9, 12, 6);
  sun.castShadow = highQuality;
  const bounds = layout.walkBounds,
    cx = (bounds.minX + bounds.maxX) / 2,
    cz = (bounds.minZ + bounds.maxZ) / 2;
  const extent = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 0.74 + 3;
  sun.position.set(cx-9, gallery?17:12, cz+(gallery?8:-14));
  sun.target.position.set(cx, 0, cz);
  Object.assign(sun.shadow.camera, {
    left: -extent,
    right: extent,
    top: extent,
    bottom: -extent,
    near: 0.5,
    far: 65,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.017;
  sun.shadow.bias = -0.00018;
  scene.add(sun, sun.target);
  const contactCanvas = document.createElement('canvas');
  contactCanvas.width = contactCanvas.height = 64;
  const brush = contactCanvas.getContext('2d')!,
    gradient = brush.createRadialGradient(32, 32, 3, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(37,26,21,.44)');
  gradient.addColorStop(0.55, 'rgba(37,26,21,.21)');
  gradient.addColorStop(1, 'rgba(37,26,21,0)');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, 64, 64);
  const contactMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(contactCanvas),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const contactGeo = new THREE.PlaneGeometry(0.68, 0.55);
  contactGeo.rotateX(-Math.PI / 2);

  const levels = distanceModels();
  const loader = new GLTFLoader(),
    avatars = new Map<
      string,
      {
        model: THREE.Object3D;
        head: Anchor;
        unbatch: () => void;
        height: number;
        stride: number;
        girth: number;
        detail: (distanceSq: number) => void;
        mixer: THREE.AnimationMixer;
        contact: THREE.Mesh;
        seatId: string;
        previousSeat?: Seat;
        changedAt: number;
        action?: THREE.AnimationAction;
        mode?: string;
        from: THREE.Vector3;
        to: THREE.Vector3;
        at: number;
        interval: number;
        dress: ReturnType<typeof dresser>;
        outfit?: string | null;
        style: Outfit;
        lastPosition: THREE.Vector3;
        lastYaw: number;
        animationTime: number;
        speed: number;
        stridePose: ReturnType<typeof stridePose>;
        run:number;
      }
    >();
  const models=new Map<string,Awaited<ReturnType<GLTFLoader['loadAsync']>>>()
  const pending=new Set<string>()
  const appearances=new Map<string,Outfit>()
  function requestActor(id:string){
    if(models.has(id)||pending.has(id))return
    pending.add(id)
    parseModel(loader,avatarAsset(id)).then(g=>{
      if(!active){releaseResources(g.scene);return}
      models.set(id,g)
      pending.delete(id)
    }).catch(()=>{setTimeout(()=>pending.delete(id),3500)})
  }
  let active = true;
  let cleanupInput: (() => void) | undefined;
  function releaseResources(...roots: THREE.Object3D[]) {
    const resources = new Set<{ dispose: () => void }>();
    for (const root of roots)
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        resources.add(o.geometry);
        if (o instanceof THREE.SkinnedMesh) resources.add(o.skeleton);
        for (const mat of ([] as THREE.Material[]).concat(o.material)) {
          resources.add(mat);
          for (const value of Object.values(mat))
            if (value instanceof THREE.Texture) resources.add(value);
        }
      });
    for (const resource of resources) resource.dispose();
  }
  const observer = new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
  });
  observer.observe(host);
  function dispose() {
    if (!active) return;
    active = false;
    cleanupInput?.();
    for (const actor of avatars.values()) {
      actor.mixer.stopAllAction();
      actor.unbatch(); actor.dress.dispose();
      actor.mixer.uncacheRoot(actor.model);
    }
    observer.disconnect();
    levels.dispose();
    renderer.setAnimationLoop(null);
    releaseResources(scene, ...Array.from(models.values(),g=>g.scene));
    contactMat.map?.dispose();
    contactMat.dispose();
    contactGeo.dispose();
    sun.shadow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }
  signal.addEventListener('abort', dispose, { once: true });
  let model: THREE.Object3D;
  try {
    const [main,extra]=await Promise.allSettled([
      parseModel(loader,roomFile(layout.slug)),
      layout.slug==='louvre-secret-study'?Promise.resolve(null):parseModel(loader,surround)
    ])
    const envelope=extra.status==='fulfilled'?extra.value?.scene:undefined
    if(main.status==='rejected'||signal.aborted){
      if(envelope)releaseResources(envelope)
      if(main.status==='fulfilled')releaseResources(main.value.scene)
      throw new Error('공간을 닫았습니다.')
    }
    model=main.value.scene
    const dome=envelope?.getObjectByName('AtlasSurround')
    if(envelope && dome instanceof THREE.Mesh){
      let artwork:THREE.Mesh|undefined
      model.traverse(o=>{if(o instanceof THREE.Mesh && o.material.name?.startsWith('Commissioned landscape')) artwork=o})
      if(artwork&&!Array.isArray(artwork.material)){
        // One packed landscape, projected onto the Blender shell. Keep the
        // immutable room root and all seat, door and collider nodes untouched.
        const original=artwork.material
        dome.material.dispose()
        dome.material=original
        original.side=THREE.DoubleSide
        const shift=layout.slug==='hangang-sunset'?4.65:layout.slug==='eiffel-atelier'?0:2.85
        const uv=dome.geometry.getAttribute('uv')
        for(let i=0;i<uv.count;i++){
          const v=uv.getY(i),eye=1-(1.21+23.9-2.85)/51.4
          const target=eye+(shift-2.85)/51.4
          uv.setY(i,v<eye?v*target/eye:target+(v-eye)*(1-target)/(1-eye))
        }
        artwork.removeFromParent()
        artwork.geometry.dispose()
        const windowPane=envelope.getObjectByName('Low_iron_glazing')??envelope.getObjectByName('Low iron glazing')
        if(windowPane instanceof THREE.Mesh){
          Object.assign(windowPane.material,{transparent:true,opacity:.035,depthWrite:false,side:THREE.FrontSide})
          windowPane.renderOrder=1
        }
        model.add(envelope)
      }else releaseResources(envelope)
    }else if(envelope)releaseResources(envelope)
    scene.add(model);
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.receiveShadow = o!==dome && o.name!=='Low_iron_glazing';
        // The cafe exporter batches tables and chairs by material. Their
        // mesh names no longer contain "Chair" or "Table".
        const finish = Array.isArray(o.material) ? '' : o.material.name;
        if (/timber|upholstery|brass/i.test(finish)&&o.material.map)o.material.map.anisotropy=4
        o.castShadow =
          /upholstery|blackened steel|book linen|burnished brass|speckled porcelain/i.test(
            finish,
          ) ||
          /^(Chair|Table|Desk|Booth|Door|Toilet|Stall|Partition|Furniture|Sofa|Bench)/i.test(
            o.name,
          );
      }
      if (/^(NavMesh|Collider_)/.test(o.name)) o.visible = false;
      if (!/^(Desk_|Door_)/.test(o.name)) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
    });
    model.updateMatrixWorld(true);
    // Start the standard material programs while room events are being bound.
    if(renderer.extensions.has('KHR_parallel_shader_compile'))
      await renderer.compileAsync(scene,camera)
    if(signal.aborted)throw Error('공간을 닫았습니다.')
  } catch (e) {
    dispose();
    throw e;
  }
  const pos = new THREE.Vector3(...layout.spawn),
    look = new THREE.Vector3(),
    next = new THREE.Vector3(),
    clock = new THREE.Clock();
  let seated: Seat | undefined,
    members: Membership[] = [],
    selfId = '',
    facing = 0,
    snapCamera = true,
    previousSeat: Seat | undefined,
    seatChangedAt = -Infinity;
  const booths = new Map<
    string,
    {
      seat: Seat;
      door?: THREE.Object3D;
      desk?: THREE.Object3D;
      owner: string;
      began: number;
      leaving: boolean;
    }
  >();
  for (const seat of layout.seats) {
    if (!seat.deskNode || !seat.doorNode) continue;
    booths.set(seat.seatId, {
      seat,
      door: model.getObjectByName(seat.doorNode),
      desk: model.getObjectByName(seat.deskNode),
      owner: '',
      began: 0,
      leaving: false,
    });
  }
  let hasSnapshot = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const portion = (t: number, start: number, end: number) =>
    Math.max(0, Math.min(1, (t - start) / (end - start)));
  function boothTime(id: string) {
    const b = booths.get(id);
    return b?.began && !reduced ? (performance.now() - b.began) / 1000 : 5;
  }
  function animateBooths() {
    for (const [id, b] of booths) {
      const t = boothTime(id),
        s = b.seat;
      const open = b.owner
        ? portion(t, 0, 0.3) * (1 - portion(t, 2.42, 2.78))
        : b.leaving
          ? portion(t, 0, 0.22) * (1 - portion(t, 2.1, 2.45))
          : 0;
      const deployed = b.owner ? portion(t, 2.08, 2.38) : b.leaving ? 1 - portion(t, 0, 0.38) : 0;
      if (b.door)
        b.door.rotation.y = THREE.MathUtils.lerp(s.doorClosedY ?? 0, s.doorOpenY ?? 1.36, open);
      if (b.desk)
        b.desk.rotation.x = THREE.MathUtils.lerp(
          s.deskFoldedX ?? -1.5,
          s.deskDeployedX ?? 0,
          deployed,
        );
    }
  }
  const seats = new Map(layout.seats.map((s) => [s.seatId, s]));
  const visual = pos.clone(),
    estimate = pos.clone(),
    desired = pos.clone(),
    target = new THREE.Vector3(),
    boothStart = new THREE.Vector3();
  const selfInput = new THREE.Vector2(),
    origin: Vec3 = [0, 0, 0],
    candidate: Vec3 = [0, 0, 0];
  const neutral = new THREE.Euler(0, 0, 0, 'YXZ');
  const heading = new RoomHeading();
  const clipBoom = roomCollision(model, bounds);
  function findHead(id:string){
    const actor=avatars.get(id)
    return actor?.model.visible ? actor.head : undefined
  }
  const blocked=(origin:THREE.Vector3, direction:THREE.Vector3, length:number)=>
    clipBoom(origin,direction,.012,length)<length-.045

  const pivot = new THREE.Vector3(),
    boom = new THREE.Vector3();
  const lastPivot = new THREE.Vector3(),
    lastBoom = new THREE.Vector3();
  const ahead = new THREE.Vector3(),
    aheadDirection = new THREE.Vector3();
  let distance = 3.15;
  let previousRadius = 0,
    previousSafe = 0;
  let serverAt = performance.now(),
    seatYaw = 0,
    pitch = 0;
  function clearPath(from: THREE.Vector3, to: THREE.Vector3) {
    origin[0] = from.x;
    origin[1] = from.y;
    origin[2] = from.z;
    candidate[0] = to.x;
    candidate[1] = to.y;
    candidate[2] = to.z;
    return passable(origin, candidate, layout);
  }
  let jumpStart=-Infinity, running=false
  function predict(dt: number, now: number) {
    if (seated) {
      visual.copy(pos);
      return;
    }
    // Local previews already integrate input each frame. Predicting them like
    // network snapshots used to pull the avatar backwards on key release.
    if (controls.preview) {
      visual.lerp(pos, reduced ? 1 : 1 - Math.exp(-24 * dt));
      return;
    }
    const lead = Math.min(0.22, (now - serverAt) / 1000) * 2.4;
    estimate.set(pos.x + selfInput.x * lead, pos.y, pos.z + selfInput.y * lead);
    if (!clearPath(pos, estimate)) estimate.copy(pos);
    desired.set(visual.x + selfInput.x * 2.4 * dt, pos.y, visual.z + selfInput.y * 2.4 * dt);
    if (!clearPath(visual, desired))
      desired.fromArray(slide(origin, selfInput.x * 2.4 * dt, selfInput.y * 2.4 * dt, layout));
    desired.lerp(estimate, 1 - Math.exp(-7 * dt));
    if (visual.distanceToSquared(pos) > 4) visual.copy(pos);
    else if (!clearPath(visual, desired))
      visual.fromArray(slide(origin, desired.x - visual.x, desired.z - visual.z, layout));
    else visual.copy(desired);
  }
  const input = bindLook(renderer.domElement, {
    enabled: () => active && controls.enabled(),
    hold() {
      if (!seated) heading.hold();
    },
    release() {
      heading.release();
    },
    drag(dx, dy) {
      if (seated) {
        seatYaw = THREE.MathUtils.clamp(seatYaw - dx * 0.005, -1.7, 1.7);
        pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -0.72, 0.85);
      } else {
        heading.drag(dx, dy);
      }
    },
  });
  cleanupInput = input.dispose;
  const seatCameraStart = new THREE.Vector3(),
    seatRotationStart = new THREE.Quaternion(),
    entrance = new THREE.Vector3();
  let distantSeat = false;
  let closeToHead = false;
  const frustum=new THREE.Frustum(),projection=new THREE.Matrix4()
  const boundsActor=new THREE.Sphere(new THREE.Vector3(),1.31)
  function updateMember(m: Membership, delta: number, now: number) {
    const style=appearances.get(m.userId)??{kind:'boy'}
    const modelId=crewKind(style.kind)
    const avatarTemplate=models.get(modelId)
    if(!avatarTemplate){requestActor(modelId);return}
    const clipLength = (name: string) => avatarTemplate.animations.find(a=>a.name===name)?.duration ?? .9
    let actor=avatars.get(m.userId)
    if(actor&&crewKind(actor.style.kind)!==modelId){
      actor.mixer.stopAllAction();actor.mixer.uncacheRoot(actor.model);actor.unbatch(); actor.dress.dispose()
      actor.model.traverse(n=>{if(n instanceof THREE.SkinnedMesh)n.skeleton.dispose()})
      scene.remove(actor.model,actor.contact);avatars.delete(m.userId);actor=undefined
      if(m.userId===selfId)localPrepared=false
    }
    if (!actor) {
      const obj = clone(avatarTemplate.scene);
      let shared: THREE.Skeleton | undefined;
      obj.traverse((n) => {
        if (n instanceof THREE.Mesh) n.castShadow = true;
        if (n instanceof THREE.SkinnedMesh) {
          if (
            shared &&
            shared.bones.length === n.skeleton.bones.length &&
            shared.bones.every((b, i) => b === n.skeleton.bones[i])
          )
            n.skeleton = shared;
          else shared = n.skeleton;
          n.frustumCulled = false;
        }
      });
      const contact = new THREE.Mesh(contactGeo, contactMat);
      scene.add(contact, obj);
      obj.position.fromArray(m.position);
      const dimensions=obj.getObjectByName('Study_rig')?.userData
      actor = {
        height:Number(dimensions?.height)||1.88,
        stride:Number(dimensions?.stride)||1.12,
        girth:({croc:.548,leopard:.505,hamster:.537,sheep:.524,gecko:.478,snow:.531,beagle:.457,siam:.421,boy:.414,girl:.406,giraffe:.362} as Record<string,number>)[modelId] || .4,
        model: obj,
        head: headAnchor(obj),
        detail: () => {},
        unbatch: () => {},
        contact,
        seatId: m.seatId ?? '',
        changedAt: -Infinity,
        mixer: new THREE.AnimationMixer(obj),
        from: obj.position.clone(),
        to: obj.position.clone(),
        at: now,
        interval: 150,
        dress: dresser(obj),
        style: {},
        lastPosition: obj.position.clone(),
        lastYaw: 0,
        animationTime: 0,
        speed: 0,
        stridePose: stridePose(obj),
        run:0,
      };
      avatars.set(m.userId, actor);
      obj.position.fromArray(m.position);
    }
    if (actor.outfit !== m.outfit || !actor.style.kind) {
      actor.outfit = m.outfit;
      actor.style = style
      actor.detail(0);
      actor.unbatch();
      actor.dress.apply(actor.style);
      actor.head.fit()
      const current=actor
      void current.dress.ready.then(ok=>{
        if(!ok||avatars.get(m.userId)!==current||current.style!==style)return
        current.unbatch=batchTrims(current.model)
        current.detail=levels.bind(current.model)
      })
    }
    const seat = seats.get(m.seatId ?? '');
    const id = m.seatId ?? '';
    if (id !== actor.seatId) {
      actor.previousSeat = seats.get(actor.seatId);
      actor.seatId = id;
      actor.changedAt = now;
    }
    const elapsed = reduced ? 8 : (now - actor.changedAt) / 1000;
    const fixture = seat ?? actor.previousSeat;
    const kind = fixture?.seatPoseType ?? 'CHAIR';
    const enter =
      kind === 'SQUAT' ? 'SquatDown' : kind === 'TOILET_SEATED' ? 'ToiletSitDown' : 'SitDown';
    const hold =
      kind === 'SQUAT' ? 'SquatStudy' : kind === 'TOILET_SEATED' ? 'ToiletStudy' : 'Study';
    const rise =
      kind === 'SQUAT' ? 'SquatUp' : kind === 'TOILET_SEATED' ? 'ToiletStandUp' : 'StandUp';
    const align = seat?.doorNode ? 0.78 : 0.42;
    const own = m.userId === selfId;
    if (own && !seat && selfInput.lengthSq() > 0) actor.previousSeat = undefined;
    const leaving = !seat && !!actor.previousSeat && elapsed < clipLength(rise) + 0.65;
    const anchor =
      fixture?.poseRoot ?? (fixture ? ([fixture.sit[0], 0, fixture.sit[2]] as Vec3) : m.position);
    target.fromArray(seat ? anchor : m.position);
    if (seat && elapsed < align) {
      target.lerpVectors(
        boothStart.fromArray(seat.interact),
        target,
        portion(elapsed, seat.doorNode ? 0.27 : 0, align),
      );
    } else if (leaving) {
      target.lerpVectors(
        boothStart.fromArray(anchor),
        target,
        portion(elapsed, clipLength(rise), clipLength(rise) + 0.65),
      );
    }
    if (!actor.to.equals(target)) {
      actor.from.copy(actor.model.position);
      actor.to.copy(target);
      actor.interval = THREE.MathUtils.clamp(now - actor.at, 65, 230);
      actor.at = now;
    }
    const progress = Math.min(1, (now - actor.at) / actor.interval);
    const walking =
      !seat &&
      (own
        ? selfInput.lengthSq() > 0.001
        : progress < 1 && actor.from.distanceToSquared(actor.to) > 0.0002);
    if (seat)
      actor.model.rotation.y +=
        shortest(seat.yaw - actor.model.rotation.y) *
        (reduced || elapsed > 1 ? 1 : 1 - Math.exp(-14 * delta));
    else if (own) actor.model.rotation.y = heading.body;
    else if (typeof m.yaw === 'number')
      actor.model.rotation.y +=
        shortest(m.yaw - actor.model.rotation.y) * (1 - Math.exp(-15 * delta));
    else if (walking) {
      const yaw = Math.atan2(actor.from.x - actor.to.x, actor.from.z - actor.to.z);
      actor.model.rotation.y +=
        shortest(yaw - actor.model.rotation.y) * (1 - Math.exp(-15 * delta));
    }
    if (own && !seat && !leaving) actor.model.position.copy(visual);
    else actor.model.position.lerpVectors(actor.from, actor.to, progress);
    // Near a wall the camera can be closer than the avatar's head. Keep the
    // sight line clear, also while passing through the eye point on standing.
    if (own) {
      const range = Math.hypot(camera.position.x - actor.model.position.x,
        camera.position.z - actor.model.position.z);
      // In portrait a wall can push the hair across the entire screen well
      // before the lens touches it. Use the projected width of the SD head.
      // Separate enter/leave thresholds prevent flicker at furniture edges.
      const halfWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
      // A wide viewport can still have most of its height covered by hair
      // when the camera retracts behind a table. Bound both projections.
      const halfHeight = halfWidth / camera.aspect;
      const limit = Math.min(2.35, Math.max(.62, .40 / (.85 * halfWidth), .40 / (.61 * halfHeight)));
      closeToHead = range < limit + (closeToHead ? .12 : 0);
    }
    actor.model.visible = !own || (!closeToHead && (!seated || elapsed < 0.55));
    if(!own){
      boundsActor.center.copy(actor.model.position);boundsActor.center.y+=actor.height*.5
      boundsActor.radius=Math.hypot(actor.height*.5,.824)
      actor.model.visible=frustum.intersectsSphere(boundsActor)
    }
    actor.contact.position.set(
      actor.model.position.x,
      Math.max(0, actor.model.position.y) + 0.012,
      actor.model.position.z,
    );
    actor.contact.visible = actor.model.visible;
    const turn =
      Math.abs(shortest(actor.model.rotation.y - actor.lastYaw)) / Math.max(0.001, delta);
    actor.lastYaw = actor.model.rotation.y;
    const vx = actor.model.position.x - actor.lastPosition.x,
      vz = actor.model.position.z - actor.lastPosition.z;
    const speed = Math.min(4.2, Math.hypot(vx, vz) / Math.max(delta, 0.001));
    actor.speed += (speed - actor.speed) * (1 - Math.exp(-16 * delta));
    actor.lastPosition.copy(actor.model.position);
    const mode = seat
      ? elapsed < align
        ? 'Align'
        : elapsed < align + clipLength(enter)
          ? enter
          : kind === 'CHAIR' && m.studyState !== 'PAUSED'
            ? actor.style.study || hold
            : hold
      : leaving
        ? elapsed < clipLength(rise)
          ? rise
          : 'Walk'
        : actor.speed > 0.09
          ? 'Walk'
          : turn > 0.18
            ? 'Turn'
            : 'Idle';
    if (mode !== actor.mode) {
      // Each character uses its own limb lengths and inverse kinematics.
      const clip = avatarTemplate.animations.find(a => a.name === mode);
      if (clip) {
        const action = actor.mixer.clipAction(clip);
        actor.action?.fadeOut(0.12);
        const oneShot = [enter, rise, 'Align'].includes(mode);
        action.reset().setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
        action.clampWhenFinished = oneShot;
        action.fadeIn(reduced ? 0.035 : 0.12).play();
        actor.action = action;
      }
      actor.mode = mode;
    }
    const sprint=(own?running:m.run) && actor.speed>1.3 && mode==='Walk'
    actor.run+=((sprint?1:0)-actor.run)*(1-Math.exp(-15*delta))
    if (actor.action && mode === 'Walk') {
      const backwards = vx * Math.sin(actor.lastYaw) + vz * Math.cos(actor.lastYaw) > 0;
      actor.action.timeScale =
        ((backwards ? -1 : 1) * actor.speed * actor.action.getClip().duration) / (actor.stride*(1+.4*actor.run));
    }
    const range = own ? 0 : camera.position.distanceToSquared(actor.model.position);
    actor.detail(range);
    const far = range > 100;
    actor.animationTime += delta;
    if ((!far && actor.model.visible) || actor.animationTime >= (actor.model.visible?.08:.25)) {
      actor.dress.move((now + actor.at % 2700)/1000,Math.min(1,actor.speed),seat?1:0);
      actor.stridePose.reset()
      actor.mixer.update(actor.animationTime);
      const age=(now-(own?jumpStart:(m.jumpStart??-Infinity)))/1000
      actor.stridePose.apply(actor.run,actor.action?actor.action.time/actor.action.getClip().duration:0,
        !seat && age>=0 && age<.66 ? age : -1, .245)
      actor.animationTime = 0;
    }
  }

  function seatedView(seat: Seat, elapsed: number) {
    // A distant preview selection skips the walk. Briefly dim the cut to the
    // entrance instead of flying across intervening walls and other seats.
    const cut = distantSeat ? 0.18 : 0;
    if (cut && elapsed < cut * 2) {
      const light = ease(Math.abs(elapsed - cut) / cut);
      renderer.domElement.style.filter = 'brightness(' + light + ')';
      if (elapsed < cut) return;
    } else if (renderer.domElement.style.filter) renderer.domElement.style.filter = '';
    const t = elapsed - cut;
    const approach = seat.doorNode ? 0.32 : 0.29;
    const enter = ease(portion(t, approach, seat.doorNode ? 1.78 : 1.08));
    entrance.fromArray(seat.interact);
    entrance.y += 1.58;
    next.copy(entrance).lerp(target.fromArray(seat.camera), enter);
    const blend = ease(portion(t, 0, approach));
    if (!distantSeat) next.lerpVectors(seatCameraStart, next, blend);
    camera.position.copy(next);
    camera.lookAt(look.fromArray(seat.look));
    neutral.setFromQuaternion(camera.quaternion, 'YXZ');
    neutral.y += seatYaw;
    neutral.x = THREE.MathUtils.clamp(neutral.x + pitch, -1.4, 1.4);
    neutral.z = 0;
    camera.quaternion.setFromEuler(neutral);
    if (!distantSeat && blend < 1) camera.quaternion.slerp(seatRotationStart, 1 - blend);
  }

  function walkingView(dt: number, elapsed: number) {
    heading.advance(facing, dt, reduced);
    camera.rotation.set(heading.pitch, heading.yaw, 0, 'YXZ');
    pivot.copy(visual);
    // Frame above the shoulders so close walls don't put the head over the horizon.
    pivot.y += avatars.get(selfId)?.height ?? 1.88;
    boom.set(0, 0, 1).applyQuaternion(camera.quaternion);
    const halfHeight = camera.near * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const radius = Math.max(
      0.12,
      Math.hypot(camera.near, halfHeight, halfHeight * camera.aspect) + 0.04,
    );
    // Only reuse exact stationary queries in rooms without moving partitions.
    const fixed =
      !booths.size && radius === previousRadius && lastPivot.equals(pivot) && lastBoom.equals(boom);
    const safe = fixed ? previousSafe : clipBoom(pivot, boom, radius, 3.15);
    previousRadius = radius;
    previousSafe = safe;
    // Start pulling in just before a corner enters the orbit. The current
    // sweep remains a hard limit even if the player abruptly reverses.
    let wanted = safe;
    if (
      !snapCamera &&
      !reduced &&
      dt > 0 &&
      lastBoom.distanceToSquared(boom) + lastPivot.distanceToSquared(pivot) > 1e-8
    ) {
      ahead
        .subVectors(pivot, lastPivot)
        .multiplyScalar(0.1 / dt)
        .clampLength(0, 0.26)
        .add(pivot);
      aheadDirection
        .subVectors(boom, lastBoom)
        .multiplyScalar(0.1 / dt)
        .clampLength(0, 0.45)
        .add(boom)
        .normalize();
      wanted = Math.min(safe, clipBoom(ahead, aheadDirection, radius, 3.15));
    }
    lastPivot.copy(pivot);
    lastBoom.copy(boom);
    const gain = 1 - Math.exp(-(wanted < distance ? 16 : 7) * dt);
    distance =
      reduced || snapCamera ? safe : Math.min(safe, THREE.MathUtils.lerp(distance, wanted, gain));
    camera.position.copy(pivot).addScaledVector(boom, distance);
    if (!previousSeat) return;
    const booth = !!previousSeat.doorNode;
    const exit = booth ? 0.85 : 0.46;
    const finish = exit + 0.54;
    if (elapsed >= finish) {
      previousSeat = undefined;
      return;
    }
    entrance.fromArray(previousSeat.exit);
    entrance.y += 1.58;
    const rise = ease(portion(elapsed, booth ? 0.22 : 0, exit));
    next.lerpVectors(seatCameraStart, entrance, rise);
    // Leave through the authored entrance before extending the collision-tested
    // boom. If movement resumes early, pull in to the player before extending.
    const extend = ease(portion(elapsed, exit, finish));
    if (elapsed < exit) camera.position.copy(next);
    else {
      next.lerp(pivot, ease(portion(elapsed, exit, exit + 0.2)));
      camera.position.lerp(next, 1 - extend);
    }
    camera.quaternion.slerp(seatRotationStart, 1 - ease(portion(elapsed, 0, finish)));
  }

  // A narrow entry can hide the local avatar until the first turn. Submit
  // its skinned materials, textures and shadow variant once at entry so that
  // leaving the wall does not synchronously link them in the middle of a walk.
  let localPrepared = false;
  function prepareHiddenAvatar() {
    const local = avatars.get(selfId);
    if (!local || localPrepared) return;
    localPrepared = true;
    if (local.model.visible || seated) return;
    const roomVisible = model.visible;
    try {
      model.visible = false;
      local.model.visible = local.contact.visible = true;
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
      renderer.shadowMap.needsUpdate = highQuality;
      renderer.render(scene, camera);
    } finally {
      local.model.visible = local.contact.visible = false;
      model.visible = roomVisible;
      renderer.setScissorTest(false);
      renderer.shadowMap.needsUpdate = highQuality;
    }
  }

  let lastBackdrop = 0;
  renderer.setAnimationLoop(() => {
    if (!active || document.hidden || !host.offsetParent) return;
    // The dialog covers the viewport. Keep the live backdrop at full resolution
    // but give game input priority. Movement and presence have separate clocks.
    if (document.documentElement.classList.contains('break-open')) {
      const t = performance.now();
      if (t - lastBackdrop < 125) return;
      lastBackdrop = t;
    }
    const dt = Math.min(clock.getDelta(), 0.25),
      now = performance.now();
    predict(dt, now);
    // Only the moving booth parts need fresh transforms before the camera
    // collision query. Three updates the hierarchy again for the actual draw.
    if (booths.size) {
      animateBooths();
      for (const b of booths.values()) {
        b.door?.updateWorldMatrix(true, true);
        b.desk?.updateWorldMatrix(true, true);
      }
    }
    if (snapCamera) heading.reset(facing);
    const elapsed = reduced ? Infinity : (now - seatChangedAt) / 1000;
    if (seated) seatedView(seated, elapsed);
    else walkingView(dt, elapsed);
    snapCamera = false;
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for (const m of members) updateMember(m, dt, now);
    if (!localPrepared) prepareHiddenAvatar();
    if (highQuality && now >= nextShadowFrame) {
      let moving = false;
      for (const a of avatars.values()) {
        if (a.mode === 'Walk' || a.mode === 'Turn' || now - a.changedAt < 2700) {
          moving = true;
          break;
        }
      }
      if(moving || !restShadow){
        renderer.shadowMap.needsUpdate=true
        restShadow=!moving
      }
      nextShadowFrame=now+(moving?48:120);
    }
    renderer.render(scene, camera);
    controls.project?.(camera,findHead,blocked)
  });
  return {
    pickTraveler(event:PointerEvent){
      const rect=renderer.domElement.getBoundingClientRect()
      const pointer=new THREE.Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height)
      const ray=new THREE.Raycaster()
      ray.setFromCamera(pointer,camera)
      let result:string|undefined
      ray.far=24
      for(const [id,actor] of avatars){
        if(!actor.model.visible)continue
        const hit=ray.intersectObject(actor.model,true).find(h=>h.object.visible)
        if(hit&&hit.distance<ray.far){result=id;ray.far=hit.distance}
      }
      if(result&&!ray.intersectObject(model,true).some(h=>h.object.visible&&h.distance<ray.far-.02))return result
    },
    dispose,
    pose(p: Vec3, s?: Seat) {
      if (s?.seatId !== seated?.seatId) {
        seatCameraStart.copy(camera.position);
        seatRotationStart.copy(camera.quaternion);
        renderer.domElement.style.filter = '';
        previousSeat = seated;
        distantSeat =
          !!s &&
          (Boolean(seated) ||
            Math.hypot(visual.x - s.interact[0], visual.z - s.interact[2]) > 1.55);
        snapCamera = true;
        seatChangedAt = hasSnapshot ? performance.now() : -Infinity;
        pitch = seatYaw = 0;
        input.stop();
        selfInput.set(0, 0);
        visual.fromArray(p);
      }
      if (pos.x !== p[0] || pos.z !== p[2]) serverAt = performance.now();
      pos.fromArray(p);
      seated = s;
    },
    rotate(angle: number) {
      facing = angle;
    },
    manualStep(p: Vec3, dx: number, dz: number): [number, number] {
      const actor=avatars.get(selfId)
      return actor ? walkingInput(p,dx,dz,layout,actor.stride,actor.girth) : [dx,dz]
    },
    jump(){jumpStart=performance.now()},
    input(dx: number, dz: number, run=false) {
      running=run
      const factor=run?1.7:1
      selfInput.set(dx*factor, dz*factor);
    },
    stopLook() {
      input.stop();
    },
    resetLook() {
      pitch = seatYaw = 0;
    },
    actors(rows: Membership[], id: string) {
      members = rows;
      selfId = id;
      appearances.clear()
      for(const row of rows){
        let style:Outfit
        try {style={kind:'boy',...JSON.parse(row.outfit||'{}')}}catch{style={kind:'boy'}}
        appearances.set(row.userId,style);requestActor(crewKind(style.kind))
      }
      for (const [key, value] of avatars)
        if (!rows.some((m) => m.userId === key)) {
          value.mixer.stopAllAction();
          value.unbatch(); value.dress.dispose();
          value.mixer.uncacheRoot(value.model);
          value.model.traverse((o) => {
            if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
          });
          restShadow=false;
          scene.remove(value.model, value.contact);
          avatars.delete(key);
        }
      for (const [seatId, b] of booths) {
        const owner = rows.find((r) => r.seatId === seatId)?.userId ?? '';
        if (owner !== b.owner) {
          b.leaving = Boolean(b.owner && !owner);
          b.owner = owner;
          b.began = hasSnapshot ? performance.now() : 0;
        }
      }
      hasSnapshot = true;
    },
    setQuality(high: boolean) {
      highQuality = high;
      localStorage.setItem('0km:room:quality', high ? 'high' : 'low');
      renderer.shadowMap.enabled = high;
      sun.castShadow = high;
      nextShadowFrame = 0;
      renderer.setPixelRatio(Math.min(devicePixelRatio, high ? 1.6 : 1));
      renderer.setSize(host.clientWidth, host.clientHeight);
    },
    cameraPosition: () => camera.position.toArray(),
    getStats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    }),
  };
}
