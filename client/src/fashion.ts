import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import basics from './essentials.json'
import catalog from './fashion.json'
import type { Outfit } from './wardrobe'

export type Piece = {
  id:string; slot:string; name:string; dye:string; accent:string; cut:string
  fabric:string; styles:string[]; features:string[]; joined?:string
}
export const essentials:Record<string,Piece> = basics
export const pieces:Record<string,Piece> = {...catalog.items,...essentials}
export const collections:Record<string,string> = catalog.styles
export const looks = catalog.looks
export const channels:Outfit = {top:'color',bottom:'pants',foot:'shoes'}
export const assetKey=(p:Piece)=>p.slot==='top'?p.id:p.slot+'-'+p.cut
export const preview=(id:string)=>'/models/fashion/'+id+'.webp'
const base='/models/fashion/'
const normals=new Map<string,Promise<T.Texture>>()
function texture(key:string){
  if(!normals.has(key)){
    normals.set(key,new T.TextureLoader().loadAsync(base+key+'.png').then(t=>{
      t.wrapS=t.wrapT=T.RepeatWrapping
      t.repeat.setScalar(key==='cord'?7:5)
      return t
    }).catch(e=>{normals.delete(key);throw e}))
  }
  return normals.get(key)!
}

// CPU templates never enter a scene. Evicting a template is independent
// of the lifetime of every fitted, GPU-resident copy.
const templates=new Map<string,Promise<T.SkinnedMesh[]>>()
async function pattern(key:string){
  const existing=templates.get(key)
  templates.delete(key)
  const result=existing??new GLTFLoader().loadAsync(base+key+'.glb').then(g=>{
    const meshes:T.SkinnedMesh[]=[]
    g.scene.traverse(n=>{if(n instanceof T.SkinnedMesh)meshes.push(n)})
    if(!meshes.length)throw Error(key+' has no skin')
    return meshes
  }).catch(e=>{templates.delete(key);throw e})
  templates.set(key,result)
  if(templates.size>9)templates.delete(templates.keys().next().value!)
  return result
}

// Measurements of the Atlas bind poses in metres. Half chest, depth,
// hem, neck, cuff, wrist X/Z, sleeve radius and half shoe width.
const size:Record<string,number[]> = {
 "croc": [0.36158,0.308,0.62498,1.23799,0.71597,0.41195,-0.092,0.129,0.20473],
 "leopard": [0.33436,0.286,0.52038,1.05779,0.55929,0.3794,-0.092,0.119,0.18359],
 "hamster": [0.4709,0.383,0.45082,0.90833,0.63382,0.39383,-0.243,0.132,0.16961],
 "siam": [0.31995,0.227,0.4775,1.01559,0.56233,0.31034,-0.079,0.109,0.17452],
 "beagle": [0.33637,0.239,0.48969,1.01742,0.61806,0.33421,-0.079,0.115,0.16521],
 "gecko": [0.33747,0.235,0.49834,1.08377,0.73058,0.36334,-0.079,0.112,0.16813],
 "snow": [0.37897,0.271,0.54352,1.06959,0.70808,0.41722,-0.079,0.12,0.17079],
 "sheep": [0.4067,0.339,0.38472,0.83099,0.5452,0.39421,-0.157,0.128,0.20115],
 "girl": [0.23635,0.168,0.62863,1.13787,0.69198,0.28509,-0.04,0.1,0.15716],
 "boy": [0.24625,0.176,0.59668,1.0939,0.65113,0.31072,-0.04,0.099,0.14798],
 "giraffe": [0.21122,0.164,0.64111,1.06603,0.68087,0.27507,-0.04,0.088,0.13667]
}
function fit(geo:T.BufferGeometry,kind:string,slot:string,cut:string,coat:boolean){
  const [a,b,h,n,c,w,z,r,f]=size[kind], [A,B,H,N,C,W,Z,R,F]=size.leopard
  const pet=kind==='hamster'||kind==='sheep'
  const skirt=['split','wrap','skirt'].includes(cut)
  const p=geo.attributes.position, travel=geo.attributes.uv1
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),d=p.getZ(i),s=Math.sign(x)
    let X=x*a/A,Y=h+(y-H)*(n-h)/(N-H),D=d*b/B
    if(slot==='foot'){
      X=x*f/F;Y=y*(pet?.89:1);D=d*(.4+.6*f/F)
    }else if(slot==='bottom'||(y<H-.051&&!travel?.getX(i))){
      const waist=T.MathUtils.smoothstep(y,.145,H)
      if(slot==='bottom'&&!skirt){
        X=x*T.MathUtils.lerp(f/F,pet?a/A:Math.max(f/F*.9,a/A),waist)
        D=d*T.MathUtils.lerp(f/F,Math.max(f/F*.9,b/B),waist)
      }
      if(slot==='bottom'&&coat){X*=.86;D*=.83}
      Y=.14+(y-.14)*(h-.14)/(H-.14)
      if(slot==='bottom'&&y>H-.042)Y-=.022*waist
      if(slot==='top'&&pet)Y+=.065*(1-waist)
    }else{
      const t=travel?.getX(i)??0
      if(t>0){
        // Longitudinal sleeve coordinate from Blender. Follow the cuff
        // without flattening the elbow when the wrist sits above the hem.
        const ease=t
        X=T.MathUtils.lerp(X,s*w+(x-s*W)*r/R,ease)
        Y+=ease*(c-h-(C-H)*(n-h)/(N-H))
        D=T.MathUtils.lerp(D,z+(d-Z)*r/R,ease)
        if(pet){
          // Roll the shoulder cap forward on the two short-armed rigs.
          // Keep the folds, but gather the surplus above, not at, the wrist.
          const bulge=Math.sin(Math.PI*t)
          const cap=T.MathUtils.smoothstep(Math.abs(X),w-.09,w+.10)
          X-=s*bulge*cap*(kind==='hamster'?.062:.039)
          Y+=bulge*(.017+.027*cap)
          D-=bulge*(kind==='hamster'?.084:.036)
        }
      }
    }
    if(slot==='top'&&cut==='coat'&&y<H+.045&&!travel?.getX(i)){
      // Taper the side edges towards the hip while keeping room at the
      // front for cargo pockets. Never alter the body or the trousers.
      const waist=1-T.MathUtils.smoothstep(Math.abs(y-H+.032),.018,.139)
      const side=T.MathUtils.smoothstep(Math.abs(x),.31,.41)
      X*=1-.07*side*waist
    }
    p.setXYZ(i,X,Y,D)
  }
  if(pet&&slot==='top'&&travel&&geo.index){
    // Only relax the highly compressed outer cap. Do not move the shared
    // neckline, wrist, open edges or pieces of hardware.
    const neighbours=new Map<number,number[]>()
    const indices=geo.index.array
    for(let a=0;a<indices.length;a+=3)for(let k=0;k<3;k++){
      const i=indices[a+k],t=travel.getX(i)
      if(t<.07||t>.91||Math.abs(p.getX(i))<w-.035)continue
      const ns=neighbours.get(i)??[]
      ns.push(indices[a+(k+1)%3],indices[a+(k+2)%3])
      neighbours.set(i,ns)
    }
    const next=new T.Vector3(),tmp=new T.Vector3()
    for(let pass=0;pass<4;pass++){
      for(const [i,ns] of neighbours){
        next.set(0,0,0)
        for(const j of ns)next.add(tmp.fromBufferAttribute(p,j))
        next.multiplyScalar(.5/ns.length).addScaledVector(tmp.fromBufferAttribute(p,i),.5)
        p.setXYZ(i,next.x,next.y,next.z)
      }
    }
    geo.computeVertexNormals()
  }
  geo.deleteAttribute('uv1')
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
}
const rough:Record<string,number>={leather:.42,rain:.31,nylon:.57,quilt:.64,metal:.36,knit:.91,fleece:.97,cord:.88,wool:.94}
function finish(m:T.MeshStandardMaterial,item:Piece,map:T.Texture){
  const fabric=item.fabric
  m.vertexColors=true
  m.side=T.FrontSide
  if(m.name.startsWith('Metal'))return
  if(m.name.startsWith('Skin'))return
  m.roughness=rough[fabric]??.81
  m.metalness=fabric==='metal'?.52:0
  m.normalMap=map
  m.normalScale.setScalar(fabric==='fleece'?.71:.47)
  if(item.id==='varsity'&&m.name.startsWith('Trim')){
    m.roughness=.58
    m.normalScale.setScalar(.21)
  }
  if(!m.name.startsWith('Dye'))return
  const print:Record<string,string>={
    plaid:'float band=step(.52,fract(q.x*7.)); float crossBand=step(.52,fract(q.y*7.)); mask=(band+crossBand)*.5;',
    // Average out fine thread at a distance instead of flickering across pixels.
    stripe:'float phase=q.x*41.; float aa=max(.024,.5*fwidth(phase)); mask=mix(1.-smoothstep(.16-aa,.16+aa,abs(fract(phase)-.5)),.32,smoothstep(.20,.53,aa));',
    resort:'mask=step(.47,fract(q.x*8.));',
    denim:'diffuseColor.rgb *= 1.+.18*sin(q.y*42.+sin(q.x*11.))*.5+.095*sin(q.y*21.+sin(q.x*24.));'
  }
  if(item.id==='knit')print.knit='float phase=q.x*36.; diffuseColor.rgb*=1.-.18*pow(.5+.5*cos(phase*6.283),3.)*(1.-smoothstep(.21,.58,fwidth(phase)));'
  if(!print[fabric]&&!['wool','cotton','canvas','knit','fleece','cord','nylon','quilt'].includes(fabric))return
  m.customProgramCacheKey=()=>item.id==='knit'?'atlas-rib':fabric
  m.onBeforeCompile=shader=>{
    shader.uniforms.thread={value:new T.Color('#'+item.accent)}
    shader.vertexShader='varying vec2 q;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nq=uv;')
    shader.fragmentShader='uniform vec3 thread; varying vec2 q;\n'+shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n{float mask=0.;'+(print[fabric]??'')+'diffuseColor.rgb=mix(diffuseColor.rgb,thread,mask); float fuzz=fract(sin(dot(floor(q*485.),vec2(12.9898,78.233)))*43758.54); diffuseColor.rgb*=1.+(fuzz-.5)*.21*(1.-smoothstep(.003,.017,length(fwidth(q))));}')
  }
}

export function tailor(root:T.Object3D){
  let anchor:T.SkinnedMesh|undefined
  root.traverse(n=>{if(!anchor&&n instanceof T.SkinnedMesh)anchor=n})
  let revision=0
  const worn=new Map<string,T.Group>()
  function remove(id:string){
    const group=worn.get(id)!
    group.removeFromParent()
    group.traverse(n=>{if(n instanceof T.Mesh){n.geometry.dispose();n.material.dispose()}})
    worn.delete(id)
  }
  function tint(group:T.Group,item:Piece,look:Outfit,skin:string){
    const color=look[channels[item.slot]]
    group.traverse(n=>{
      if(n instanceof T.Mesh){
        if(n.material.name.startsWith('Dye'))n.material.color.set('#'+(color==='original'?item.dye:color))
        if(n.material.name.startsWith('Skin'))n.material.color.set('#'+skin)
      }
    })
  }
  let pending=Promise.resolve(true)
  return {
    get ready(){return pending},
    update(look:Outfit,skin:string,commit:()=>void, supplement?:Promise<void>){
      const token=++revision
      const wanted=Object.keys(channels).map(s=>pieces[look[s]]).filter(Boolean)
      const coat=!!pieces[look.top]?.features.includes('trench')
      const missing=wanted.filter(p=>!worn.has(p.id)||(p.slot==='bottom'&&worn.get(p.id)?.userData.coat!==coat))
      const apply=()=>{
        for(const key of worn.keys())if(!wanted.some(p=>p.id===key))remove(key)
        for(const item of wanted)tint(worn.get(item.id)!,item,look,skin)
        commit()
        return true
      }
      if(!missing.length&&!supplement){pending=Promise.resolve(apply());return}
      const fitting=Promise.all(missing.map(async p=>{
        const normal=['denim','knit','cord','fleece','leather','wool','mesh','nylon'].includes(p.fabric)?p.fabric:
          ['quilt','metal','rain'].includes(p.fabric)?'nylon':'wool'
        return Promise.all([p,pattern(assetKey(p)),texture(normal)] as const)
      }))
      pending=Promise.all([fitting,supplement]).then(([entries])=>{
        if(token!==revision||!anchor)return false
        const target=anchor
        for(const [item,meshes,map] of entries){
          const group=new T.Group()
          if(worn.has(item.id))remove(item.id)
          group.userData.coat=coat
          group.name=item.id
          for(const src of meshes){
            if(!src.skeleton.bones.every((b,i)=>target.skeleton.bones[i]?.name===b.name))throw Error('Atlas bind order')
            const material=(src.material as T.MeshStandardMaterial).clone()
            finish(material,item,map)
            const geo=src.geometry.clone()
            const slot=src.userData.garment??src.parent?.userData.garment??item.slot
            fit(geo,look.kind,slot,item.cut,!!pieces[look.top]?.features.includes('trench'))
            const mesh=new T.SkinnedMesh(geo,material)
            mesh.name=item.id+'_'+material.name
            mesh.userData.fitted=true
            mesh.bind(target.skeleton,target.bindMatrix)
            mesh.frustumCulled=false
            mesh.castShadow=true;mesh.receiveShadow=true
            group.add(mesh)
          }
          root.add(group);worn.set(item.id,group)
        }
        return apply()
      }).catch(e=>{console.error('0km fitting',e);return false})
    },
    dispose(){revision++;for(const key of worn.keys())remove(key)}
  }
}
