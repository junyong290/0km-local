import * as T from 'three'

// Studio only. The cafe and the aircraft share their own lighting budgets.
export function lightFigure(scene:T.Scene, renderer:T.WebGLRenderer, root:T.Object3D) {
  const key=new T.DirectionalLight(0xfff2e2,1.87),rim=new T.DirectionalLight(0xffe3d0,1.56)
  key.position.set(2.9,4.8,-4.6)
  key.target.position.y=1
  rim.position.set(-3,3,3)
  scene.add(key,key.target,rim,new T.HemisphereLight(0xfff9f3,0xeed7cc,1.81))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const sh=key.shadow
  sh.camera.left=sh.camera.bottom=-1.26
  sh.camera.right=sh.camera.top=1.26
  sh.camera.near=3;sh.camera.far=10
  sh.camera.updateProjectionMatrix()
  sh.intensity=.51;sh.normalBias=.005;sh.bias=-.00024;sh.radius=3.8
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
