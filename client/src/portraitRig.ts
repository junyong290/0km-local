import * as T from 'three'
import type { Pose } from './portraitTrack'

// Bind-space metres from figure-sheet / the fitted face sockets. The eyes
// sit behind the glasses socket. Exclude ears, hair and hats from width.
//                         eye Y, eye Z, cheek radius, lip Y, lip half-span
const landmarks: Record<string,number[]> = {
  boy:     [1.286,-.358,.360,1.174,.041],
  girl:    [1.316,-.368,.395,1.213,.041],
  giraffe: [1.697,-.246,.227,1.544,.069],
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
  const ink=new T.Color(kind==='giraffe'?'#ae6734':kind==='gecko'?'#623821':kind==='leopard'?'#41271c':
    kind==='croc'?'#53381b':'#43281c')
  const jawTravel=kind==='croc'?.046:kind==='giraffe'?.023:r<.05?.032:.041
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
      const opening=line && u<1 && dy<.03 ? normal.getY(i)*(1-u*u)*jawTravel*.42 : 0
      mouth.setXYZ(i,0,-jawTravel*jaw+opening,-.004*jaw)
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

// Compress the open eye and its iris together on the way to the authored
// closed eyelid. Only the dressing-room meshes are used, no screen sprites.
function eyelids(open:T.Object3D,y:number) {
  const eyes:T.Mesh[]=[]
  open.traverse(node=>{
    if(!(node instanceof T.Mesh))return
    const g=node.geometry,p=g.attributes.position
    const delta=new T.BufferAttribute(new Float32Array(p.count*3),3)
    for(let i=0;i<p.count;i++)delta.setY(i,(y-p.getY(i))*.75)
    g.morphTargetsRelative=true
    g.morphAttributes.position=[delta]
    node.updateMorphTargets()
    eyes.push(node)
  })
  return (blink:number)=>{
    const amount=T.MathUtils.smoothstep(blink,.09,.57)
    for(const mesh of eyes)mesh.morphTargetInfluences![0]=amount
  }
}

// The GLBs bind Head directly to Spine. Insert a portrait-only neck without
// changing the rest pose. The collar stays on Spine, the top of the existing
// neck bends and the head, glasses, hair and headwear stay rigid together.
function addNeck(root:T.Object3D,spine:T.Bone,head:T.Bone,kind:string){
  const neck=new T.Bone()
  neck.name='PortraitNeck'
  const headY=head.getWorldPosition(new T.Vector3()).y
  const long=kind==='giraffe'
  const length=long?.328:.043
  neck.position.copy(head.position)
  neck.position.y-=length
  spine.add(neck)
  neck.add(head)
  head.position.set(0,length,0)
  root.updateMatrixWorld(true)
  const inverse=neck.matrixWorld.clone().invert()
  const part=root.getObjectByName(kind+(long?'_face':'_core'))
  part?.traverse(node=>{
    if(!(node instanceof T.SkinnedMesh))return
    const s=node.skeleton,body=s.bones.indexOf(spine),skull=s.bones.indexOf(head)
    if(body<0||skull<0)return
    const {position,skinIndex,skinWeight}=node.geometry.attributes
    let changed=false
    for(let i=0;i<position.count;i++){
      const h=position.getY(i)
      if(h<headY-length || Math.abs(position.getX(i))>.25)continue
      let torso=0,cap=0
      for(let j=0;j<4;j++){
        const bone=skinIndex.getComponent(i,j),weight=skinWeight.getComponent(i,j)
        if(bone===body)torso+=weight
        if(bone===skull)cap+=weight
      }
      if(torso<.001 || torso+cap<.999)continue
      const mix=T.MathUtils.smoothstep(h,headY-length,headY+(long?-.08:.062))
      skinIndex.setXYZW(i,body,s.bones.length,skull,0)
      skinWeight.setXYZW(i,torso*(1-mix),torso*mix,cap,0)
      changed=true
    }
    if(changed)node.skeleton=new T.Skeleton([...s.bones,neck],[...s.boneInverses,inverse])
  })
  return neck
}

const clamp=T.MathUtils.clamp

function upperBody(root:T.Object3D,kind:string,spine:T.Bone,head:T.Bone){
  const long=kind==='giraffe',round=kind==='hamster'||kind==='sheep'
  const arms=['ArmR','ArmL'].map(name=>{
    const bone=root.getObjectByName(name)!
    return {bone,home:bone.position.clone(),rest:bone.quaternion.clone()}
  })
  const neck=addNeck(root,spine,head,kind)
  const orientation=new T.Euler(),target=new T.Quaternion()
  return (pose?:Pose)=>{
    const yaw=clamp(pose?.bodyYaw??0,-.72,.72)
    let slope=pose?.shoulder??0,lean=0,shrug=0,spread=0
    if(pose?.shoulders && pose.width>0){
      const [l,r]=pose.shoulders,dx=r.x-l.x,dy=r.y-l.y
      const width=Math.hypot(dx,dy)/pose.width
      if(dx>0 && width>.6 && width<5){
        slope=clamp(Math.atan2(dy,dx),-.55,.55)
        // Measurements relative to the user's cheek width are converted to
        // deltas from each character's own bind pose, never human proportions.
        lean=clamp((pose.x-(l.x+r.x)/2)/pose.width,-.58,.58)
        shrug=clamp(1.19-((l.y+r.y)/2-pose.y)/pose.width,-.45,.45)
        spread=clamp(width-2.32*Math.cos(yaw),-.64,.64)
      }
    }
    spine.rotation.set(-shrug*.16,yaw,slope,'ZYX')
    const pitch=pose?.pitch??0,roll=pose?.angle??0,turn=pose?.yaw??0
    neck.rotation.set(-pitch*.27,(turn-yaw)*.32,(roll-slope)*.16+lean*(long?.28:.43),'ZYX')
    // Match the eyes in camera space, cancelling both parent rotations.
    target.setFromEuler(orientation.set(-pitch,turn,roll,'ZYX'))
    head.quaternion.copy(spine.quaternion).multiply(neck.quaternion).invert().multiply(target)
    for(const {bone,home,rest} of arms){
      const side=Math.sign(home.x),reach=Math.abs(home.x)
      bone.position.copy(home)
      bone.position.x+=home.x*spread*.047
      bone.position.y+=reach*(shrug*(round?.08:.13)-side*slope*.035)
      bone.quaternion.setFromEuler(orientation.set(shrug*.13-side*yaw*.04,0,
        side*spread*.125-slope*.21,'ZXY')).multiply(rest)
    }
  }
}

export function portraitRig(root:T.Object3D,kind:string,span:number) {
  const head=root.getObjectByName('Head'),spine=root.getObjectByName('Spine')
  const face=root.getObjectByName(kind+'_face')
  const open=root.getObjectByName(kind+'_open')
  if(!(head instanceof T.Bone) || !(spine instanceof T.Bone) || !face || !open || !landmarks[kind])
    throw Error('Portrait rig unavailable')
  const [y,z,r,mouth,half]=landmarks[kind]
  const express=expressions(face,kind,mouth,half)
  const blink=eyelids(open,y)
  const poseBones=upperBody(root,kind,spine,head)
  const eye=head.worldToLocal(new T.Vector3(0,y,z))
  // Centre the crocodile's long snout and skull together so turning the
  // head cannot crop the tip of the nose out of the offscreen canvas.
  const centre=head.worldToLocal(new T.Vector3(0,y,kind==='croc'?-.27:0))
  const pivot=new T.Vector3(),projected=new T.Vector3()
  const eyeCenter={x:.5,y:.5}
  const poseCamera=(camera:T.OrthographicCamera,pose?:Pose)=>{
    poseBones(pose)
    express(pose)
    blink(pose?.blink??0)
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
