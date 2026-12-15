import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { avatarAsset, currentLook, dresser, type Outfit } from './wardrobe'
import { lightFigure } from './figureLight'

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
    wardrobe.apply(look)
    if(!await wardrobe.ready)throw Error('Outfit unavailable')
    signal.throwIfAborted()
    renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(640,640,false)
    scene.add(root)
    light=lightFigure(scene,renderer,root)
    if(portrait)light.shadow.mapSize.set(512,512)
    const idle=animations.find(a=>a.name==='Idle')
    if(idle)mixer.clipAction(idle).play()
    const h=Number(root.getObjectByName('Study_rig')?.userData.height)||1.88
    const long=look.kind==='giraffe'
    const span=h*(portrait?(long?.46:.72):1.32)
    const y=h*(portrait?(long?.82:.716):.5)
    camera.left=camera.bottom=-span/2
    camera.right=camera.top=span/2
    camera.updateProjectionMatrix()
    let last=-Infinity
    function draw(ms:number){
      if(!renderer||signal.aborted)return
      if(ms-last>=85){
        last=ms
        const t=ms/1000
        const yaw=angle+(portrait?.063*Math.sin(t*1.4):0)
        const lift=portrait?.09+.036*Math.cos(t*2):.24
        camera.position.set(h*3*Math.sin(yaw),y+h*lift,-h*3*Math.cos(yaw))
        camera.lookAt(0,y,0)
        mixer.setTime(.7+t)
        wardrobe?.move(.7+t,0,0)
        renderer.render(scene,camera)
      }
      return renderer.domElement
    }
    signal.addEventListener('abort',dispose,{once:true})
    const canvas=draw(0)!
    return {draw,canvas,dispose}
  }catch(e){dispose();throw e}
}
