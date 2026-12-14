<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {crewKind,dresser,type Outfit} from './wardrobe'
import {readFlightMedia,visibleAsset} from './flightMedia'
const props=defineProps<{outfit?:Outfit}>(),emit=defineEmits<{done:[]}>()
const host=ref<HTMLDivElement>(),sky=ref<HTMLVideoElement>(),ready=ref(false)
const scene=new T.Scene(),cam=new T.PerspectiveCamera(36,1,.05,40)
let renderer:T.WebGLRenderer|undefined,dead=false,ended=false,resize:ResizeObserver|undefined
const mixers:T.AnimationMixer[]=[]
function finish(){if(!ended&&!dead){ended=true;emit('done')}}
let outfitRig:ReturnType<typeof dresser>|undefined
function release(obj:T.Object3D){
  obj.traverse(n=>{if(n instanceof T.Mesh){
    n.geometry.dispose()
    for(const m of [n.material].flat())m.dispose()
    if(n instanceof T.SkinnedMesh)n.skeleton.dispose()
  }})
}
async function background(){
  const lib=await readFlightMedia(),item=lib.assets.find(v=>v.role==='descent-background')
  if(!item || !visibleAsset(item,lib.scenes.descent) || !item.path || !sky.value || dead)return
  sky.value.src=item.path;await sky.value.play()
}
onMounted(async()=>{
  void background().catch(()=>{})
  try{
    const loader=new GLTFLoader()
    const group=new T.Group();scene.add(group)
    async function asset(name:string){
      const g=await loader.loadAsync('/models/'+name+'.glb')
      if(dead){release(g.scene);throw Error('closed')}
      group.add(g.scene);return g
    }
    const [body,kit]=await Promise.all([asset('atelier/'+crewKind(props.outfit?.kind??'boy')),asset('descent')])
    if(dead || !host.value)return
    const outfit=props.outfit ?? (await (await fetch('/models/wardrobe.json')).json()).defaults
    if(dead)return
    outfitRig=dresser(body.scene);outfitRig.apply(outfit)
    const rig=kit.scene.getObjectByName('Descent') || kit.scene
    rig.add(body.scene)
    for(const [g,name] of [[body,'Idle'],[kit,'Drift']] as const){
      const clip=g.animations.find(a=>a.name===name)
      if(clip){const m=new T.AnimationMixer(g.scene);mixers.push(m);const action=m.clipAction(clip)
        if(name==='Drift'){action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true}
        action.play()}
    }
    const sun=new T.DirectionalLight(0xffdfb6,2.2);sun.position.set(-4,5,-2)
    const rim=new T.DirectionalLight(0xffac69,2);rim.position.set(2,3,4)
    scene.add(sun,rim,new T.HemisphereLight(0xffefe4,0xe9c2bc,1.55))
    renderer=new T.WebGLRenderer({alpha:true,antialias:true})
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
    host.value.append(renderer.domElement)
    const size=()=>{const w=innerWidth,h=innerHeight;cam.aspect=w/h;cam.updateProjectionMatrix();renderer?.setSize(w,h)}
    resize=new ResizeObserver(size);resize.observe(host.value);size()
    // Aim each segment in rig space after the idle clip. Keep the original
    // bone lengths and twist, so clothing and accessories follow the same skin.
    const segments=['Arm','Forearm','Thigh','Shin'].flatMap(part=>['L','R'].map(side=>{
      const bone=body.scene.getObjectByName(part+side) as T.Bone
      return {bone,part,sign:side==='L'?-1:1}
    }))
    const axis=new T.Vector3(),target=new T.Vector3(),delta=new T.Quaternion(),inv=new T.Quaternion(),basis=new T.Quaternion()
    const silk=rig.getObjectByName('Silk')
    const started=performance.now()
    renderer.setAnimationLoop(()=>{
      const t=Math.max(0,(performance.now()-started)/1000),u=Math.min(1,t/5.2)
      for(const m of mixers)m.setTime(t)
      const open=1-Math.pow(1-Math.min(1,t/.85),3)
      rig.getWorldQuaternion(basis)
      for(const {bone,part,sign:s} of segments){
        if(!bone?.parent)continue
        const drift=.06*Math.sin(t*2+s)
        if(part==='Arm')target.set(.9*s,-.08,-.29)
        if(part==='Forearm')target.set(.29*s,.96,-.12)
        if(part==='Thigh')target.set(.08*s,-.83,-.56+drift)
        if(part==='Shin')target.set(.04*s,-.94,.32+drift+s*.09)
        inv.copy(bone.parent.getWorldQuaternion(delta)).invert()
        target.normalize().applyQuaternion(basis).applyQuaternion(inv)
        axis.set(0,1,0).applyQuaternion(bone.quaternion)
        bone.quaternion.premultiply(delta.setFromUnitVectors(axis,target))
      }
      if(silk){silk.scale.set(.66+.34*open,1,.66+.34*open)}
      group.position.set(.22*Math.sin(t*.83),.60-u*1.19+.035*Math.sin(t*2),0)
      group.rotation.y=-.20+.37*u
      const d=Math.max(10.6,9.65/cam.aspect)
      cam.position.set(.18,1.67,-d*(1.09-.09*open));cam.lookAt(0,2.29+.38*(1-u),0)
      renderer!.render(scene,cam);ready.value=true
      if(u>=1)finish()
    })
  }catch{finish()}
})
onBeforeUnmount(()=>{
  dead=true;resize?.disconnect();renderer?.setAnimationLoop(null)
  if(sky.value){sky.value.pause();sky.value.removeAttribute('src');sky.value.load()}
  for(const m of mixers){m.stopAllAction();m.uncacheRoot(m.getRoot())}
  outfitRig?.dispose();release(scene);renderer?.dispose();renderer?.forceContextLoss()
})
</script>
<template>
  <section class="descent" aria-label="낙하산으로 내려오는 중">
    <video ref="sky" muted playsinline aria-hidden="true" @playing="($event.target as HTMLVideoElement).style.opacity='1'" @error="($event.target as HTMLVideoElement).style.opacity='0'"/>
    <div ref="host" class="figure" :class="{ready}"></div>
    <span>0km &nbsp; / &nbsp; 이번 비행의 기록을 저장했어요</span>
    <button autofocus @click="finish">연출 건너뛰기 →</button>
  </section>
</template>
<style scoped>
.descent{position:fixed;inset:0;z-index:10000;animation:arrive .4s ease-out;isolation:isolate;overflow:hidden;background:linear-gradient(#7796bc,#ffc28d 63%,#b98984);color:white}
.descent:before{content:'';position:absolute;inset:-9%;background:linear-gradient(#455e8e4a,#ffab6255),url('/media/cabin-sky.jpg') center/cover;animation:clouds 7s linear both}
@keyframes arrive{from{opacity:.45;filter:brightness(1.3)}}
@keyframes clouds{to{transform:translateY(-6%)}}
video,.figure{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .38s}
.figure.ready{opacity:1}
span,button{position:absolute;padding:12px 19px;border-radius:25px;background:#183334bc;color:white;font-size:14px;backdrop-filter:blur(16px)}
span{left:5%;top:5%}button{right:5%;bottom:6%;border:1px solid #fff8}
</style>
