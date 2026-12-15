<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as T from 'three'
import { aircraftModel } from './aircraftAssets'
import type { FlightPhase } from './flightMedia'
import { quiet } from './motion'
import { releaseModel } from './loungeRoom'

const props=defineProps<{
  phase:FlightPhase
  seconds:number
  paused:boolean
  suspended:boolean
  angle:'profile'|'chase'
}>()
const emit=defineEmits<{ready:[];failed:[]}>()
const canvas=ref<HTMLCanvasElement>()
const world=new T.Scene(),plane=new T.Group(),gear=new T.Group()
const camera=new T.PerspectiveCamera(33,1,.5,1100)
const smooth=T.MathUtils.smootherstep
let renderer:T.WebGLRenderer|undefined, resize:ResizeObserver|undefined
let frame=0, dead=false, failed=false, ready=false, announced=false
let previous=0, clock=0, changed=performance.now()
let angle=props.angle==='profile'?0:1
const airport=new T.Group()
let airfield:T.Texture,clouds:T.Texture
let road:T.Texture, shade:T.MeshBasicMaterial,beacon:T.MeshBasicMaterial
let markers:T.InstancedMesh

// A repeating 160-metre stretch of tarmac. Draw the surface and paint once;
// changing the UV origin advances the runway even after a large server seek.
function runway(){
  const tile=document.createElement('canvas')
  tile.width=1024;tile.height=1024
  const c=tile.getContext('2d')!
  c.fillStyle='#757454';c.fillRect(0,0,1024,1024)
  c.fillStyle='#655f5c';c.fillRect(374,0,276,1024)
  c.fillStyle='#534f50';c.fillRect(399,0,226,1024)
  for(let x=412;x<=612;x+=20){
    c.fillStyle='#30243128';c.fillRect(x,0,1,1024)
  }
  for(let y=0;y<1024;y+=64){
    c.fillStyle='#180f241f';c.fillRect(374,y,276,1)
  }
  let seed=561
  function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
  for(let i=0;i<11000;i++){
    c.fillStyle=i%2?'#fff5ce0d':'#130e1a10'
    c.fillRect(random()*1024,random()*1024,1+random()*4,random()*28)
  }
  for(const side of [-1,1]){
    c.fillStyle='#e8e5d6';c.fillRect(512+side*112,0,2,1024)
    c.fillStyle='#ddaf62';c.fillRect(512+side*128,0,1,1024)
  }
  for(let y=0;y<1024;y+=256){
    c.fillStyle='#f9f0d5';c.fillRect(510,y,4,145)
  }
  road=new T.CanvasTexture(tile)
  road.colorSpace=T.SRGBColorSpace
  road.wrapT=T.RepeatWrapping
  road.repeat.y=4
  road.anisotropy=Math.min(4,renderer!.capabilities.getMaxAnisotropy())
  // Fade into the photographic terminal instead of ending at a hard edge.
  const field=new T.PlaneGeometry(204.8,640,48,64)
  const positions=field.getAttribute('position')
  const tint=[]
  for(let i=0;i<positions.count;i++){
    tint.push(1,1,1,(1-smooth(Math.abs(positions.getX(i)),36,102))*
      (1-smooth(Math.abs(positions.getY(i)),100,309)))
  }
  field.setAttribute('color',new T.Float32BufferAttribute(tint,4))
  const pavement=new T.Mesh(field,new T.MeshBasicMaterial({map:road,vertexColors:true,transparent:true,depthWrite:false}))
  pavement.rotation.x=-Math.PI/2
  pavement.renderOrder=-4
  airport.add(pavement)
  const lights=new T.MeshBasicMaterial()
  markers=new T.InstancedMesh(new T.SphereGeometry(.155,6,4),lights,84)
  const matrix=new T.Matrix4(),color=new T.Color()
  for(let i=0;i<84;i++){
    const z=(Math.floor(i/2)-21)*10
    markers.setMatrixAt(i,matrix.makeTranslation(i%2?23:-23,.09,z))
    markers.setColorAt(i,color.setHex(i%8<2?0xffda90:0xb5ebff))
  }
  airport.add(markers)
  const shadow=document.createElement('canvas')
  shadow.width=shadow.height=128
  const ctx=shadow.getContext('2d')!
  const gradient=ctx.createRadialGradient(64,64,4,64,64,64)
  gradient.addColorStop(0,'#181224');gradient.addColorStop(1,'#18122400')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
  shade=new T.MeshBasicMaterial({map:new T.CanvasTexture(shadow),transparent:true,depthWrite:false})
  for(const [w,l] of [[12,47],[45,9]]){
    const patch=new T.Mesh(new T.PlaneGeometry(w,l),shade)
    patch.rotation.x=-Math.PI/2;patch.position.set(.8,.04,1)
    patch.renderOrder=-3
    airport.add(patch)
  }
  world.add(airport)
}

// The studio exterior has no landing gear. Keep its geometry untouched and
// articulate retractable struts under the fuselage for the ground sequences.
function undercarriage(){
  const rubber=new T.MeshStandardMaterial({color:0x24232b})
  const alloy=new T.MeshStandardMaterial({color:0x9c9da3,roughness:.46})
  const wheel=new T.CylinderGeometry(.57,.57,.38,24)
  const hub=new T.CylinderGeometry(.29,.29,.405,16)
  const strut=new T.CylinderGeometry(.135,.135,2.6,10)
  for(const [x,z] of [[-2.45,3.4],[2.45,3.4],[0,-12.4]]){
    const leg=new T.Mesh(strut,alloy)
    leg.position.set(x,-2.82,z);gear.add(leg)
    for(const s of [-1,1]){
      for(const part of [new T.Mesh(wheel,rubber),new T.Mesh(hub,alloy)]){
        part.position.set(x+.28*s,-4.13,z)
        part.rotation.z=Math.PI/2
        gear.add(part)
      }
    }
  }
  plane.add(gear)
  beacon=new T.MeshBasicMaterial({color:0xff5132})
  const light=new T.Mesh(new T.SphereGeometry(.155,8,6),beacon)
  light.position.set(0,2.8,-1)
  plane.add(light)
  world.add(plane)
}
function draw(t:number, dt:number){
  const depart=props.phase==='DEPARTURE',cruise=props.phase==='CRUISE'
  const u=cruise?2*Math.PI*(t%63.874)/63.874:0
  const time=cruise?t:Math.min(t,depart?19.274:14.051)
  const rotation=smooth(time,8.4,11.6)
  const height=depart?1.32*Math.pow(Math.max(0,time-10.25),1.78):
    cruise?175+.42*Math.sin(3*u):2.66*Math.pow(Math.max(0,8.45-time),1.15)
  const pitch=depart?.164*rotation:cruise?.018+.009*Math.sin(2*u):
    (.046+.036*smooth(time,5.2,8.1))*(1-smooth(time,8.45,10.45))
  const extension=cruise?0:depart?1-smooth(time,12,14.56):1
  gear.position.y=3*(1-extension);gear.visible=extension>0
  plane.rotation.set(pitch,0,cruise?.06*Math.sin(2*u):0)
  plane.position.y=height+4.7+Math.sin(pitch)*3.4
  beacon.color.setHex((time%1.2)<.11?0xff5838:0xa3392f)
  airport.visible=!cruise
  if(!cruise){
    const distance=depart?time*(10+2.64*time):68*time-3.85*Math.pow(Math.max(0,time-8.45),2)
    road.offset.y=distance/160
    markers.position.z=distance%10
    shade.opacity=.56*(1-smooth(height,0,14))
  }
  // Keep the full wingspan in frame on portrait phones and landscape laptops.
  const target=props.angle==='profile'?0:1
  angle=quiet.value?target:T.MathUtils.lerp(angle,target,1-Math.exp(-4.3*dt))
  const yaw=T.MathUtils.lerp(1.87,.23,angle)+(quiet.value?0:cruise?.14*Math.sin(u):.14*Math.cos(time*.23))
  const range=Math.max(56,84/camera.aspect)+(cruise&&!quiet.value?3*Math.sin(2*u):0)
  const y=plane.position.y
  camera.position.set(Math.sin(yaw)*range,y+range*(.052+.14*angle+(cruise?.062:0)),Math.cos(yaw)*range)
  camera.lookAt(0,y+1.9,0)
  const sky=cruise?clouds:airfield
  const crop=camera.aspect/(sky.image.width/sky.image.height)
  const x=Math.min(.97,crop),v=Math.min(1,.97/crop)
  sky.repeat.set(x,v)
  sky.offset.set((1-x)*(.46+.18*angle+(cruise?.14*Math.sin(u):-.16+.016*time)),(1-v)*.45)
  world.background=sky
  renderer!.render(world,camera)
  if(!announced){announced=true;emit('ready')}
}

function fail(){
  if(dead||failed)return
  failed=true
  cancelAnimationFrame(frame)
  emit('failed')
}
function tick(stamp:number){
  frame=0
  if(dead||failed||!ready||props.suspended||document.hidden)return
  const dt=previous?Math.min(.1,Math.max(0,stamp-previous)/1000):0
  previous=stamp
  const extrapolated=props.seconds+(props.paused?0:T.MathUtils.clamp((stamp-changed)/1000,0,.65))
  if(!dt||props.paused||Math.abs(clock-extrapolated)>.8)clock=extrapolated
  else clock=T.MathUtils.lerp(clock+dt,extrapolated,Math.min(1,dt*5))
  try{draw(Math.max(0,clock),dt)}catch{fail();return}
  if(!props.paused||Math.abs(angle-(props.angle==='profile'?0:1))>.002)frame=requestAnimationFrame(tick)
}
function schedule(){
  if(!frame && !dead && !failed && ready && !props.suspended&&!document.hidden)frame=requestAnimationFrame(tick)
}
function wake(){
  previous=0;changed=performance.now()
  cancelAnimationFrame(frame);frame=0
  schedule()
}
watch(()=>props.seconds,()=>{changed=performance.now()})
watch(()=>[props.phase,props.paused,props.suspended],wake)
watch(()=>props.angle,schedule)
async function loadSky(name:string){
  const map=await new T.TextureLoader().loadAsync('/media/daylight-'+name+'.jpg')
  if(dead||failed)map.dispose()
  map.colorSpace=T.SRGBColorSpace
  return map
}
onMounted(async()=>{
  try{
    renderer=new T.WebGLRenderer({canvas:canvas.value,antialias:true})
    canvas.value!.addEventListener('webglcontextlost',fail)
    document.addEventListener('visibilitychange',wake)
    resize=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      if(!width||!height)return
      renderer!.setPixelRatio(Math.min(devicePixelRatio,1.5,2000/width,1440/height))
      renderer!.setSize(width,height,false)
      camera.aspect=width/height;camera.updateProjectionMatrix()
      schedule()
    })
    resize.observe(canvas.value!)
    const sun=new T.DirectionalLight(0xffdfb5,2.18),fill=new T.DirectionalLight(0xf0f7ff,.82)
    sun.position.set(-18,17,-30);fill.position.set(18,14,6)
    world.add(sun,fill,new T.HemisphereLight(0xf7f5ff,0xe0c9b6,1.98))
    runway();undercarriage()
    await Promise.all([
      loadSky('airfield').then(t=>airfield=t),
      loadSky('cruise').then(t=>clouds=t),
      aircraftModel('aircraft-exterior').then(model=>{
        if(dead||failed)releaseModel(model.scene)
        else plane.add(model.scene)
      })
    ])
    if(dead||failed)return
    ready=true
    schedule()
  }catch{fail()}
})
onBeforeUnmount(()=>{
  dead=true
  cancelAnimationFrame(frame)
  resize?.disconnect()
  document.removeEventListener('visibilitychange',wake)
  canvas.value?.removeEventListener('webglcontextlost',fail)
  releaseModel(world)
  clouds?.dispose();airfield?.dispose()
  renderer?.dispose();renderer?.forceContextLoss()
})
</script>
<template>
  <canvas class="airborne-view" ref="canvas" aria-label="항공기 외부 시점"></canvas>
</template>
<style scoped>
.airborne-view{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
</style>
