import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { boomLength,cabinWalk,seatPose,wrap } from '../../client/src/cabinWalk.ts';
const {seats,aisle}=JSON.parse(readFileSync(new URL('../../client/public/models/aircraft-cabin-studio.json',import.meta.url)));
function advance(w,seconds,move=0,turn=0,fps=60){
  for(let i=0;i<Math.round(seconds*fps);i++)w.tick(1/fps,move,turn);
}
test('all 72 booked anchors have a reversible aisle transfer and safe shoulder boom',()=>{
  assert.equal(seats.length,72);
  for(const seat of seats){
    const w=cabinWalk(seat,aisle);
    assert.ok(seat.aisleZ>=aisle.minZ&&seat.aisleZ<=aisle.maxZ);
    w.stand();advance(w,4);assert.equal(w.stage,'aisle');
    advance(w,1,1,1);advance(w,1,1,0);
    for(let yaw=-Math.PI;yaw<Math.PI;yaw+=.07){
      const d=boomLength(w.pose,yaw,aisle);
      assert.ok(Math.abs(w.pose.x+Math.sin(yaw)*d)<=aisle.cameraHalfWidth+.00001);
      const z=w.pose.z+Math.cos(yaw)*d;
      assert.ok(z>=aisle.minZ-.261&&z<=aisle.maxZ+.261);
    }
    w.returnHome();advance(w,8);assert.equal(w.stage,'seated');assert.deepEqual(w.pose,seatPose(seat));
    w.stand();advance(w,.51);w.returnHome();advance(w,1);
    assert.deepEqual(w.pose,seatPose(seat));
  }
});
test('input is independent of camera and render rate, lens returns to heading within half a second',()=>{
  const results=[];
  for(const fps of [24,30,60,120]){
    const w=cabinWalk(seats.find(s=>s.seatId==='08C'),aisle);
    w.stand();advance(w,4,0,0,fps);
    w.hold();
    // bindLook defaults invert screen deltas: drag left and down gives +dx,-dy.
    w.drag(420,-70);advance(w,.5,1,0,fps);
    assert.ok(w.heading < -2.4 && w.pitch>.30);assert.equal(w.pose.yaw,0);
    w.release();advance(w,.5,1,0,fps);
    assert.ok(Math.abs(w.heading)<.023 && Math.abs(w.pitch)<.004);
    advance(w,1,1,1,fps);const bearing=w.pose.yaw;
    advance(w,1,1,0,fps);assert.ok(Math.abs(wrap(w.pose.yaw-bearing))<1e-7);
    results.push({...w.pose});
    advance(w,30,1,0,fps);assert.ok(Math.abs(w.pose.x)<=aisle.halfWidth&&w.pose.z<=aisle.maxZ);
    w.returnHome();advance(w,20,0,0,fps);assert.equal(w.stage,'seated');
  }
  for(const p of results)assert.ok(Math.abs(p.z-results[0].z)<.003);
});
