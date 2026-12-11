import * as T from 'three';

// Use physical bounds for picking. The draw list contains only
// intersecting seats and uses one instance buffer per geometry/material pair.
export function batchCabinSeats(
  aircraft: T.Object3D,
  seats: Map<T.Object3D,string>,
  prepareWindows?: (viewProjection: T.Matrix4,far:boolean) => void,
) {
  const batches = new T.Group();
  batches.name = 'CabinSeatInstances';
  const inverse = aircraft.matrixWorld.clone().invert();
  const records = [...seats].map(([node,id])=>({
    node,id,bounds:new T.Box3().setFromObject(node),center:new T.Vector3(),distance:0,
    parts:[] as {batch:T.InstancedMesh;matrix:T.Matrix4}[],
  }));
  const groups = new Map<string,{mesh:T.Mesh;seat:typeof records[number]}[]>();
  for(const seat of records){
    seat.bounds.getCenter(seat.center);
    seat.node.traverse(mesh=>{
      // The aircraft and its pick proxies have fixed transforms.
      mesh.matrixAutoUpdate=false;
      if(!(mesh instanceof T.Mesh))return;
      const materials=([] as T.Material[]).concat(mesh.material);
      const key=[mesh.geometry.uuid,...materials.map(m=>m.uuid)].join('/');
      let list=groups.get(key);
      if(!list)groups.set(key,list=[]);
      list.push({mesh,seat});
    });
  }
  const neutral=new T.Color(0xffffff), chosen=new T.Color().setRGB(1.11,1.035,1.01);
  const instances:T.InstancedMesh[]=[];
  for(const entries of groups.values()){
    const source=entries[0].mesh;
    const batch=new T.InstancedMesh(source.geometry,source.material,entries.length);
    batch.renderOrder=-2;
    batch.setColorAt(0,neutral);
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.instanceColor!.setUsage(T.DynamicDrawUsage);
    // The per-seat boxes below are tighter than a sphere spanning a whole cabin.
    batch.frustumCulled=false;
    for(const {mesh,seat} of entries)seat.parts.push({
      batch,matrix:new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),
    });
    instances.push(batch);
    batches.add(batch);
  }
  aircraft.add(batches);
  const frustum=new T.Frustum(),vp=new T.Matrix4(),previous=new T.Matrix4();
  const visible:typeof records=[];
  const taken=new T.Color().setRGB(.32,.33,.36)
  const previousSet=new Set<typeof records[number]>()
  let reserved:ReadonlySet<string>=new Set()
  let highlighted='',dirty=true,enabled:boolean|undefined;
  let lastHeight=-1;
  const paint=(id:string)=>reserved.has(id)?taken:id===highlighted?chosen:neutral;
  return {
    overview(value:boolean){
      if(value===enabled)return;
      enabled=value;
      batches.visible=value;
      for(const node of seats.keys())node.visible=!value;
    },
    reserve(ids:string[]){reserved=new Set(ids);dirty=true},
    pick(ray:T.Ray){
      // Static physical envelopes avoid testing every stitch of every chair.
      const point=new T.Vector3()
      let best=Infinity,id=''
      for(const seat of records)if(ray.intersectBox(seat.bounds,point)){
        const d=point.distanceToSquared(ray.origin)
        if(d<best){best=d;id=seat.id}
      }
      return id
    },
    tint(id:string,on:boolean){
      const next=on?id:'';
      if(next!==highlighted){highlighted=next;dirty=true;}
    },
    prepare(camera:T.PerspectiveCamera,height=0){
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const moved=lastHeight!==height || !previous.equals(vp);
      if(!dirty && !moved)return;
      lastHeight=height;
      previous.copy(vp);
      // Worst-case 2 mm offline error stays below half a screen pixel.
      // Full detail is mandatory inside the cabin and on the final approach.
      const far=height>0 && camera.position.y-2.7>Math.max(16,.002*height*camera.projectionMatrix.elements[5])
      prepareWindows?.(vp,far);
      frustum.setFromProjectionMatrix(vp);
      visible.length=0;
      for(const seat of records)if(frustum.intersectsBox(seat.bounds)){
        seat.distance=seat.center.distanceToSquared(camera.position);
        visible.push(seat);
      }
      // Keep a stable draw order while the same chairs remain in frame.
      // Crossing a row midpoint should not re-upload every matrix and tint.
      if(visible.length===previousSet.size && visible.every(s=>previousSet.has(s))){
        if(!dirty)return;
        // A hover or reservation changes only colours. Keep existing instance
        // slots, transforms and draw order even if the camera crossed a row.
        for(const batch of instances)batch.count=0;
        for(const seat of previousSet)for(const {batch} of seat.parts)
          batch.setColorAt(batch.count++,paint(seat.id));
        for(const batch of instances)if(batch.count)batch.instanceColor!.needsUpdate=true;
        dirty=false;
        return;
      }
      visible.sort((a,b)=>a.distance-b.distance);
      previousSet.clear()
      for(const seat of visible)previousSet.add(seat)
      dirty=false;
      for(const batch of instances)batch.count=0;
      for(const seat of visible)for(const {batch,matrix} of seat.parts){
        const i=batch.count++;
        batch.setMatrixAt(i,matrix);
        batch.setColorAt(i,paint(seat.id));
      }
      for(const batch of instances){
        batch.visible=batch.count>0;
        if(!batch.visible)continue;
        batch.instanceMatrix.needsUpdate=true;
        batch.instanceColor!.needsUpdate=true;
      }
    },
  };
}
