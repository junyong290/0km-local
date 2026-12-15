import { stridePose } from './stridePose'
import { headAnchor } from './headAnchor'
import * as T from 'three';
import type { CabinSeat } from './aircraftAssets';
import type { BodyPose } from './cabinWalk';

// The SD head is wider than the shoulders. Match the seat surface and keep
// the whole rig uniformly scaled, including the giraffe ears and the fleece.
// The virtual camera retains its original booking anchor after this handoff.
export function cabinPassenger(model: T.Object3D, clips: T.AnimationClip[], shared=false, dress?:{move:(time:number,walk:number,sit:number)=>void;ready?:Promise<boolean>;dispose?:()=>void}) {
  const find=(name:string)=>clips.find(c=>c.name===name);
  const sit = find('CabinSitDown') ?? find('SitDown');
  if (!sit) throw Error('Missing Atlas SitDown');
  const figure = model.getObjectByName('Study_rig')?.userData;
  const id = String(figure?.character ?? '');
  // Fit the widest part (ears or cheeks included) within the aisle clearance.
  const scale = ({croc:.445,leopard:.49,snow:.49,gecko:.51,hamster:.53,beagle:.49,sheep:.485,giraffe:.58,siam:.607,boy:.61,girl:.56} as Record<string,number>)[id] ?? .57;
  const stepLength = Number(figure?.stride) || 1.12;
  // Measured on the final skinned pose and the front slope of the cushion.
  const pelvisBottom = 0.424, surface = 0.529, depth = -0.246;
  const floor = surface - pelvisBottom * scale;
  const root = new T.Group();
  root.name = 'LocalCabinPassenger';
  root.visible = false;
  model.scale.setScalar(scale);
  model.position.set(0, floor, depth);
  root.add(model);
  const mixer = new T.AnimationMixer(model);
  const action = mixer.clipAction(sit);
  action.setLoop(T.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  // A folding foot support meets the smaller rig's soles without stretching
  // its legs or dropping the pelvis below the cushion. It leaves with the rig.
  const bar = new T.BoxGeometry();
  const finish = new T.MeshStandardMaterial({ color: 0x364046, roughness: 0.7 });
  const restZ = depth - 0.35 * scale, restY = floor - 0.004 * scale;
  const pad = new T.Mesh(bar, finish);
  pad.scale.set(0.42, 0.018, 0.21);
  pad.position.set(0, restY - 0.009, restZ);
  const support=new T.Group();
  support.add(pad);
  root.add(support);
  for (const side of [-1, 1]) {
    const rail = new T.Mesh(bar, finish);
    const rise = 0.37 - restY, run = -0.22 - restZ;
    rail.scale.set(0.014, 0.014, Math.hypot(rise, run));
    rail.rotation.x = -Math.atan2(rise, run);
    rail.position.set(side * 0.19, restY + rise / 2 - 0.012, restZ + run / 2);
    support.add(rail);
  }
  const materials = new Set<T.Material>();
  const skeletons = new Set<T.Skeleton>();
  const geometry = new Set<T.BufferGeometry>();
  root.traverse((n) => {
    if (!(n instanceof T.Mesh)) return;
    geometry.add(n.geometry);
    if (n instanceof T.SkinnedMesh) skeletons.add(n.skeleton);
    for (const m of ([] as T.Material[]).concat(n.material)) {
      m.transparent = true;
      materials.add(m);
    }
  });
  let disposed=false
  void dress?.ready?.then(ok=>{
    if(disposed||!ok)return
    model.traverse(n=>{
      if(n instanceof T.Mesh&&n.userData.fitted){
        n.material.transparent=true
        materials.add(n.material)
      }
    })
  })
  const idle=mixer.clipAction(find('Idle')!).play(), gait=mixer.clipAction((find('CabinWalk')??find('Walk'))!).play();
  const turn=mixer.clipAction(find('Turn')!).play();
  for(const a of [idle,gait,turn])a.setEffectiveWeight(0);
  const dynamics=stridePose(model)
  let last:BodyPose|undefined, pace=0, turning=0, run=0;
  const shadow=new T.Mesh(new T.PlaneGeometry(.72,.56),new T.ShaderMaterial({
    vertexShader:'varying vec2 p;void main(){p=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 p;void main(){gl_FragColor=vec4(.025,.019,.015,.36*(1.-smoothstep(.03,.49,length(p))));}',
    transparent:true,depthWrite:false,
  }));
  shadow.rotation.x=-Math.PI/2;shadow.position.y=.025;shadow.visible=false;
  root.add(shadow);
  return {
    root, head: headAnchor(model),
    hide() { root.visible = false; },
    pose(seat: CabinSeat, progress: number, camera: T.Vector3) {
      dynamics.reset();run=0;
      support.visible=true;support.position.z=0;shadow.visible=false;
      root.rotation.y=0;model.position.y=floor;
      action.reset().play().setEffectiveWeight(1);
      for(const a of [idle,gait,turn])a.setEffectiveWeight(0);
      last=undefined;
      const [x, y, z] = seat.camera;
      const distance = Math.hypot(camera.x - x, camera.y - y, camera.z - z);
      const alpha = T.MathUtils.smoothstep(distance, 0.78, 1.48);
      root.visible = progress < 1 && alpha > 0 && seat.windowZ !== undefined;
      if (!root.visible) return;
      root.position.set(x, 0, seat.windowZ!);
      for (const m of materials) m.opacity = alpha;
      // Use only the supported descent. The standing part of the room clip
      // needs floor space that does not exist between aircraft rows.
      const settle = T.MathUtils.smoothstep(progress, 0.04, 0.50);
      model.position.z = depth - 0.035 * (1 - settle);
      mixer.setTime(sit.duration * (0.59 + 0.40999 * settle));
      dress?.move(performance.now()/1000,0,settle);
    },
    move(p:BodyPose,dt:number,opacity:number) {
      const dx=last?p.x-last.x:0,dz=last?p.z-last.z:0;
      const dist=Math.hypot(dx,dz);
      const a=-Math.expm1(-dt*15);
      const spin=last?Math.abs(Math.sin(p.yaw-last.yaw))/dt:0;
      pace+=(Math.min(1,dist/dt/.48)-pace)*a;
      turning+=(Math.min(1,spin/1.5)-turning)*a;
      const dir=dx*Math.sin(p.yaw)+dz*Math.cos(p.yaw)>0?-1:1;
      dynamics.reset()
      run+=((p.motion==='run'?1:0)-run)*a
      const cycle=gait.getClip().duration;
      const stride=stepLength*(gait.getClip().name==='CabinWalk'?.82:1)*(1+.40*run);
      gait.time=T.MathUtils.euclideanModulo(gait.time+dir*cycle*dist/(stride*scale),cycle);
      turn.time=(turn.time+dt)%turn.getClip().duration;
      const seated=T.MathUtils.smoothstep(p.sit,0,.21);
      action.enabled=true;
      action.time=sit.duration*p.sit*.99999;
      action.setEffectiveWeight(seated);
      gait.setEffectiveWeight((1-seated)*pace);
      turn.setEffectiveWeight((1-seated)*(1-pace)*turning);
      idle.setEffectiveWeight((1-seated)*(1-pace)*(1-turning));
      mixer.update(0);
      dynamics.apply(run*pace,gait.time/cycle,p.jump??-1,.225/scale);
      dress?.move(performance.now()/1000,pace,p.sit);
      last={...p};
      root.visible=opacity>.01;
      root.position.set(p.x,0,p.z);root.rotation.y=p.yaw;
      model.position.set(0,T.MathUtils.lerp(.024,floor,T.MathUtils.smoothstep(p.sit,.18,.83)),0);
      support.visible=p.sit>.96;support.position.z=-depth;
      shadow.visible=p.sit<.85;
      for(const m of materials)m.opacity=opacity;
    },
    dispose() {
      disposed=true;dress?.dispose?.()
      root.visible = false;
      root.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      for (const s of skeletons) s.dispose();
      for (const m of materials) m.dispose();
      shadow.material.dispose();shadow.geometry.dispose();
      if(shared)bar.dispose();
      else for (const g of geometry) g.dispose();
    },
  };
}
