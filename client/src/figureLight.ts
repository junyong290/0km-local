import * as T from 'three'

// Studio only. The cafe and the aircraft share their own lighting budgets.
export function lightFigure(scene:T.Scene, renderer:T.WebGLRenderer, root:T.Object3D) {
  const key=new T.DirectionalLight(0xfff2de,2.04),rim=new T.DirectionalLight(0xffdfc8,1.79)
  key.position.set(2.7,5.2,-4.4)
  key.target.position.y=1
  rim.position.set(-3,3,3)
  scene.add(key,key.target,rim,new T.HemisphereLight(0xfffbf7,0xf0dbd4,1.86))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const sh=key.shadow
  sh.camera.left=sh.camera.bottom=-1.26
  sh.camera.right=sh.camera.top=1.26
  sh.camera.near=3;sh.camera.far=10
  sh.camera.updateProjectionMatrix()
  sh.intensity=.63;sh.normalBias=.008;sh.bias=-.00024;sh.radius=3.2
  sh.mapSize.set(1024,1024)
  key.castShadow=true
  shadowFigure(root)
  return key
}
export function shadowFigure(root:T.Object3D) {
  root.traverse(m=>{
    if(m instanceof T.Mesh){m.castShadow=!m.material.transparent;m.receiveShadow=true}
  })
}
