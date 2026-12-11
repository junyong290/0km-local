import test from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {GLTFLoader} from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {clone} from '../../client/node_modules/three/examples/jsm/utils/SkeletonUtils.js';
import {Vector3} from '../../client/node_modules/three/build/three.module.js';
import {cabinPassenger} from '../../client/src/cabinPassenger.ts';
import {dresser} from '../../client/src/wardrobe.ts';
import {seatPose} from '../../client/src/cabinWalk.ts';

const file=name=>readFileSync(new URL('../../client/public/models/'+name,import.meta.url));
test('two independently dressed skeletons can walk and sit in the same cabin',async()=>{
  const b=file('atlas-party.glb');
  const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
  assert.ok(animations.some(a=>a.name==='CabinWalk'));
  assert.ok(animations.some(a=>a.name==='CabinSitDown'));
  const a=clone(scene),bystander=clone(scene);
  dresser(a).apply({kind:'boy',top:'hood',color:'21665b'});
  dresser(bystander).apply({kind:'lion',top:'coat',color:'ad4635'});
  assert.equal(bystander.getObjectByName('Wear_giraffe').visible,true);
  assert.equal(a.getObjectByName('Wear_giraffe').visible,false);
  const moving=cabinPassenger(a,animations,true),seated=cabinPassenger(bystander,animations,true);
  const seat=seatPose(JSON.parse(file('aircraft-cabin-studio.json')).seats.find(s=>s.seatId==='08C'));
  const joint=(actor,name)=>actor.getObjectByName(name).getWorldPosition(new Vector3());
  seated.move(seat,1/60,1);
  const initial=joint(bystander,'Hip');
  let min=1,max=-1,opposed=0;
  for(let i=0;i<120;i++){
    moving.move({x:0,z:4-i/60,yaw:0,sit:0,motion:'walk'},1/60,1);
    const feet=joint(a,'FootL').z-joint(a,'FootR').z;
    const hands=joint(a,'HandL').z-joint(a,'HandR').z;
    min=Math.min(min,feet);max=Math.max(max,feet);
    if(feet*hands<0)opposed++;
    assert.ok(joint(bystander,'Hip').distanceTo(initial)<1e-6);
  }
  assert.ok(min<-.15 && max>.15 && opposed>85);
  moving.dispose();
  assert.ok(seated.root.visible);
  assert.ok(joint(bystander,'Hip').distanceTo(initial)<1e-6);
  seated.dispose();
});
