import * as T from 'three'
import type { Pose } from './portraitTrack'

// Bind-space metres from figure-sheet / the fitted face sockets. The eyes
// sit behind the glasses socket. Exclude ears, hair and hats from width.
//                         eye Y, eye Z, cheek radius, lip Y, lip half-span
const landmarks: Record<string,number[]> = {
  boy:     [1.286,-.358,.360,1.174,.041],
  girl:    [1.316,-.368,.395,1.213,.041],
  giraffe: [1.697,-.246,.227,1.561,.079],
  sheep:   [1.064,-.438,.507, .954,.041],
  snow:    [1.394,-.478,.522,1.154,.137],
  gecko:   [1.376,-.439,.496,1.200,.213],
  beagle:  [1.336,-.412,.498,1.136,.146],
  siam:    [1.304,-.398,.423,1.117,.102],
  hamster: [1.205,-.417,.456,1.031,.083],
  croc:    [1.595,-.345,.454,1.374,.236],
  leopard: [1.342,-.426,.454,1.121,.152]
}

// There are no expression tracks in these GLBs. Build two relative morphs
// once, on the portrait's own meshes. Both skin and face details move with
// the jaw. Only the existing drawn mouth curves can increase in thickness.
function expressions(face:T.Object3D,kind:string,y:number,r:number) {
  const meshes:T.Mesh[]=[]
  const ink=new T.Color(kind==='gecko'?'#623821':kind==='leopard'?'#41271c':
    kind==='croc'?'#53381b':'#43281c')
  face.traverse(node=>{
    if(!(node instanceof T.Mesh))return
    const g=node.geometry
    const {position:p,normal,color}=g.attributes
    const smile=new T.BufferAttribute(new Float32Array(p.count*3),3)
    const mouth=new T.BufferAttribute(new Float32Array(p.count*3),3)
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),dy=p.getY(i)-y,front=-p.getZ(i)
      if(front<.12 || Math.abs(x)>r*2.5 || Math.abs(dy)>.2)continue
      const u=Math.abs(x)/r
      const falloff=T.MathUtils.smoothstep(front,.12,.26)*(1-T.MathUtils.smoothstep(u,1,2.5))
      const lip=falloff*Math.exp(-(dy*dy)/.004)
      const lift=lip*Math.min(1,u*u)
      smile.setXYZ(i,x*lip*.16,.03*lift,-.009*lift)
      const jaw=falloff*(1-T.MathUtils.smoothstep(dy,-.06,.035))*T.MathUtils.smoothstep(dy,-.2,-.1)
      const line=color && Math.abs(color.getX(i)-ink.r)<.002 && Math.abs(color.getY(i)-ink.g)<.002
      const opening=line && u<1 && dy<.03 ? normal.getY(i)*(1-u*u)*.016 : 0
      mouth.setXYZ(i,0,-.041*jaw+opening,-.004*jaw)
    }
    g.morphTargetsRelative=true
    g.morphAttributes.position=[smile,mouth]
    node.updateMorphTargets()
    meshes.push(node)
  })
  return (pose?:Pose)=>{
    for(const mesh of meshes){
      mesh.morphTargetInfluences![0]=pose?.smile??0
      mesh.morphTargetInfluences![1]=pose?.mouth??0
    }
  }
}

export function portraitRig(root:T.Object3D,kind:string,span:number) {
  const head=root.getObjectByName('Head'),spine=root.getObjectByName('Spine')
  const face=root.getObjectByName(kind+'_face')
  if(!head || !spine || !face || !landmarks[kind])throw Error('Portrait rig unavailable')
  const [y,z,r,mouth,half]=landmarks[kind]
  const express=expressions(face,kind,mouth,half)
  const eye=head.worldToLocal(new T.Vector3(0,y,z))
  // Centre the crocodile's long snout and skull together so turning the
  // head cannot crop the tip of the nose out of the offscreen canvas.
  const centre=head.worldToLocal(new T.Vector3(0,y,kind==='croc'?-.27:0))
  const pivot=new T.Vector3(),projected=new T.Vector3()
  const eyeCenter={x:.5,y:.5}
  const poseCamera=(camera:T.OrthographicCamera,pose?:Pose)=>{
    const shoulder=pose?.shoulder??0
    // In the atelier bind pose +Z is away from the camera. Compensate the
    // parent spine's roll so the head follows the eyes, not the shoulders.
    spine.rotation.z=shoulder
    head.rotation.set(-(pose?.pitch??0),pose?.yaw??0,(pose?.angle??0)-shoulder,'ZYX')
    express(pose)
    head.localToWorld(pivot.copy(centre))
    camera.position.set(pivot.x,pivot.y-span*(kind==='giraffe'?.17:.036),-6)
    camera.rotation.y=Math.PI
    camera.updateMatrixWorld()
    head.localToWorld(projected.copy(eye)).project(camera)
    eyeCenter.x=(projected.x+1)/2
    eyeCenter.y=(1-projected.y)/2
  }
  return {poseCamera,eyeCenter,faceWidth:2*r/span}
}
