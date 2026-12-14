import * as T from 'three'
import {lightFigure} from './figureLight'
import type {Outfit} from './wardrobe'

// Only allow garment groups. In particular, never include the character core
// (it carries the hands and legs), even if some of it uses the Pants material.
const sleeves=new Set(['shell','streetShell','sleeve','contrast','teeSleeve',
  'puffSleeve','trimSleeve','washedArm','racerArm'])
// Four legacy rigs store the foot and sole in a single Detail primitive.
// The uppermost vertex of that layer is on the foot. Remove all triangles
// with its baked pigment, keeping the cream sole and gum tread below it.
function slideSole(g:T.BufferGeometry){
  const p=g.getAttribute('position'),color=g.getAttribute('color'),index=g.index!
  let peak=0
  for(let i=1;i<p.count;i++)if(p.getY(i)>p.getY(peak))peak=i
  if(p.getY(peak)<.1)return g
  const triangles=[]
  for(let i=0;i<index.count;i+=3){
    const j=index.getX(i)
    if(color.getX(j)!==color.getX(peak)||color.getY(j)!==color.getY(peak)||color.getZ(j)!==color.getZ(peak))
      triangles.push(j,index.getX(i+1),index.getX(i+2))
  }
  return g.clone().setIndex(triangles)
}
export function productPhoto(renderer:T.WebGLRenderer,root:T.Object3D,look:Outfit,slots:string[],size=400){
  const scene=new T.Scene(),model=new T.Group(),allowed=new Set(slots.map(k=>look[k]))
  const shorts=slots.includes('bottom')&&look.kind==='sheep'&&look.bottom==='shorts'
  let sole:T.BufferGeometry|undefined
  if(slots.includes('top'))for(const id of sleeves)allowed.add(id)
  function collect(n:T.Object3D){
    if(!(n instanceof T.SkinnedMesh))return
    const id=n.userData.part??n.parent?.userData.part??n.parent?.name
    if(!allowed.has(id)||/Skin|Hair|Lens|Iris/.test(n.material.name))return
    // Short sleeves can share their group with a vertex-painted forearm.
    if(id==='teeSleeve'&&/Detail/.test(n.material.name))return
    let geometry=n.geometry
    if(id==='slides'&&/Detail/.test(n.material.name)){
      geometry=slideSole(geometry)
      if(geometry!==n.geometry)sole=geometry
    }
    // The unskinned Blender rest surface is a complete volume. Rendering a
    // plain Mesh here leaves the live preview, pose and skeleton untouched.
    const piece=new T.Mesh(geometry,n.material)
    piece.name=id
    model.add(piece)
  }
  root.traverseVisible(collect)
  // Mori wears a fleece substitute in the scene. Photograph the shorts
  // pattern, never that fleece, without touching live mesh visibility.
  if(shorts)root.getObjectByName('sheep_shorts')?.traverse(collect)
  if(!model.children.length)throw Error('Missing product surface: '+slots.map(s=>look[s]).join('/'))
  const slot=slots.length===1?slots[0]:'set'
  const yaw=slot==='bag'?2.80:slot==='foot'?.49:slot==='eyes'?.26:.135
  model.rotation.set(slot==='foot'?.32:slot==='hat'?.27:slot==='eyes'?.16:.124,Math.PI+yaw,0,'XYZ')
  model.updateMatrixWorld(true)
  const box=new T.Box3().setFromObject(model,true),extent=box.getSize(new T.Vector3())
  const radius=.56*Math.max(extent.x,extent.y)
  if(!Number.isFinite(radius)||!radius)throw Error('Empty item')
  model.position.copy(box.getCenter(new T.Vector3())).negate()
  scene.add(model)
  const camera=new T.OrthographicCamera(-radius,radius,radius,-radius,.01,12)
  camera.position.z=4
  const oldColor=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha()
  const previous=renderer.getRenderTarget(),shadow=renderer.shadowMap
  const enabled=shadow.enabled,type=shadow.type
  const light=lightFigure(scene,renderer,model)
  light.position.set(-3,4.8,4.6);light.target.position.y=0
  const rim=scene.children.find(x=>x instanceof T.DirectionalLight&&x!==light)!
  rim.position.set(3,3,-3)
  const sc=light.shadow.camera,margin=radius*1.55
  sc.left=sc.bottom=-margin;sc.right=sc.top=margin;sc.updateProjectionMatrix()
  light.shadow.normalBias=Math.min(.004,radius*.009)
  light.shadow.radius=3
  light.shadow.mapSize.setScalar(size>300?1024:512)
  const target=new T.WebGLRenderTarget(size,size,{colorSpace:T.SRGBColorSpace,samples:4})
  try{
    renderer.setRenderTarget(target);renderer.setClearColor(0,0)
    renderer.render(scene,camera)
    renderer.setRenderTarget(previous)
    const rgba=new Uint8Array(size*size*4)
    renderer.readRenderTargetPixels(target,0,0,size,size,rgba)
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=size
    const ctx=canvas.getContext('2d')!,photo=ctx.createImageData(size,size)
    for(let i=0;i<size;i++)photo.data.set(rgba.subarray(4*size*i,4*size*(i+1)),4*size*(size-1-i))
    ctx.putImageData(photo,0,0)
    return canvas.toDataURL('image/webp',.95)
  }finally{
    renderer.setRenderTarget(previous);renderer.setClearColor(oldColor,alpha)
    shadow.enabled=enabled;shadow.type=type
    sole?.dispose();light.shadow.dispose();target.dispose()
  }
}
