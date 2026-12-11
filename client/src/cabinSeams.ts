import * as THREE from 'three';

// Studio 7.0. At each end of the window run the blank panel has two straight
// slopes, while the last window liner follows a parabola. Their edges meet at
// the sill and crown but diverge by up to 9.5 mm in between.
export function installSeams(root: THREE.Object3D) {
  const ceiling = root.getObjectByName('CabinClosed_Ceiling');
  const name = 'CabinEndPanelReturns';
  if (!ceiling?.getObjectByName('CabinService_01') || ceiling.getObjectByName(name)) return;

  const positions: number[] = [];
  const indices: number[] = [];
  for (const side of [-1, 1]) {
    for (const joint of [-9.0325, 9.355]) {
      const end = Math.sign(joint);
      // Match the actual 48-sample square perimeter of the moulded liner.
      // The return seals grazing views. The overlapping backing catches rays
      // nearly parallel to the return and stops well short of the aperture.
      for (let i = -6; i <= 6; i++) {
        const q = Math.tan(i * Math.PI / 24);
        const y = 1.175 + 0.495 * q;
        const panel = 2.389 - 0.035 * Math.abs(q);
        const liner = 2.390 - 0.036 * q * q;
        const base = positions.length / 3;
        positions.push(
          side * (panel - 0.00015), y, joint,
          side * (liner + 0.00015), y, joint,
          side * (liner + 0.004), y, joint - end * 0.12,
          side * (liner + 0.004), y, joint + end * 0.12,
        );
        if (i === -6) continue;
        for (const a of [base - 4, base - 2]) {
          indices.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xd3c6b5,
    roughness: 0.64,
    side: THREE.DoubleSide,
  }));
  mesh.name = name;
  // Reuse the seated-only ceiling's visibility, lighting pass and disposal.
  ceiling.add(mesh);
}
