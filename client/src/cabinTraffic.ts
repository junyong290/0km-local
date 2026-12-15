import * as T from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {GLTFLoader,type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CabinSeat } from './aircraftAssets';
import { avatarAsset,crewKind,dresser, type Outfit } from './wardrobe';
import { cabinPassenger } from './cabinPassenger';
import { boomLength,cabinWalk,clamp,ease,seatPose,wrap,
  type BodyPose,type Bounds,type Neighbour,type WalkState } from './cabinWalk';

// The source skeleton and immutable mesh buffers are owned by the scene.
// Mixer, skin matrices and wardrobe colours belong to one passenger.
export function cabinTraffic(scene:T.Scene, camera:T.PerspectiveCamera,
    seats:Map<string,CabinSeat>, changed:(state:WalkState)=>void, wake:()=>void) {
  let template:GLTF|undefined, local:ReturnType<typeof cabinPassenger>|undefined;
  const variants=new Map<string,GLTF>(),pending=new Map<string,Promise<void>>()
  let latest:Neighbour[]=[],target:Outfit|undefined,revision=0
  function release(g:GLTF){
    g.scene.traverse(n=>{
      if(n instanceof T.Mesh){n.geometry.dispose();for(const m of [n.material].flat())m.dispose()}
      if(n instanceof T.SkinnedMesh)n.skeleton.dispose()
    })
  }
  function preload(id:string){
    if(pending.has(id))return
    const rev=revision
    pending.set(id,new GLTFLoader().loadAsync(avatarAsset(id)).then(g=>{
      if(revision!==rev){release(g);return}
      variants.set(id,g)
      if(target&&crewKind(target.kind)===id)redress(target)
      sync(latest);wake()
    }).catch(()=>{}).finally(()=>{if(rev===revision)pending.delete(id)}))
  }
  function redress(outfit:Outfit){
    if(!template||!local)return
    target=outfit
    const id=crewKind(outfit.kind)
    if(!variants.has(id)){preload(id);return}
    const previous=local;local=make(outfit);previous.dispose();wake()
  }
  const keys=new Set<string>(), eye=new T.Quaternion(), follow=new T.Quaternion();
  const angle=new T.Euler(0,0,0,'YXZ');
  let trip:ReturnType<typeof cabinWalk>|undefined, bounds:Bounds|undefined,
    seat:CabinSeat|undefined, reach=0, lastStage:WalkState='seated';
  const peers=new Map<string,{
    actor:ReturnType<typeof cabinPassenger>;style:string;
    current:BodyPose;from:BodyPose;to:BodyPose;age:number;period:number;received:number;
  }>();
  function make(outfit:Outfit) {
    const source=variants.get(crewKind(outfit.kind))!
    const model=clone(source.scene)
    const dress=dresser(model);dress.apply(outfit)
    const actor=cabinPassenger(model,source.animations,true,dress);
    scene.add(actor.root);
    return actor;
  }
  function notify(){
    const stage=trip?.stage??'seated';
    if(stage!==lastStage){lastStage=stage;changed(stage);}
  }
  function stop(){
    keys.clear();trip=undefined;seat=undefined;bounds=undefined;reach=0;
    local?.hide();notify();
  }
  function clearPeers(){
    for(const p of peers.values())p.actor.dispose();
    peers.clear();
  }
  function dispose(){
    stop();clearPeers();local?.dispose();local=undefined;
    revision++;target=undefined;latest=[];pending.clear()
    for(const g of variants.values())release(g)
    variants.clear();template=undefined;
  }
  function sync(people:Neighbour[]){
    latest=people;
    if(!template)return;
    const seen=new Set<string>(),now=performance.now();
    let dirty=false;
    for(const peer of people){
      const reserved=seats.get(peer.seat);
      if(!reserved)continue;
      seen.add(peer.seat);
      const pose=peer.motion==='seated'?seatPose(reserved):{
        x:peer.x,z:peer.z,yaw:peer.yaw,sit:peer.sit,motion:peer.motion,jump:peer.jump??-1,
      };
      if(!Number.isFinite(pose.x+pose.z+pose.yaw+pose.sit))continue;
      const outfit=peer.outfit||{},style=JSON.stringify(outfit);
      const id=crewKind(outfit.kind)
      if(!variants.has(id)){preload(id);continue}
      const old=peers.get(peer.seat);
      if(!old||old.style!==style){
        old?.actor.dispose();
        const actor=make(outfit);
        actor.root.name='CabinPassenger_'+peer.seat;
        peers.set(peer.seat,{actor,style,current:{...pose},from:pose,to:pose,age:0,period:.2,received:now});
        dirty=true;
      }else{
        old.period=clamp((now-old.received)/1000,.07,.18);
        old.received=now;
        if(Object.entries(pose).some(([k,v])=>old.to[k as keyof BodyPose]!==v)){
          old.from={...old.current};old.to=pose;old.age=0;dirty=true;
        }
      }
    }
    for(const [id,p] of peers)if(!seen.has(id)){p.actor.dispose();peers.delete(id);dirty=true;}
    if(dirty)wake();
  }
  function passengers(dt:number,visible:boolean){
    let moving=false;
    for(const p of peers.values()){
      if(!visible){p.actor.hide();continue;}
      p.age+=dt;
      const t=clamp(p.age/p.period,0,1);
      const v=p.current;
      v.x=T.MathUtils.lerp(p.from.x,p.to.x,t);v.z=T.MathUtils.lerp(p.from.z,p.to.z,t);
      v.yaw=p.from.yaw+wrap(p.to.yaw-p.from.yaw)*t;
      v.sit=T.MathUtils.lerp(p.from.sit,p.to.sit,t);v.motion=p.to.motion;
      const start=p.from.jump??-1,end=p.to.jump??-1;
      v.jump=end>=0 ? T.MathUtils.lerp(start>=0?start:0,end,t)
        : start>=0 && t<1 ? T.MathUtils.lerp(start,.66,t) : -1;
      const alpha=ease((Math.hypot(camera.position.x-v.x,camera.position.z-v.z)-.20)/.23);
      if(p.age<p.period+.4||!p.actor.root.visible||trip||t<1)p.actor.move(v,dt,alpha);
      moving ||= p.age<p.period+.4;
    }
    return moving;
  }
  function advance(dt:number) {
    if(!trip||!bounds||!seat||!local)return;
    const down=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
    trip.tick(dt,down('KeyW','ArrowUp')-down('KeyS','ArrowDown'),
      down('KeyA','ArrowLeft')-down('KeyD','ArrowRight'),!!down('ShiftLeft','ShiftRight'),latest);
    if(trip.stage==='seated'){
      camera.position.fromArray(seat.camera);camera.quaternion.copy(eye);stop();return;
    }
    notify();
    const p=trip.pose,yaw=trip.heading;
    // Keep the lens over the footwell while crossing a row. Extend the
    // shoulder boom only after reaching the clear aisle, retract immediately
    // at a boundary and ease back out as clearance returns.
    const centre=ease(1-Math.max(0,Math.abs(p.x)-bounds.halfWidth)/.25);
    const max=Math.abs(p.x)<=bounds.cameraHalfWidth ? boomLength(p,yaw,bounds)*centre : 0;
    reach=Math.min(max,T.MathUtils.lerp(reach,max,-Math.expm1(-6*dt)));
    const stand=1-p.sit, wide=ease(reach/1.45);
    // In the row the clear sightline runs sideways. Let the lens lead to
    // the aisle along the same path as the passenger, after clearing the
    // seat back. This reveals the rise and its reverse without orbiting
    // through a neighbouring chair.
    const side=ease((stand-.23)/.74)*(1-trip.railBlend);
    const offset=-clamp(p.x,-1.36,1.36)*side;
    const sideAngle=-Math.sign(seat.camera[0])*Math.PI/2;
    const bearing=yaw+wrap(sideAngle-yaw)*side;
    camera.position.set(
      p.x+offset+Math.sin(yaw)*reach,
      T.MathUtils.lerp(seat.camera[1],1.46+.18*wide+.10*side,stand),
      T.MathUtils.lerp(seat.camera[2],p.z,stand)+Math.cos(yaw)*reach,
    );
    follow.setFromEuler(angle.set(-.13-.15*wide-.23*side+trip.pitch,bearing,0,'YXZ'));
    camera.quaternion.slerpQuaternions(eye,follow,ease(stand));
    local.move(p,dt,ease((Math.hypot(offset,reach)-.28)/.38));
  }
  return {
    findHead(key:string){
      const actor=key==='self'?local:peers.get(key)?.actor
      return actor?.root.visible?actor.head:undefined
    },
    get local(){return local;},
    get moving(){return !!trip;},
    get pose(){return trip?.pose;},
    redress,
    load(gltf:GLTF,outfit:Outfit){template=gltf;variants.set(crewKind(outfit.kind),gltf);local=make(outfit);sync(latest);wake();},
    stand(s:CabinSeat,b:Bounds){
      if(!local||trip)return false;
      keys.clear();seat=s;bounds=b;eye.copy(camera.quaternion);
      trip=cabinWalk(s,b);trip.stand();notify();wake();return true;
    },
    resume(s:CabinSeat,b:Bounds,p:BodyPose){
      if(!local||trip)return false;
      const walk=cabinWalk(s,b);
      if(!walk.resume(p))return false;
      keys.clear();seat=s;bounds=b;eye.copy(camera.quaternion);
      trip=walk;notify();wake();return true;
    },
    restoreSeat(){
      if(!seat)return;
      camera.position.fromArray(seat.camera);camera.quaternion.copy(eye);stop();wake();
    },
    back(){keys.clear();trip?.returnHome();notify();wake();},
    hold(){trip?.hold();}, release(){trip?.release();},
    drag(dx:number,dy:number){trip?.drag(dx,dy);},
    key(code:string,pressed:boolean){
      if(!trip)return false;
      if(code==='Space' && pressed && !keys.has(code))trip.jump();
      if(!['Space','ShiftLeft','ShiftRight','KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(code))return false;
      if(pressed)keys.add(code);else keys.delete(code);
      return true;
    },
    blur(){keys.clear();trip?.stop();},
    advance,passengers,sync,stop,dispose,
  };
}
