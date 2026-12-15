import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { avatarAsset, currentLook, dresser, type Outfit } from './wardrobe'
import { lightFigure } from './figureLight'
import { portraitRig } from './portraitRig'
import type { Pose } from './portraitTrack'

// A single figure, no room, players or HUD. No independent animation loop.
export async function figure(outfit:Outfit, portrait:boolean, angle:number, signal:AbortSignal) {
  const look=currentLook(outfit)
  signal.throwIfAborted()
  const {scene:root,animations}=await new GLTFLoader().loadAsync(avatarAsset(look.kind))
  const scene=new T.Scene(), mixer=new T.AnimationMixer(root)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,30)
  let renderer:T.WebGLRenderer|undefined, wardrobe:ReturnType<typeof dresser>|undefined
  let light:T.DirectionalLight|undefined
  function dispose(){
    signal.removeEventListener('abort',dispose)
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    wardrobe?.dispose()
    root.traverse(m=>{
      if(m instanceof T.SkinnedMesh)m.skeleton.dispose()
      if(m instanceof T.Mesh){
        m.geometry.dispose()
        for(const material of [m.material].flat()){
          material.map?.dispose()
          material.dispose()
        }
      }
    })
    light?.shadow.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
    renderer=undefined
  }
  try{
    signal.throwIfAborted()
    wardrobe=dresser(root)
    // The smile preset normally locks the eyelids shut. In a live portrait
    // the user's blink controls those two meshes instead.
    wardrobe.apply(portrait?{...look,face:'normal'}:look)
    if(!await wardrobe.ready)throw Error('Outfit unavailable')
    signal.throwIfAborted()
    renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(640,portrait?1040:640,false)
    scene.add(root)
    light=lightFigure(scene,renderer,root)
    if(portrait)light.shadow.mapSize.set(512,512)
    const idle=animations.find(a=>a.name==='Idle')
    if(idle&&!portrait)mixer.clipAction(idle).play()
    const h=Number(root.getObjectByName('Study_rig')?.userData.height)||1.88
    const span=portrait?Math.max(1.48,h*.84):h*1.32
    const rig=portrait?portraitRig(root,look.kind,span):undefined
    camera.left=camera.bottom=-span/2
    camera.right=camera.top=span/2
    // Extend the portrait below the shoulders. The hand mask determines
    // the visible lower edge of the body.
    if(portrait)camera.bottom=-span*1.125
    camera.updateProjectionMatrix()
    let last=-Infinity,lastPose:Pose|undefined
    function draw(ms:number,pose?:Pose){
      if(!renderer||signal.aborted||renderer.getContext().isContextLost())return
      if(pose!==lastPose || (!pose&&ms-last>=85)){
        last=ms
        lastPose=pose
        const t=ms/1000
        if(!rig)mixer.setTime(.7+t)
        wardrobe?.move(.7+t,0,0)
        if(rig){
          rig.poseCamera(camera,pose)
          if(pose)wardrobe?.blink(pose.blink>.42)
          else if(look.face==='smile')wardrobe?.blink(true)
        }else{
          camera.position.set(h*3*Math.sin(angle),h*.74,-h*3*Math.cos(angle))
          camera.lookAt(0,h*.5,0)
        }
        renderer.render(scene,camera)
      }
      return renderer.domElement
    }
    signal.addEventListener('abort',dispose,{once:true})
    const canvas=draw(0)
    if(!canvas)throw Error('Avatar renderer unavailable')
    return {draw,canvas,dispose,eyeCenter:rig?.eyeCenter??{x:.5,y:.5},faceWidth:rig?.faceWidth??1}
  }catch(e){dispose();throw e}
}
