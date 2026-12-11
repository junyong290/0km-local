import * as T from 'three';
import type { cabinWorld } from './cabinWorld';

// The stationary view needs exactly one display pixel per framebuffer pixel.
// Keep MSAA, tone mapping, depth and glass blending in the normal scene pass.
// Copy the resolved, premultiplied result on the GPU. Only the sky behind it
// changes between updates of the instruments. Never reuse pixels after a turn.
export function seatRadiance(renderer: T.WebGLRenderer) {
  const composite = new T.Scene();
  const frustum = new T.Frustum(), clip = new T.Matrix4();
  const pose = new T.Matrix4(), projection = new T.Matrix4();
  let frame: T.FramebufferTexture | undefined;
  let key = '', monitor = -1, stillSince = 0;
  const canCopy = renderer.getContext().getContextAttributes()?.alpha === true;

  function invalidate() {
    key = '';
    stillSince = 0;
  }
  function release() {
    frame?.dispose();
    frame = undefined;
    composite.clear();
    invalidate();
  }
  function draw(scene: T.Scene, camera: T.PerspectiveCamera,
                world: ReturnType<typeof cabinWorld>, signature: string) {
    const { view, screen } = world;
    const { width, height } = renderer.domElement;
    view.align(camera, null);
    if (frame && (frame.image.width !== width || frame.image.height !== height)) release();
    // Large monitors fall back to full geometry at the same pixel density.
    if (!canCopy || !signature || world.moving || width * height > 4194304) {
      invalidate();
      return false;
    }
    const now = performance.now();
    if (!stillSince || !pose.equals(camera.matrixWorld) || !projection.equals(camera.projectionMatrix)) {
      pose.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      stillSince = now;
      key = '';
      return false;
    }
    if (now - stillSince < 120) return false;
    // A clock tick off screen must not invalidate the whole window view.
    screen.updateWorldMatrix(true, false);
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const version = screen.visible && frustum.intersectsObject(screen) ? screen.material.map!.version : -1;
    if (!frame || key !== signature || version !== monitor) {
      frame ??= new T.FramebufferTexture(width, height);
      const oldAlpha = renderer.getClearAlpha();
      view.mesh.visible = false;
      try {
        renderer.setClearAlpha(0);
        renderer.render(scene, camera);
        renderer.copyFramebufferToTexture(frame);
      } finally {
        renderer.setClearAlpha(oldAlpha);
        view.mesh.visible = true;
      }
      key = signature;
      monitor = version;
    }
    if (!composite.children.length) composite.add(view.mesh.clone());
    view.align(camera, frame);
    renderer.render(composite, camera);
    return true;
  }
  return { draw, invalidate, dispose: release };
}
