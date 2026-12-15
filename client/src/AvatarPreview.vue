<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import * as T from 'three'
import {GLTFLoader,type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {productPhoto} from './productPhoto'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {dresser,avatarAsset,crewKind,type Outfit} from './wardrobe'
import {Minus,Plus} from 'lucide-vue-next'
const props=defineProps<{outfit:Outfit;motion:string;stillImage?:boolean;photoSlots?:string[]}>()
const host=ref<HTMLDivElement>(),loading=ref(true),error=ref(false),side=ref('정면')
let controls:OrbitControls,renderer:T.WebGLRenderer,resize:ResizeObserver,active=true,version=0
let asset:GLTF|undefined,mixer:T.AnimationMixer|undefined,dress:ReturnType<typeof dresser>|undefined,action:T.AnimationAction|undefined
const scene=new T.Scene(),cam=new T.PerspectiveCamera(30,1,.03,24),clock=new T.Clock()
import {lightFigure,shadowFigure} from './figureLight'
let height=1.88,key:T.DirectionalLight|undefined
const loader=new GLTFLoader()
const emit=defineEmits<{portrait:[url:string];ready:[id:string];photo:[slot:string,url:string]}>()
function release(root:T.Object3D){
 root.traverse(n=>{if(n instanceof T.Mesh){n.geometry.dispose();for(const m of [n.material].flat())m.dispose()}
 if(n instanceof T.SkinnedMesh)n.skeleton.dispose()})
}
function clear(){
 if(!asset)return
 mixer?.stopAllAction();mixer?.uncacheRoot(asset.scene)
 scene.remove(asset.scene);dress?.dispose();release(asset.scene);asset=undefined;action=undefined
}
function pose(name:string){
 const clip=asset?.animations.find(c=>c.name===name)
 if(!clip||!mixer)return
 const prior=action
 action=mixer.clipAction(clip).reset()
 const once=['SitDown','StandUp'].includes(name)
 action.setLoop(once?T.LoopOnce:T.LoopRepeat,once?1:Infinity)
 action.clampWhenFinished=once
 if(prior&&prior!==action)prior.crossFadeTo(action,.22,false)
 action.play()
}
function view(label:string,angle:number){
 side.value=label
 const d=2.33*height+.16
 // The long bill hides the eyes from the usual low portrait angle.
 const eyeLevel=props.outfit.kind==='croc'&&angle===0 ? .835 : .63
 cam.position.set(d*Math.sin(angle),height*eyeLevel,-d*Math.cos(angle));controls.target.set(0,height*.512,0)
 controls.update()
}
function zoom(f:number){
 const d=cam.position.sub(controls.target).multiplyScalar(f)
 controls.target.y=T.MathUtils.clamp(height*.512+(2.33*height+.16-d.length())*.16,height*.48,height*.76)
 cam.position.add(controls.target);controls.update()
}
async function load(){
 if(!host.value||!renderer||!active)return
 const token=++version,id=crewKind(props.outfit.kind)
 loading.value=true;error.value=false
 try{
  const g=await loader.loadAsync(avatarAsset(id))
  if(!active||token!==version){release(g.scene);return}
  clear()
  asset=g;dress=dresser(g.scene)
  height=Number(g.scene.getObjectByName('Study_rig')?.userData.height)||1.88
  view('정면',0);shadowFigure(g.scene)
  scene.add(g.scene);mixer=new T.AnimationMixer(g.scene)
  mixer.addEventListener('finished',e=>{if(e.action===action)pose(action.getClip().name==='SitDown'?'Study':'Idle')})
  pose(props.motion);mixer.update(.01)
  loading.value=false;void updateLook()
 }catch{if(token===version){error.value=true;loading.value=false}}
}
watch(()=>props.motion,pose)
watch(()=>props.outfit.kind,load)
const fitting=ref(false)
let selection=0
async function updateLook(){
 if(loading.value||!dress)return
 const rev=++selection,token=version
 emit('ready','')
 dress.apply(props.outfit)
 fitting.value=true
 const ok=await dress.ready
 if(!active||rev!==selection||token!==version)return
 error.value=!ok;fitting.value=false
 if(ok)emit('ready',props.outfit.kind)
 if(ok && props.stillImage){
  try {
   controls.update()
   renderer.render(scene,cam)
   emit('portrait',renderer.domElement.toDataURL('image/png'))
  } catch {error.value=true}
 }
}
watch(error,failed=>{if(failed && props.stillImage)emit('portrait','')})
watch(()=>props.outfit,updateLook,{deep:true})
// Reuse the preview context, never the user's pose or camera. Keep only the
// currently equipped colorways, and coalesce rapid swatch changes.
const printed=new Map<string,string>()
watch([loading,fitting,error,()=>props.photoSlots,()=>props.outfit],(_,__,cleanup)=>{
  if(loading.value||fitting.value||error.value||!props.photoSlots?.length)return
  const timer=window.setTimeout(()=>{
    if(!asset||!active||loading.value||fitting.value)return
    for(const slot of props.photoSlots??[]){
      const o=props.outfit,channel=({top:'color',bottom:'pants',foot:'shoes'} as Outfit)[slot]
      const key=[o.kind,o[slot],o[channel],slot==='bottom'?o.top:''].join(':')
      if(printed.get(slot)===key)continue
      try{
        const data=productPhoto(renderer,asset.scene,o,[slot],224)
        printed.set(slot,key)
        emit('photo',slot,data)
      }catch(e){console.warn('Item photo unavailable',e)}
    }
  },115)
  cleanup(()=>clearTimeout(timer))
},{deep:true,flush:'post'})
onMounted(()=>{
 try{
  renderer=new T.WebGLRenderer({alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  host.value!.append(renderer.domElement)
  controls=new OrbitControls(cam,renderer.domElement)
  controls.enablePan=false;controls.enableDamping=true;controls.minDistance=1.58;controls.maxDistance=6.1
  controls.minPolarAngle=.8;controls.maxPolarAngle=1.85
  controls.addEventListener('start',()=>side.value='')
  view('정면',0)
  if(props.stillImage){
   renderer.setPixelRatio(1)
   renderer.setSize(640,640)
   controls.enabled=false
  } else {
    resize=new ResizeObserver(()=>{
     if(!host.value)return
     const {clientWidth:w,clientHeight:h}=host.value
     cam.aspect=w/Math.max(1,h);cam.fov=30/Math.min(1,Math.max(.5,cam.aspect/.65))
     cam.updateProjectionMatrix();renderer.setSize(w,h)
    });resize.observe(host.value!)
  }
  key=lightFigure(scene,renderer,scene)
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,
    vertexShader:'varying vec2 p;void main(){p=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 p;void main(){gl_FragColor=vec4(.2,.095,.04,.39*(1.-smoothstep(.015,.485,length(p))));}'})
  const shadow=new T.Mesh(new T.PlaneGeometry(1.45,1.07),mat)
  shadow.rotation.x=-Math.PI/2;shadow.position.set(0,.002,-.035);scene.add(shadow)
  const still=matchMedia('(prefers-reduced-motion: reduce)')
  if(!props.stillImage)renderer.setAnimationLoop(()=>{
   if(!active||document.hidden||!host.value?.getClientRects().length)return
   const dt=Math.min(clock.getDelta(),.08)
   if(!still.matches||props.motion!=='Idle'){
    mixer?.update(dt)
    const name=action?.getClip().name
    dress?.move(clock.elapsedTime+.4,name==='Walk'?1:0,['Study','Write','Type','Read'].includes(name||'')?1:0)
   }
   controls.update();renderer.render(scene,cam)
  })
  void load()
 }catch{error.value=true}
})
onBeforeUnmount(()=>{
 active=false;version++;resize?.disconnect();renderer?.setAnimationLoop(null);controls?.dispose();clear()
 key?.shadow.dispose();release(scene);renderer?.dispose();renderer?.forceContextLoss()
})
</script>
<template>
 <div v-if="stillImage" ref="host" hidden aria-hidden="true"></div>
 <div v-else class="portrait">
  <div ref="host" class="orbit" :aria-busy="loading||fitting" aria-label="드래그로 회전, 휠로 확대"></div>
  <p v-if="error" role="alert">모델을 불러오지 못했어요. <button @click="load">다시 열기</button></p>
  <span v-else-if="loading" role="status">피팅 준비 중…</span>
  <div class="lens"><button aria-label="축소" @click="zoom(1.15)"><Minus :size="16"/></button>
   <button v-for="(v,i) in ['정면','측면','후면']" :key="v" :aria-pressed="side===v" @click="view(v,i*Math.PI/2)">{{v}}</button>
   <button aria-label="확대" @click="zoom(.84)"><Plus :size="16"/></button>
  </div>
 </div>
</template>
<style scoped>
.portrait,.orbit{position:absolute;inset:0;overflow:hidden}
.portrait{background:radial-gradient(ellipse at 50% 43%,#fff9f3 0%,#f2e3d6 68%,#d6c3b8 100%);color:#232329}
.orbit{touch-action:none;cursor:grab;bottom:22px;top:10px}
.orbit:active{cursor:grabbing}
.portrait p,.portrait span{position:absolute;top:47%;left:50%;transform:translate(-50%,-50%);background:#fffcf2e8;border-radius:18px;padding:12px;white-space:nowrap}
.lens{display:flex;position:absolute;left:50%;transform:translateX(-50%);bottom:11px;align-items:center;gap:2px;padding:4px;border-radius:32px;background:#fffaf1bd;backdrop-filter:blur(16px);border:1px solid #fff9;box-shadow:0 6px 18px #42241312}
.lens button{display:grid;place-items:center;border:0;background:transparent;color:#232329;font-size:12px;font-weight:650;min-width:34px;height:34px;padding:0 9px;border-radius:20px;white-space:nowrap}
.lens button[aria-pressed=true]{background:#28262a;color:white}
</style>
