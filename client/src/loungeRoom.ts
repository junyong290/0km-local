import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { viewOf } from './lounge'

// Own canvases, meshes and textures only. The actor clones share source geometry
// and must go through their wardrobe/skeleton release path instead.
export function releaseModel(root:T.Object3D){
  const resources = new Set<{dispose():void}>()
  root.traverse(node=>{
    if(node instanceof T.SkinnedMesh)resources.add(node.skeleton)
    if(!(node instanceof T.Mesh))return
    resources.add(node.geometry)
    for(const m of [node.material].flat()){
      resources.add(m)
      for(const t of Object.values(m))if(t instanceof T.Texture)resources.add(t)
    }
  })
  resources.forEach(r=>r.dispose())
}

function painted(width:number,height:number,paint:(ctx:CanvasRenderingContext2D)=>void){
  const surface=document.createElement('canvas')
  surface.width=width;surface.height=height
  paint(surface.getContext('2d')!)
  const tex=new T.CanvasTexture(surface)
  tex.colorSpace=T.SRGBColorSpace
  return new T.MeshBasicMaterial({map:tex})
}

// One offscreen backdrop on the same renderer. No cabin, game, or second
// animation loop is kept running behind the lounge. Repaint only on resize,
// asset decode and the brief move towards the gate at departure.
export function loungeRoom(renderer:T.WebGLRenderer, view:ReturnType<typeof viewOf>){
  const {gate,cabin,backdrop}=view
  const room=new T.Scene()
  const camera=new T.PerspectiveCamera(36,1,.1,100)
  const target=new T.WebGLRenderTarget(1,1)
  room.background = new T.Color(0xefcbad)
  let dirty=true, dead=false, width=0, height=0, flight=0
  const metal=new T.MeshStandardMaterial({color:cabin?0x776962:0x453830,roughness:.45})
  const brass=new T.MeshStandardMaterial({color:0xb3895f,roughness:.5})
  const walnut=new T.MeshStandardMaterial({color:cabin?0xc0a992:0x785039})
  const hide=new T.MeshStandardMaterial({color:gate?0x875140:cabin?0x3f4657:0x546353})
  const ivory=new T.MeshStandardMaterial({color:0xffecd0})
  const glow=new T.MeshBasicMaterial({color:0xffdfa6})
  const box=new T.BoxGeometry()
  function add(geometry:T.BufferGeometry,material:T.Material,x:number,y:number,z:number,parent:T.Object3D=room){
    const part=new T.Mesh(geometry,material)
    part.position.set(x,y,z)
    parent.add(part)
    return part
  }
  function panel(mat:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,parent?:T.Object3D){
    const mesh=add(box,mat,x,y,z,parent)
    mesh.scale.set(w,h,d)
    return mesh
  }
  const key=new T.DirectionalLight(0xffe5cc,2)
  key.position.set(6,8,2)
  const rim=new T.DirectionalLight(0xffe4ce,1.7)
  rim.position.set(-4,2,-6)
  room.add(key,rim,new T.HemisphereLight(0xfff6ea,0xe0cfb9,1.3))
  const sky=new T.MeshBasicMaterial({color:0xffdebe})
  const horizon=add(new T.PlaneGeometry(),sky,0,3.45,-35)
  new T.TextureLoader().load(backdrop,tex=>{
    if(dead){tex.dispose();return}
    tex.colorSpace=T.SRGBColorSpace
    sky.map=tex
    sky.color.setHex(0xffffff)
    sky.needsUpdate=true
    dirty=true
  })
  const aircraft=new T.Group()
  room.add(aircraft)
  if(gate){
    void new GLTFLoader().loadAsync('/models/aircraft-exterior.glb').then(g=>{
      if(dead){releaseModel(g.scene);return}
      aircraft.add(g.scene)
      dirty=true
    }).catch(()=>{/* The airfield remains visible if the optional exterior is unavailable. */})
    // Dark runway and twin strings of approach lights, behind the glass.
    panel(new T.MeshBasicMaterial({color:0x726464}),0,-.73,-15,120,.12,24)
    const pin=new T.SphereGeometry(.027,6,4)
    const runway=new T.MeshBasicMaterial({color:0xabe0ff})
    for(let i=-28;i<=28;i++){
      add(pin,i%4?glow:runway,i*.59,-.56,-9)
      add(pin,glow,i*.83,-.54,-16)
    }
  }

  // Soft streaks of light echo the windows in a satin floor. No screen-space
  // reflections or dynamic shadow pass are needed for the still architecture.
  const floor=painted(1536,512,c=>{
    const base=c.createLinearGradient(0,0,0,512)
    base.addColorStop(0,'#786053');base.addColorStop(.65,'#bc9f88')
    base.addColorStop(.93,'#ebc3a1');base.addColorStop(1,'#936752')
    c.fillStyle=base;c.fillRect(0,0,1536,512)
    for(let x=0;x<1536;x+=128){
      const light=c.createLinearGradient(x,0,x+128,0)
      light.addColorStop(0,'#39283240');light.addColorStop(.11,'#ffd69705')
      light.addColorStop(.6,'#fff3e339');light.addColorStop(1,'#39283240')
      c.fillStyle=light;c.fillRect(x,0,128,512)
    }
    c.fillStyle='#5f473629'
    for(let i=0;i<512;i+=64)c.fillRect(0,i,1536,1)
    for(let i=0;i<1536;i+=64)c.fillRect(i,0,1,512)
  })
  add(new T.PlaneGeometry(36,13),floor,0,0,2.45).rotation.x=-Math.PI/2
  // Full-height panes at the gate. In flight, warmer curved reveals around
  // smaller windows and a softly illuminated cabin wall below the sill.
  for(let i=-6;i<=6;i++){
    const x=i*3
    if(cabin){
      add(new RoundedBoxGeometry(1.06,6,.51,3,.24),ivory,x,2.75,-4.25)
      panel(ivory,x+1.5,.5,-4.27,3,1,.43)
      panel(ivory,x+1.5,4.66,-4.27,3,1.8,.43)
    }else{
      panel(metal,x,.29+2,-4,.072,5,.1)
      panel(brass,x-.029,2.27,-3.94,.012,5,.01)
    }
  }
  panel(walnut,0,.156,-3.92,36,.31,.16)
  panel(glow,0,.07,-3.83,36,.036,.03)
  panel(walnut,0,4.65,-3.8,36,1.64,.96)
  panel(glow,0,3.82,-3.39,36,.055,.1)
  const chairs=new T.Group()
  const cushion=new RoundedBoxGeometry(1.19,.19,.84,3,.083)
  const seatBack=new RoundedBoxGeometry(1.19,.79,.19,3,.09)
  const side=new RoundedBoxGeometry(.16,.49,.83,3,.065)
  const shadow=painted(192,96,c=>{
    const g=c.createRadialGradient(48,48,4,48,48,48)
    g.addColorStop(0,'#2a1815a0');g.addColorStop(1,'#2a181500')
    c.scale(2,1);c.fillStyle=g;c.fillRect(0,0,96,96)
  })
  shadow.transparent=true;shadow.depthWrite=false
  for(const sign of [-1,1]){
    const wing=new T.Group()
    chairs.add(wing)
    wing.rotation.y=-sign*.34
    wing.position.set(4*sign,0,-2.05)
    for(let i=0;i<2;i++){
      const x=i*sign*1.45
      panel(metal,x,.19,-.04,.88,.35,.62,wing)
      panel(brass,x,.282,-.04,1.2,.056,.79,wing)
      add(cushion,hide,x,.405,0,wing)
      add(seatBack,hide,x,.75,-.37,wing).rotation.x=-.19
      for(const dir of [-1,1])add(side,hide,x+dir*.562,.52,.03,wing)
      add(new T.PlaneGeometry(2.6,1.68),shadow,x,.005,.1,wing).rotation.x=-Math.PI/2
    }
    const x=-1.13*sign
    add(new T.CylinderGeometry(.05,.1,.55,20),metal,x,.28,0,wing)
    add(new T.CylinderGeometry(.37,.37,.07,30),walnut,x,.56,0,wing)
    add(new T.CylinderGeometry(.083,.14,.04,16),brass,x,.61,0,wing)
    add(new T.CylinderGeometry(.016,.016,.28,12),brass,x,.75,0,wing)
    add(new T.CylinderGeometry(.113,.17,.225,20),glow,x,.95,0,wing)
    add(new T.PlaneGeometry(1.4,1.1),shadow,x,.006,0,wing).rotation.x=-Math.PI/2
  }
  room.add(chairs)
  const sign=painted(768,134,c=>{
    c.fillStyle='#24242b';c.fillRect(0,0,768,134)
    c.fillStyle='#ffba97';c.font='italic bold 76px Georgia, serif';c.fillText('0km',40,92)
    c.fillRect(221,32,2,70)
    c.fillStyle='#fff0dd';c.font='600 41px sans-serif'
    c.fillText(gate?'BOARDING   LOUNGE':cabin?'SKY   LOUNGE':'CAFÉ   LOUNGE',261,83)
  })
  add(new T.PlaneGeometry(2.2,.384),sign,0,3.5,-3.51)
  for(const side of [-1,1])panel(metal,side*.78,3.77,-3.55,.018,.34,.018)

  return {
    texture:target.texture,
    draw(w:number,h:number,depart:number){
      if(width===w && height===h && !dirty && flight===depart)return
      if(width!==w || height!==h){
        width=w;height=h
        const scale=Math.min(1.5,devicePixelRatio,1860/w,1200/h)
        target.setSize(Math.round(w*scale),Math.round(h*scale))
      }
      dirty=false;flight=depart
      const aspect=w/h
      const skyAspect=sky.map ? sky.map.image.width/sky.map.image.height : 3
      const skyWidth=Math.max(20.8*skyAspect,29*aspect)
      horizon.scale.set(skyWidth,skyWidth/skyAspect,1)
      aircraft.rotation.y=1.94
      aircraft.position.set(Math.min(4.1,aspect*2.3),.48,-15)
      aircraft.scale.setScalar(Math.min(.31,aspect*.21))
      chairs.scale.x=Math.min(1.22,aspect*.69)
      camera.position.set(gate?depart*1.75:0,2.27+depart*.9,9.23-depart*(gate?6.85:1.8))
      camera.setViewOffset(w,h,0,h*(.135-depart*.13),w,h)
      renderer.setRenderTarget(target)
      renderer.render(room,camera)
      renderer.setRenderTarget(null)
    },
    dispose(){dead=true;target.dispose();releaseModel(room)}
  }
}
