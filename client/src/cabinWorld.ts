import * as T from 'three';
import { daylight } from './daylight';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CabinSeat } from './aircraftAssets';

export type Instruments = {
  speed: number;
  altitude: number;
  height: number;
  focus: number;
  route: string;
  stage: string;
};
export type Sky = "day" | "sunset" | "night";
export const skyIndex = (sky?: Sky) => sky === "night" ? 2 : sky === "day" ? 0 : 1;
export type Controls = { sky?: Sky; tray: boolean; shade: boolean; lamp: boolean; display: boolean };
export const defaults = (): Controls => ({ sky: "sunset", tray: false, shade: false, lamp: false, display: true });
export const parked: Instruments = {
  speed: 0,
  altitude: 0,
  height: 0,
  focus: 0,
  route: 'AIRWAYS',
  stage: '탑승 준비',
};
export function cabinWorld(wake: () => void) {
  const manager = new T.LoadingManager();
  const ready = new Promise<void>(resolve => { manager.onLoad = resolve; });
  const group = new T.Group(),
    desk = new T.Group(),
    hinge = new T.Group(),
    view = daylight(wake, manager);
  group.visible = false;
  group.add(desk, view.mesh);
  desk.add(hinge);
  const cube = new T.BoxGeometry();
  const wood = new T.TextureLoader(manager).load('/media/daylight-walnut.jpg', wake);
  wood.colorSpace = T.SRGBColorSpace;
  wood.wrapS = wood.wrapT = T.RepeatWrapping;
  wood.anisotropy = 4;
  function box(
    parent: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const obj = new T.Mesh(cube, new T.MeshStandardMaterial({ color, roughness: 0.62 }));
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    parent.add(obj);
    return obj;
  }
  const tray = box(hinge, 0x71513a, 0, 0, 0.17, 0.44, 0.022, 0.34);
  const notebook = box(hinge, 0xf4ebd5, 0, 0.018, 0.18, 0.3, 0.012, 0.206);
  box(notebook, 0x8c7054, 0, 0.51, 0, 0.007, 0.02, 1);
  box(notebook, 0x38404a, 0.38, 0.83, 0.02, 0.019, 0.52, 0.76);
  const shade = box(group, 0xe6dac3, 0, 0, 0, 0.018, 0.76, 0.96);
  const handle = box(shade, 0x927755, 0, -0.44, 0, 2, 0.036, 0.23);
  const light = new T.PointLight(0xffd495, 0, 1.85, 1.6);
  desk.add(light);
  light.position.set(0.08, 1.6, -0.19);
  const mount = box(desk, 0x423329, 0, 0.785, 0, 0.49, 0.83, 0.03);
  const ledge = box(desk, 0xc4a77c, 0, 0.944, 0, 0.45, 0.006, 0.017);
  const panel = box(desk, 0x17191b, 0, 1.11, 0, 0.465, 0.267, 0.026);
  for (const piece of [panel, mount, tray, ledge]) {
    const { x, y, z } = piece.scale;
    piece.geometry = new RoundedBoxGeometry(x, y, z, 3, Math.min(0.018, y * 0.4, z * 0.42));
    piece.scale.setScalar(1);
  }
  mount.material.map = tray.material.map = wood;
  panel.material.roughness = 0.22;
  ledge.material.metalness = 0.53;
  const backing = box(desk, 0x6e5641, 0, 0.63, 0, 0.44, 0.66, 0.36);
  backing.material.map = wood;
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 816;
  // This canvas is read back into WebGL whenever the instruments change.
  // Keep the text raster on the CPU to avoid synchronizing two GPU contexts.
  const ctx = canvas.getContext('2d',{willReadFrequently:true})!,
    map = new T.CanvasTexture(canvas);
  ctx.scale(2,2);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const screen = new T.Mesh(
    new T.PlaneGeometry(0.436, 0.232),
    new T.MeshBasicMaterial({ map, toneMapped: false }),
  );
  desk.add(screen);
  let last = '',
    seat = '',
    z = 0;
  function paint(g: Instruments) {
    const key = [g.stage, g.speed, g.altitude, Math.floor(g.focus), g.route].join('|');
    if (last === key) return;
    last = key;
    ctx.fillStyle = '#101b24';
    ctx.fillRect(0, 0, 768, 408);
    ctx.fillStyle = '#e6c99d';
    ctx.font = '500 28px sans-serif';
    ctx.fillText('0 k m     /     ' + seat + '     ' + g.route, 42, 60, 677);
    ctx.fillStyle = '#fff7ea';
    ctx.font = '400 114px monospace';
    ctx.fillText(
      String(Math.floor(g.focus / 60)).padStart(2, '0') +
        ':' +
        String(Math.floor(g.focus) % 60).padStart(2, '0'),
      37,
      202,
      485,
    );
    ctx.font = '30px sans-serif';
    ctx.fillText('집중 시간', 552, 193);
    ctx.fillStyle = '#8e8775';
    ctx.fillRect(42, 252, 677, 2);
    ctx.fillStyle = '#f5e4cc';
    ctx.font = '32px sans-serif';
    ctx.fillText(
      g.stage + '     ' + g.speed + ' km/h     ' + g.altitude.toLocaleString() + ' ft',
      42,
      335,
      677,
    );
    map.needsUpdate = true;
  }
  // The wall shutter follows the aperture, independently of the passenger's head.
  function place(r: CabinSeat, shift=0) {
    seat = r.seatId;
    last = '';
    const [x, , eyeZ] = r.camera,
      side = Math.sign(x);
    z = r.windowZ ?? eyeZ - 0.096;
    desk.position.set(x, 0, eyeZ);
    const first = r.cabinClass === 'First';
    const fitted = !!r.physicalRow && ![1,4,7].includes(r.physicalRow);
    const distance = first ? 1.18 : fitted ? .749 : .642;
    mount.visible = ledge.visible = panel.visible = !fitted && !first;
    screen.scale.set(first ? 1.31 : fitted ? (r.cabinClass === 'Business' ? 1.088 : .924) : 1, first ? 1.27 : fitted ? .94 : 1, 1);
    tray.scale.set(fitted ? .85 : 1,1,fitted ? .78 : 1);
    tray.position.z = fitted ? .133 : .17;
    notebook.position.z = fitted ? .133 : .18;
    mount.position.z = -distance - 0.032;
    ledge.position.z = -distance;
    mount.material.color.set(r.cabinClass === 'First' ? 0xe0c3ab : 0x88847c);
    backing.position.z = -distance - 0.22;
    backing.visible = false;
    panel.position.z = -distance;
    screen.position.set(0, 1.11, -distance + 0.014);
    // Keep the folded leaf below the display, even in a front-row suite.
    hinge.position.set(0, fitted ? .655 : .596, fitted ? -.768 : -distance+.03);
    suite = first;
    rail.visible = first;
    // Slide behind the outermost lip. A panel in front of the reveal cuts through its bevel.
    shade.position.set(side * (2.482+shift), 1.85, z - 0.02);
    handle.position.y = -0.26;
    handle.position.x = -side;
    tray.material.color.set(r.cabinClass === 'Economy' ? 0xf4e4ce : 0xf9d3a8);
  }
  let moving = true, suite = false;
  const rail = box(desk,0x8b755c,0,.64,-1,.045,.038,.1);
  rail.material.metalness=.55;
  let height = -1,
    open = 0,
    closed = 0;
  function update(dt: number, g: Instruments, ctl: Controls, reduce: boolean, elapsed: number) {
    const smooth = 1 - Math.exp(-dt * 7);
    const target = g === parked ? 9400 : Math.max(0, g.height) * 0.3048;
    // Integrate altitude against elapsed time even when a slow renderer skips frames.
    // At touchdown the ground and instruments must reach the runway together.
    height =
      height < 0 || target === 0 || reduce
        ? target
        : T.MathUtils.lerp(height, target, 1 - Math.exp(-Math.max(0, elapsed) * 2.6));
    const speed = reduce ? 0 : g.speed / 3.6;
    view.update(height, speed, Math.min(0.5, Math.max(0, elapsed)), skyIndex(ctl.sky));
    open = T.MathUtils.lerp(open, +ctl.tray, reduce ? 1 : smooth);
    closed = T.MathUtils.lerp(closed, +ctl.shade, reduce ? 1 : smooth);
    hinge.rotation.x = -(1 - open) * (Math.PI/2 - .13);
    if (suite) {
      hinge.position.set(0,.635+.092*open,-1.143+.45*open);
      rail.scale.z=.035+.45*open;
      rail.position.set(0,hinge.position.y-.029,-1.17+rail.scale.z/2);
    }
    hinge.visible = open > .003 || mount.visible;
    notebook.visible = open > 0.92;
    shade.position.y = 1.94 - 0.765 * closed;
    shade.visible = closed > 0.002;
    light.intensity = T.MathUtils.lerp(light.intensity, ctl.lamp ? 0.64 : 0, smooth);
    screen.visible = ctl.display;
    if (ctl.display) paint(g);
    moving =
      Math.abs(open - Number(ctl.tray)) +
        Math.abs(closed - Number(ctl.shade)) +
        Math.abs(light.intensity - (ctl.lamp ? 0.64 : 0)) >
      0.002;
    return moving || Math.abs(height - target) > 0.2 || speed > 0;
  }
  return {
    group,
    ready,
    place,
    update,
    view,
    screen,
    get moving() {
      return moving;
    },
    get blindAmount() {
      return closed;
    },
    dispose() {
      view.dispose();
      map.dispose();
    },
  };
}
