import * as THREE from 'three';
import { updatePaperNormals } from './paperNormals';
export interface PassDetails {
  origin: string;
  arrival: string;
  city: string;
  seat: string;
  flight: string;
  passenger?: string;
  departure: string;
  arrivalTime: string;
  goal: number;
  preview: boolean;
}
interface PaperPart {
  mesh: THREE.Mesh;
  position: THREE.BufferAttribute;
  base: Float32Array;
  curl: Float32Array;
  fromTop: Float32Array;
  localDelta: THREE.Vector3;
}
export interface BoardingPaper {
  root: THREE.Object3D;
  update: (fraction: number) => void;
  separate: (time: number) => void;
}

function ink(main: boolean, data: PassDetails) {
  const paper = document.createElement('canvas');
  paper.width = main ? 1240 : 450;
  paper.height = 620;
  const ctx = paper.getContext('2d')!;
  const w = paper.width;
  ctx.fillStyle = '#fff0cf';
  ctx.fillRect(0, 0, w, 620);
  const warm = ctx.createLinearGradient(0, 0, w * 0.3, 620);
  warm.addColorStop(0, '#fff8e9');
  warm.addColorStop(1, '#f3f0ea');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, w, 620);
  ctx.fillStyle = '#ffb08a';
  ctx.fillRect(0, 0, w, 86);
  const write = (
    value: string,
    x: number,
    y: number,
    size: number,
    colour = '#232329',
    bold = false,
    max = w - x - 28,
  ) => {
    ctx.fillStyle = colour;
    ctx.font =
      (bold ? '700 ' : '500 ') + size + 'px "Pretendard Variable","Malgun Gothic",Arial,sans-serif';
    ctx.fillText(value, x, y, max);
  };
  write(main ? '0km   /   BOARDING PASS' : 'SEAT', 38, 56, 34, '#232329', true);
  if (main) {
    write(data.preview ? 'PREVIEW' : data.flight, 930, 52, 24, '#232329', true, 270);
    write('FROM', 42, 153, 22, '#59585e');
    write('TO', 744, 153, 22, '#59585e');
    write(data.origin, 35, 287, 130, '#232329', true, 370);
    write('→', 490, 258, 67, '#b9865c');
    write(data.arrival, 735, 287, 130, '#232329', true, 440);
    write(data.origin === 'GMP' ? '서울 김포' : data.origin === 'ICN' ? '인천' : data.origin, 45, 346, 34);
    write(data.city, 747, 346, 34, '#232329', false, 420);
    ctx.fillStyle = '#baa788';
    ctx.fillRect(40, 385, w - 80, 2);
    write('가상 출발', 45, 443, 22, '#59585e');
    write('가상 도착', 631, 443, 22, '#59585e');
    write(data.departure, 44, 510, 33, '#232329', true, 535);
    write(data.arrivalTime, 630, 510, 33, '#232329', true, 565);
    if (data.passenger) write('탑승객  ' + data.passenger, 43, 583, 31, '#453d36', true, 705);
    else write(data.preview ? '미리보기' : 'STUDY ATLAS', 43, 583, 21, '#59585e');
    write('집중 목표  ' + data.goal + '분', 798, 583, 26, '#67513b', true, 370);
  } else {
    write('좌석', 35, 160, 25, '#59585e');
    write(data.seat, 28, 305, 125, '#995315', true, w - 54);
    write(
      data.seat.endsWith('A') || data.seat.endsWith('F')
        ? '창가'
        : data.seat.endsWith('C') || data.seat.endsWith('D')
          ? '통로'
          : '가운데',
      38,
      366,
      36,
    );
    ctx.fillStyle = '#483e2c';
    for (let i = 0; i < 47; i++) {
      const x = 42 + i * 7;
      if ((i * 13) % 11 < 8) ctx.fillRect(x, 414, 2 + (i % 4), 83);
    }
    write('0km   STUDY ATLAS', 37, 565, 25, '#59585e', true);
    ctx.strokeStyle = '#b2a28b';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 9]);
    ctx.beginPath();
    ctx.moveTo(4, 95);
    ctx.lineTo(4, 605);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(paper);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
export function prepareTicket(root: THREE.Object3D, data: PassDetails): BoardingPaper {
  root.updateMatrixWorld(true);
  const parts: PaperPart[] = [];
  const fibres: THREE.Object3D[] = [];
  root.traverse((n) => {
    n.layers.set(1);
    if (n.name.startsWith('Ticket_Fibres')) {
      fibres.push(n);
      n.visible = false;
    }
  });
  for (const [name, x0, x1] of [
    ['Ticket_Main', -1.6, 0.75],
    ['Ticket_Stub', 0.75, 1.6],
  ] as const) {
    const mesh = root.getObjectByName(name);
    if (!(mesh instanceof THREE.Mesh)) throw Error('Missing ticket paper');
    const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = new Float32Array(position.count * 2),
      fromTop = new Float32Array(position.count);
    const point = new THREE.Vector3(),
      original = mesh.matrixWorld.clone(),
      inv = original.clone().invert();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(original);
      uv[i * 2] = (point.x - x0) / (x1 - x0);
      uv[i * 2 + 1] = (point.y + 0.625) / 1.25;
      fromTop[i] = (0.625 - point.y) / 1.25;
    }
    mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // The cursor deforms only the segments already torn. Disable the exported global pose.
    mesh.morphTargetInfluences?.fill(0);
    for (const material of materials) material.dispose();
    mesh.material = new THREE.MeshStandardMaterial({
      map: ink(name === 'Ticket_Main', data),
      roughness: 0.86,
      metalness: 0,
      side: THREE.DoubleSide,
      emissive: 0xe6c28c,
      emissiveIntensity: 0.08,
    });
    const localDelta = new THREE.Vector3(0.22, -0.06, 0.08)
      .applyMatrix4(inv)
      .sub(new THREE.Vector3().applyMatrix4(inv));
    // Unpack the authored displacement once. Avoid per-vertex attribute reads
    // and matrix/vector helpers during a drag. Preserve relative and absolute GLBs.
    const morph=mesh.geometry.morphAttributes.position?.[mesh.morphTargetDictionary?.Curl ?? 0];
    const curl=new Float32Array(position.count*3);
    if(morph)for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(morph,i);
      if(!mesh.geometry.morphTargetsRelative){
        point.x-=position.getX(i);
        point.y-=position.getY(i);
        point.z-=position.getZ(i);
      }
      point.toArray(curl,3*i);
    }
    position.setUsage(THREE.DynamicDrawUsage);
    const normal=mesh.geometry.getAttribute('normal');
    if(normal instanceof THREE.BufferAttribute)normal.setUsage(THREE.DynamicDrawUsage);
    parts.push({
      mesh,
      position,
      base: Float32Array.from(position.array),
      curl,
      fromTop,
      localDelta,
    });
  }
  // Animate the existing rigid pieces in pass coordinates after Curl finishes.
  // Preserve the authored mesh, UVs, fibres and original local transforms.
  const pieces=parts.map(({mesh})=>({
    mesh, origin:mesh.matrix.clone(), parent:mesh.parent!.matrixWorld.clone(),
    inverse:mesh.parent!.matrixWorld.clone().invert()
  }))
  const motion=new THREE.Matrix4()
  return {
    root,
    separate(t) {
      for(const {mesh,origin,parent,inverse} of pieces){
        const stub=mesh.name==='Ticket_Stub'
        motion.makeRotationZ(stub ? -.20*t*t : .035*t)
        motion.setPosition(stub ? .24*t : -.09*t, stub ? -1.45*t*t : -.025*t, -.04*t)
        motion.premultiply(inverse).multiply(parent).multiply(origin)
        motion.decompose(mesh.position,mesh.quaternion,mesh.scale)
      }
      for(const fibre of fibres) fibre.visible=t<.13
    },
    update(p) {
      for (const part of parts) {
        const {base,curl,localDelta,position}=part;
        const output=position.array;
        const slide=part.mesh.name==='Ticket_Stub'?p:0;
        const dx=localDelta.x*slide,dy=localDelta.y*slide,dz=localDelta.z*slide;
        for (let i = 0; i < part.position.count; i++) {
          const weight = p >= 1 ? 1 : THREE.MathUtils.smoothstep(p - part.fromTop[i], 0, 0.14);
          const j=i*3;
          output[j]=base[j]+(curl[j]+dx)*weight;
          output[j+1]=base[j+1]+(curl[j+1]+dy)*weight;
          output[j+2]=base[j+2]+(curl[j+2]+dz)*weight;
        }
        part.position.needsUpdate = true;
        updatePaperNormals(part.mesh.geometry);
      }
      for (const fibre of fibres) fibre.visible = p > 0.01;
    },
  };
}
