<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { dresser, type Outfit } from './wardrobe';
import { Minus, Plus, RotateCcw } from 'lucide-vue-next';
const props = defineProps<{ outfit: Outfit; motion: string }>();
const host = ref<HTMLDivElement>(),
  error = ref('');
let controls: OrbitControls,
  render: T.WebGLRenderer,
  mixer: T.AnimationMixer,
  clips: T.AnimationClip[] = [],
  dress: ReturnType<typeof dresser> | undefined,
  action: T.AnimationAction | undefined,
  resize: ResizeObserver,
  dead = false;
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(31, 1, 0.04, 30);
function reset() {
  if(!controls)return;
  cam.position.set(0, 1.14, -4.42);
  controls.target.set(0, 0.99, 0);
  controls.update();
}
function zoom(f: number) {
  if(!controls)return;
  cam.position.sub(controls.target).multiplyScalar(f).add(controls.target);
  controls.update();
}
function play() {
  let c = clips.find((c) => c.name === props.motion);
  if (!c) return;
  action?.fadeOut(0.2);
  action = mixer.clipAction(c).reset().fadeIn(0.2).play();
}
watch(() => props.motion, play);
watch(
  () => props.outfit,
  (o) => dress?.apply(o),
  { deep: true },
);
function release(root: T.Object3D) {
  root.traverse((n) => {
    if (n instanceof T.Mesh) {
      n.geometry.dispose();
      n.material.dispose();
      if (n instanceof T.SkinnedMesh) n.skeleton.dispose();
    }
  });
}
onMounted(async () => {
  try {
    render = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: false });
    render.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.value!.append(render.domElement);
    controls = new OrbitControls(cam, render.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minDistance = 2.4;
    controls.maxDistance = 7;
    controls.minPolarAngle = 0.72;
    controls.maxPolarAngle = 1.75;
    reset();
    resize = new ResizeObserver(() => {
      if (!host.value) return;
      let { clientWidth: w, clientHeight: h } = host.value;
      cam.aspect = w / Math.max(1, h);
      cam.fov = 31 / Math.min(1, cam.aspect / 0.75);
      cam.updateProjectionMatrix();
      render.setSize(w, h);
    });
    resize.observe(host.value!);
    const key = new T.DirectionalLight(0xfff1dc, 2.05);
    key.position.set(3, 6, -4);
    const rim = new T.DirectionalLight(0xffddbb, 1.8);
    rim.position.set(-3, 3, 3);
    scene.add(key, rim, new T.HemisphereLight(0xfff9ec, 0xc9cfdf, 1.65));
    const asset = await new GLTFLoader().loadAsync('/models/atlas-party.glb');
    if (dead) {
      release(asset.scene);
      return;
    }
    scene.add(asset.scene);
    clips = asset.animations;
    mixer = new T.AnimationMixer(asset.scene);
    dress = dresser(asset.scene);
    dress.apply(props.outfit);
    play();
    const clock = new T.Clock();
    render.setAnimationLoop(() => {
      mixer.update(Math.min(0.1, clock.getDelta()));
      dress?.blink(clock.elapsedTime % 4.2 < 0.105);
      controls.update();
      render.render(scene, cam);
    });
  } catch {
    error.value = '3D 미리보기를 열 수 없습니다. 브라우저의 그래픽 가속을 확인해 주세요.';
  }
});
onBeforeUnmount(() => {
  dead = true;
  resize?.disconnect();
  render?.setAnimationLoop(null);
  controls?.dispose();
  dress?.dispose();
  release(scene);
  render?.dispose();
  render?.forceContextLoss();
});
</script>
<template>
  <div class="portrait">
    <div class="orbit" ref="host"></div>
    <p v-if="error">{{ error }}</p>
    <div class="lens">
      <button aria-label="축소" @click="zoom(1.15)"><Minus /></button
      ><button aria-label="정면으로" @click="reset"><RotateCcw /></button
      ><button aria-label="확대" @click="zoom(0.87)"><Plus /></button>
    </div>
  </div>
</template>
<style scoped>
.portrait,
.orbit {
  position: absolute;
  inset: 0;
}
.portrait {
  background:
    radial-gradient(ellipse 20% 3% at 50% 86%, #23232945, transparent),
    radial-gradient(ellipse 42% 8% at 50% 86%, #fff6d8bd 95%, transparent 97%),
    radial-gradient(ellipse at 48% 39%, var(--cloud), #e3d8cc 69%, #bbaca5);
}
.orbit {
  touch-action: none;
}
.lens {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  background: #ffffffe0;
  border-radius: 24px;
  padding: 3px;
}
.lens button {
  display: grid;
  place-items: center;
  border: 0;
  background: none;
  width: 40px;
  height: 38px;
}
.lens svg {
  width: 17px;
}
</style>
