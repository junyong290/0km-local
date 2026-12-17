import * as T from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { avatarAsset, crewKind, dresser, signature, type Outfit } from './wardrobe'
import { batchTrims } from './avatarDistance'
import { headAnchor } from './headAnchor'
import { quiet } from './motion'
import { loungeRoom, releaseModel } from './loungeRoom'
import type { Guest, viewOf } from './lounge'

const yAxis=new T.Vector3(0,1,0), zAxis=new T.Vector3(0,0,1)
const lerp=T.MathUtils.lerp
function figure(source:GLTF,look:Outfit,phase:number){
  const root=clone(source.scene)
  const clothes=dresser(root)
  clothes.apply(look)
  const anchor=headAnchor(root)
  const height=Number(root.getObjectByName('Study_rig')?.userData.height)||1.88
  // Keep the differences between rigs but allow room for ears and tall hats.
  root.scale.setScalar(Math.pow(1.86/height,.56))
  root.rotation.y=Math.PI
  const mixer=new T.AnimationMixer(root)
  const idle=source.animations.find(clip=>clip.name==='Idle')
  if(idle)mixer.clipAction(idle).play()
  mixer.setTime(phase)
  const head=root.getObjectByName('Head')!,arm=root.getObjectByName('ArmL')!,forearm=root.getObjectByName('ForearmL')!
  const base=[head,arm,forearm].map(part=>part.quaternion.clone())
  const axis=new T.Vector3(), inverse=new T.Quaternion()
  let dead=false, restore:(()=>void)|undefined
  void clothes.ready.then(ok=>{
    if(!ok||dead)return
    anchor.fit()
    restore=batchTrims(root)
  })
  return {
    root,anchor,ready:clothes.ready,
    pose(t:number,dt:number,wave:number,nod:number){
      head.quaternion.copy(base[0]);arm.quaternion.copy(base[1]);forearm.quaternion.copy(base[2])
      mixer.update(dt)
      base[0].copy(head.quaternion);base[1].copy(arm.quaternion);base[2].copy(forearm.quaternion)
      clothes.move(t,0,0)
      head.rotateOnWorldAxis(yAxis,.18*Math.sin(t*1.73)*Math.max(0,Math.sin(t*.64)))
      if(nod>0 && nod<.68) head.rotateX(-.29*Math.sin(nod/.68*Math.PI))
      if(wave>=0 && wave<1.15){
        const lift=Math.sin(wave/1.15*Math.PI)
        arm.rotateOnWorldAxis(zAxis,-lift*1.12)
        axis.copy(zAxis).applyQuaternion(inverse.copy(arm.quaternion).invert())
        forearm.rotateOnWorldAxis(axis,-lift*(1.24+.33*Math.sin(wave*18)))
      }
    },
    dispose(){
      dead=true
      restore?.()
      root.removeFromParent()
      mixer.stopAllAction();mixer.uncacheRoot(root)
      clothes.dispose()
      const skeletons=new Set<T.Skeleton>()
      root.traverse(n=>{if(n instanceof T.SkinnedMesh)skeletons.add(n.skeleton)})
      skeletons.forEach(s=>s.dispose())
    }
  }
}

type Actor = {
  id:string
  kind:string
  key:string
  tag:HTMLElement
  look:Outfit
  phase:number
  ready:boolean
  wave:number
  nod:number
  figure?:ReturnType<typeof figure>
  shadow:T.Mesh
  offset:number
  back:number
  x:number
  y:number
}
export function makeLounge(host:HTMLElement,area:HTMLElement,view:ReturnType<typeof viewOf>,
  loaded:(id:string,ready:boolean)=>void, lost:()=>void){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false})
  if(view.gate)renderer.domElement.style.visibility='hidden'
  host.appendChild(renderer.domElement)
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(22,1,.1,140)
  const room=loungeRoom(renderer,view)
  scene.background=room.texture
  const light=new T.DirectionalLight(0xfff5e7,1.87),rim=new T.DirectionalLight(0xffe2c3,1.79)
  light.position.set(-2.8,4.7,4.6);rim.position.set(view.gate?-4:4,3,-3)
  if(view.gate){rim.color.setHex(0xffd197);rim.intensity=2.26}
  scene.add(light,rim,new T.HemisphereLight(0xfffaf4,0xead6cf,1.86))
  const contact=new T.PlaneGeometry(1.6,1.07)
  const ink=new T.ShaderMaterial({transparent:true,depthWrite:false,
    vertexShader:'varying vec2 p;void main(){p=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:view.gate?`varying vec2 p;void main(){float penumbra=1.-smoothstep(.04,.49,length(p-vec2(.042,.032)));float center=1.-smoothstep(.07,.32,length(p*vec2(1.,1.45)));gl_FragColor=vec4(.05,.026,.024,.43*penumbra+.37*center);}`:'varying vec2 p;void main(){float d=length(p);gl_FragColor=vec4(.088,.047,.055,.48*(1.-smoothstep(.05,.48,d)));}'})
  const ledge=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({color:0x826353,roughness:.7}))
  const trim=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial({color:0xffdaaf}))
  const supports=view.gate?[-1,0,1].map(()=>{
    const leg=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({color:0x5e4132,roughness:.47}))
    scene.add(leg)
    return leg
  }):[]
  scene.add(ledge,trim)
  const loader=new GLTFLoader()
  const originals=new Map<string,GLTF>()
  const queue:Actor[]=[]
  let people:Actor[]=[],dead=false,working=false,elapsed=0,step=0,visible=true
  // Serialize parse + skinning. Share immutable source buffers, not animation
  // mixers, bone matrices or dyes. Keep only the visible group in memory.
  function pump(){
    if(dead||working||!queue.length||document.hidden||!visible)return
    const actor=queue.shift()!
    if(!people.includes(actor)){pump();return}
    working=true
    async function fit(){
      let source=originals.get(actor.kind)
      if(!source){
        source=await loader.loadAsync(avatarAsset(actor.kind))
        if(dead||!people.some(p=>p.kind===actor.kind)){releaseModel(source.scene);return}
        originals.set(actor.kind,source)
      }
      if(dead||!people.includes(actor))return
      actor.figure=figure(source,actor.look,actor.phase)
      if(view.gate)await actor.figure.ready
      if(dead||!people.includes(actor))return
      scene.add(actor.figure.root)
      loaded(actor.id,true)
      if(actor.wave>0)actor.wave=elapsed+.1
    }
    void fit().catch(e=>{
      if(!dead && people.includes(actor)){
        console.warn('Avatar preview unavailable',e)
        actor.tag.classList.add('lounge-preview')
        actor.tag.style.setProperty('--preview','url("/models/atelier/'+actor.kind+'.webp")')
      }
    }).finally(()=>{
      working=false
      if(!dead)step=requestAnimationFrame(pump)
    })
  }
  function remove(p:Actor){
    p.figure?.dispose()
    p.shadow.removeFromParent()
    loaded(p.id,false)
  }
  function sync(guests:readonly Guest[]){
    if(dead)return
    const tags=new Map(Array.from(area.querySelectorAll<HTMLElement>('.lounge-tag')).map(t=>[t.dataset.guest,t]))
    const newcomers=people.length && guests.some(g=>!people.some(p=>p.id===String(g.id)))
    const rows=guests.map((g,i)=>{
      const id=String(g.id),old=people.find(p=>p.id===id),look=g.outfit||signature('boy')
      const key=JSON.stringify(look)
      if(old && old.key===key){
        if(g.ready&&!old.ready)old.nod=elapsed
        old.ready=g.ready
        old.tag=tags.get(id)!
        if(newcomers)old.wave=elapsed+(old.phase%1)*.58
        return old
      }
      const shadow=new T.Mesh(contact,ink)
      shadow.rotation.x=-Math.PI/2
      scene.add(shadow)
      const actor:Actor={id,key,tag:tags.get(id)!,kind:crewKind(look.kind),look,shadow,
        ready:g.ready,phase:Math.random()*6.5+i*1.1,wave:newcomers?elapsed+.12:-9,nod:-9,
        offset:NaN,back:NaN,x:-1,y:-1}
      actor.tag.classList.remove('lounge-preview')
      queue.push(actor)
      return actor
    })
    people.forEach(p=>{if(!rows.includes(p))remove(p)})
    people=rows
    for(const [kind,source] of originals){
      if(!rows.some(p=>p.kind===kind)){releaseModel(source.scene);originals.delete(kind)}
    }
    measure()
    pump()
  }
  let w=0,h=0,focal=0,width=0,height=0,left=0,top=0
  let size=0,pitch=0,feet=0,upper=0,columns=0
  let camZ=0,camY=0,camHorizon=0
  let launch=false,progress=0
  function measure(){
    const frame=host.getBoundingClientRect(), bounds=area.getBoundingClientRect()
    width=Math.max(1,bounds.width);height=Math.max(1,bounds.height)
    left=bounds.left-frame.left;top=bounds.top-frame.top
    const a=Math.max(1,Math.round(frame.width)),b=Math.max(1,Math.round(frame.height))
    if(a!==w||b!==h){
      w=a;h=b
      renderer.setPixelRatio(Math.min(1.6,devicePixelRatio,(view.gate?2560:2260)/w,1500/h))
      renderer.setSize(w,h,false)
      focal=h/(2*Math.tan(camera.fov*Math.PI/360))
      camZ=0
    }
    const two=people.length>4
    columns=Math.max(1,Math.ceil(people.length/(two?2:1)))
    const unit=height/(two?2:1)
    const margin=unit>223?115:unit>154?81:56
    size=Math.max(28,Math.min((unit-margin)/1.1,unit*.66,width/columns*1.045))
    pitch=Math.min(width/columns,Math.max(100,size*.99))
    feet=Math.min(height-12,height*.5+(two?unit*.5:0)+size*.5+Math.min(58,unit*.155))
    upper=feet-unit
    area.style.setProperty('--label-width',Math.min(pitch-6,164)+'px')
    area.style.setProperty('--bubble-width',Math.min(pitch-6,186)+'px')
    area.classList.toggle('lounge-dense',unit<224||pitch<86)
  }
  const point=new T.Vector3()
  function draw(dt:number){
    const still=quiet.value
    const ease=still||!camZ?1:1-Math.exp(-8*dt)
    elapsed+=dt
    progress=launch&&!still ? Math.min(1,progress+dt/2.88):0
    const depart=T.MathUtils.smootherstep(progress,.08,1)
    if(room.draw(w,h,depart)===false)return
    const two=people.length>4
    // Fit the projection to the free portion of the viewport, excluding the
    // actual rail/toolbar bounds. Lens shift keeps the view head-on on phones.
    const distance=focal*1.86/size
    // Even on a tall, narrow display the rear line of shoes must be below
    // the horizon. Keep the shelf shallow so its fascia never fills the view.
    const eye=two?Math.max(3.45,(feet-upper+14)*distance/focal):1.65
    camZ=lerp(camZ,distance,ease)
    camY=lerp(camY,eye,ease)
    camHorizon=lerp(camHorizon,top+feet-eye*focal/distance,ease)
    camera.position.set(0,camY,camZ)
    camera.setViewOffset(w,h,w*.5-left-width*.5,h*.5-camHorizon,w,h)
    camera.updateMatrixWorld()
    const rearDepth=1.85
    const tier=eye+(top+feet-eye*focal/distance-top-upper)*(distance+rearDepth)/focal
    const tierWidth=Math.max(2.6,columns*pitch*(distance+rearDepth)/focal)
    supports.forEach((leg,i)=>{
      leg.visible=two
      if(!two)return
      leg.position.set((i-1)*tierWidth*.408,tier*.5-.12,-rearDepth)
      leg.scale.set(.17,Math.max(.02,tier-.24),.66)
    })
    ledge.visible=trim.visible=two
    if(two){
      ledge.scale.set(tierWidth,.24,1.64)
      ledge.position.set(0,tier-.12,-rearDepth)
      trim.scale.set(tierWidth,.028,.02)
      trim.position.set(0,tier-.08,-rearDepth+.823)
    }
    for(let i=0;i<people.length;i++){
      const p=people[i], back=i>=columns
      const center=back?columns+(people.length-columns-1)/2:(columns-1)/2
      const offset=(i-center)*pitch
      p.offset=Number.isFinite(p.offset)?lerp(p.offset,offset,ease):offset
      p.back=Number.isFinite(p.back)?lerp(p.back,+back,ease):+back
      const z=-p.back*rearDepth
      const x=p.offset*(camZ-z)/focal
      const y=tier*p.back
      const actor=p.figure
      const drop=depart*6
      let px=width*.5+p.offset,py=camHorizon-top+(camY-y-1.89)*focal/(camZ-z)-10
      p.shadow.visible=!!actor && depart<.06
      if(actor){
        actor.root.position.set(x,y-drop,z)
        actor.root.rotation.y=Math.PI-Math.atan2(x,camZ-z)*.85
        actor.root.visible=depart<.7
        p.shadow.position.set(x,y+.013,z+.05)
        if(!still)actor.pose(elapsed+p.phase,dt,elapsed-p.wave,elapsed-p.nod)
        actor.root.updateMatrixWorld()
        actor.anchor.top(point).project(camera)
        py=(1-point.y)*h*.5-top-7
      }
      // A fixed column per balloon prevents two simultaneous speakers from
      // hiding each other. No Vue state mutation or DOM reads in this loop.
      px=Math.round(Math.max(pitch*.5,Math.min(width-pitch*.5,px)))
      py=Math.round(Math.min(height,Math.max(35,py)))
      if(px!==p.x || py!==p.y || !p.tag.style.visibility){
        p.tag.style.left=px+'px';p.tag.style.top=py+'px'
        const feet=camHorizon-top+(camY-y)*focal/(camZ-z)
        p.tag.style.setProperty('--figure-height',Math.max(0,Math.round(feet-py))+'px')
        p.tag.style.visibility='visible'
        p.x=px;p.y=py
      }
    }
    renderer.render(scene,camera)
    if(renderer.domElement.style.visibility)renderer.domElement.style.visibility=''
  }
  let last=0,frame=0
  function animate(time:number){
    if(dead||!visible||document.hidden)return
    draw(last?Math.min(.08,(time-last)/1000):0)
    last=time
    frame=requestAnimationFrame(animate)
  }
  function refresh(){
    cancelAnimationFrame(frame);last=0
    if(!dead&&visible&&!document.hidden){pump();frame=requestAnimationFrame(animate)}
  }
  const observer=new ResizeObserver(measure)
  observer.observe(host);observer.observe(area)
  const visibility=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;refresh()})
  visibility.observe(host)
  document.addEventListener('visibilitychange',refresh)
  function contextLost(){visible=false;refresh();lost()}
  renderer.domElement.addEventListener('webglcontextlost',contextLost)
  measure()
  refresh()
  return {
    sync,
    begin(start:boolean){launch=start},
    dispose(){
      dead=true
      cancelAnimationFrame(frame);cancelAnimationFrame(step)
      observer.disconnect();visibility.disconnect()
      document.removeEventListener('visibilitychange',refresh)
      renderer.domElement.removeEventListener('webglcontextlost',contextLost)
      queue.length=0
      people.forEach(remove);people=[]
      originals.forEach(source=>releaseModel(source.scene));originals.clear()
      contact.dispose();ink.dispose();releaseModel(scene)
      room.dispose()
      renderer.dispose();renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }
}
