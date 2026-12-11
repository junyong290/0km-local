import type { CabinLayout, CabinSeat } from './aircraftAssets';
import type { Outfit } from './wardrobe';

export type Bounds = NonNullable<CabinLayout['aisle']>;
export type BodyPose = {
  x: number; z: number; yaw: number; sit: number;
  motion: 'seated' | 'walk' | 'idle' | 'return' | 'rise';
};
export type Neighbour = BodyPose & { seat:string; nickname:string; outfit:Outfit };
export type WalkState = 'seated' | 'leaving' | 'aisle' | 'returning';
export const clamp = (n:number, a:number, b:number) => Math.min(b,Math.max(a,n));
export const wrap = (angle:number) => Math.atan2(Math.sin(angle),Math.cos(angle));
export const ease = (x:number) => (x=clamp(x,0,1), x*x*(3-2*x));
const toward = (v:number, goal:number, dt:number, rate:number) =>
  wrap(v+wrap(goal-v)*(-Math.expm1(-rate*dt)));

export function seatPose(seat:CabinSeat):BodyPose {
  return {x:seat.camera[0],z:(seat.windowZ ?? seat.camera[2])-.246,
    yaw:0,sit:1,motion:'seated'};
}

// Only the booked row may be crossed. The outward and inward paths are
// identical in reverse, including when landing interrupts a stand-up.
export function cabinWalk(seat:CabinSeat, bounds:Bounds) {
  const home=seatPose(seat), p={...home};
  const row=clamp(seat.aisleZ ?? home.z-.405,bounds.minZ,bounds.maxZ);
  const side=Math.sign(home.x), acrossTime=Math.abs(home.x)/1.03;
  const initial=row<bounds.minZ+1.5 ? Math.PI : 0;
  const total=.74+acrossTime+.32;
  let elapsed=0, stage:WalkState='seated', inAisle=false;
  let speed=0, turn=0, heading=0, pitch=0, held=false, pitchGoal=0, yawGoal=0;
  function rail(dt:number) {
    const outward=stage==='leaving';
    elapsed=clamp(elapsed+(outward?dt:-dt),0,total);
    const stand=ease(elapsed/.74), lateral=clamp((elapsed-.74)/acrossTime,0,1);
    p.x=home.x*(1-lateral);
    p.z=home.z+(row-home.z)*stand;
    p.sit=1-stand;
    p.motion=outward?'rise':'return';
    const cross=side*(outward?1:-1)*Math.PI/2;
    const endTurn=ease((elapsed-total+.32)/.32);
    p.yaw=toward(p.yaw,cross*ease((elapsed-.39)/.4)+wrap(initial-cross)*endTurn,dt,13);
    if(elapsed===total && outward){
      stage='aisle';inAisle=true;p.motion='idle';p.yaw=initial;
    } else if(elapsed===0 && !outward){
      stage='seated';Object.assign(p,home);
    }
  }
  return {
    pose:p,
    row,
    get stage(){return stage;},
    get heading(){return heading;},
    get pitch(){return pitch;},
    get railBlend(){return ease((elapsed-.74)/acrossTime);},
    stand(){if(stage==='seated'){stage='leaving';p.motion='rise';}},
    returnHome(){if(stage!=='seated'){stage='returning';held=false;speed=turn=0;}},
    hold(){held=true;yawGoal=heading;pitchGoal=pitch;},
    release(){held=false;},
    drag(dx:number,dy:number){
      yawGoal=wrap(yawGoal-dx*.006);
      pitchGoal=clamp(pitchGoal-dy*.005,-.64,.77);
    },
    tick(dt:number,forward:number,steer:number) {
      // Substep at low rendering rates. All speeds use world units per second.
      const n=Math.max(1,Math.ceil(dt*120)), h=dt/n;
      for(let i=0;i<n;i++){
        if(stage==='seated')break;
        if(!inAisle)rail(h);
        else if(stage==='returning'){
          const dx=-p.x,dz=row-p.z,d=Math.hypot(dx,dz);
          p.motion='return';
          if(d<.012){inAisle=false;p.x=0;p.z=row;}
          else {
            const f=Math.min(1,h*1.55/d);
            p.x+=dx*f;p.z+=dz*f;
            p.yaw=toward(p.yaw,Math.atan2(-dx,-dz),h,10);
          }
        }else{
          turn+=(steer*2.27-turn)*(-Math.expm1(-16*h));
          speed+=(forward*1.20-speed)*(-Math.expm1(-13*h));
          if(!steer)turn=0; // Releasing turn preserves the exact last bearing.
          p.yaw=wrap(p.yaw+turn*h);
          const x=p.x,z=p.z;
          p.x=clamp(x-Math.sin(p.yaw)*speed*h,-bounds.halfWidth,bounds.halfWidth);
          p.z=clamp(z-Math.cos(p.yaw)*speed*h,bounds.minZ,bounds.maxZ);
          p.motion=Math.hypot(p.x-x,p.z-z)>h*.025?'walk':'idle';
        }
        // The transverse step turns the body through a half-turn on the way
        // out. Keep the lens on the row's own sightline during that step.
        if(inAisle)heading=toward(heading,held?yawGoal:p.yaw,h,held?19:9.8);
        else if(stage==='leaving')heading=initial;
        pitch+=((held?pitchGoal:0)-pitch)*(-Math.expm1(-(held?19:10)*h));
      }
    },
  };
}

// Clip a shoulder camera boom to the exported clear aisle volume. Looking
// broadside brings the camera close; the rig then fades out of the near plane.
export function boomLength(p:BodyPose, yaw:number, b:Bounds) {
  const dx=Math.sin(yaw), dz=Math.cos(yaw);
  let reach=1.65;
  if(Math.abs(dx)>.0001)reach=Math.min(reach,(Math.sign(dx)*b.cameraHalfWidth-p.x)/dx);
  if(Math.abs(dz)>.0001)reach=Math.min(reach,((dz>0?b.maxZ+.26:b.minZ-.26)-p.z)/dz);
  return Math.max(0,reach);
}
