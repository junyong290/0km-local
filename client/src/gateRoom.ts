import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

type Parent=T.Object3D
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const matte=(color:number,roughness=.7,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness})
const lit=(color:number)=>new T.MeshBasicMaterial({color})
function place<G extends T.BufferGeometry,M extends T.Material>(parent:Parent,geo:G,mat:M,x:number,y:number,z:number){
  const m=new T.Mesh(geo,mat)
  m.position.set(x,y,z)
  parent.add(m)
  return m
}
function group(parent:Parent,x:number,y:number,z:number,yaw=0){
  const g=new T.Group()
  g.position.set(x,y,z);g.rotation.y=yaw
  parent.add(g)
  return g
}
function tile(size:number){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=size
  return canvas.getContext('2d')!
}
function repeat(c:CanvasRenderingContext2D,x=1,y=x){
  const t=new T.CanvasTexture(c.canvas)
  t.wrapS=t.wrapT=T.RepeatWrapping
  t.repeat.set(x,y)
  return t
}
// Seamless low-frequency sediment bands, aggregate and vein relief.
// Scalar height/roughness map, no photographic light baked into the stone.
function limestone(){
  const n=256,c=tile(n),pixels=c.createImageData(n,n)
  let state=81
  function noise(){state=state*16807%2147483647;return state/2147483647}
  const a=new Float32Array(4096).map(noise)
  function layer(x:number,y:number,k:number){
    const i=Math.floor(x),j=Math.floor(y)
    const at=(s:number,t:number)=>a[(s&(k-1))+64*(t&(k-1))]
    const u=T.MathUtils.smoothstep(x-i,0,1),w=T.MathUtils.smoothstep(y-j,0,1)
    return T.MathUtils.lerp(T.MathUtils.lerp(at(i,j),at(i+1,j),u),T.MathUtils.lerp(at(i,j+1),at(i+1,j+1),u),w)
  }
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=i/n,y=j/n,f=layer(x*8,y*8,8),fine=layer(x*64,y*64,64)
    const strata=layer(x*8,y*32+f*4+fine*.53,8)
    const ridge=Math.max(0,1-Math.abs(strata-.56)*28)
    const value=113+44*f+32*strata+17*fine+noise()*31+ridge*38
    const k=(i+j*n)*4
    pixels.data[k]=pixels.data[k+1]=pixels.data[k+2]=value
    pixels.data[k+3]=255
  }
  c.putImageData(pixels,0,0)
  const t=repeat(c,10,6)
  t.anisotropy=4
  const field=tile(n),normal=field.createImageData(n,n)
  const at=(x:number,y:number)=>pixels.data[4*(((x+n)%n)+((y+n)%n)*n)]
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=4*(y*n+x)
    normal.data[i]=128+at(x-1,y)-at(x+1,y)
    normal.data[i+1]=128+at(x,y+1)-at(x,y-1)
    normal.data[i+2]=normal.data[i+3]=255
  }
  field.putImageData(normal,0,0)
  return {color:t,normal:repeat(field,10,6)}
}

export function gateRoom(renderer:T.WebGLRenderer,backdrop:string,release:(o:Parent)=>void){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,100)
  const target=new T.WebGLRenderTarget(1,1,{samples:2})
  const mirror=new T.WebGLRenderTarget(1,1,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  scene.background=new T.Color(0xffddbd)
  let dirty=true,dead=false,width=0,height=0,flight=-1
  const key=new T.DirectionalLight(0xffddaa,2.05),fill=new T.DirectionalLight(0xfff5e9,1.27)
  key.position.set(-8,4,-7);fill.position.set(1,6,4)
  scene.add(key,fill,new T.HemisphereLight(0xfff6f1,0xe7c9be,1.5))
  const bronze=matte(0xba8759,.36,.37), iron=matte(0x403b39,.42,.24)
  const dark=matte(0x38251f),ash=matte(0x98633c),inlay=lit(0xffd59b)
  const unit=new T.BoxGeometry(),plane=new T.PlaneGeometry()
  // Batch the repeating parts of the stationary window/ceiling. Geometry and
  // materials remain shared. Do not batch the movable seats or animated rigs.
  function combine(m:T.Material){
    const parts=scene.children.filter(o=>o instanceof T.Mesh&&o.material===m&&o.geometry===unit)
    if(parts.length<2)return
    const batch=new T.InstancedMesh(unit,m,parts.length)
    parts.forEach((o,i)=>{o.updateMatrix();batch.setMatrixAt(i,o.matrix);o.removeFromParent()})
    scene.add(batch)
  }
  function slab(parent:Parent,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
    const o=place(parent,unit,m,x,y,z)
    o.scale.set(w,h,d);return o
  }
  function lathe(parent:Parent,m:T.Material,x:number,y:number,z:number,r1:number,r2:number,h:number){
    return place(parent,new T.CylinderGeometry(r1,r2,h,36),m,x,y,z)
  }
  const occlusion=tile(128),fall=occlusion.createRadialGradient(64,64,0,64,64,64)
  fall.addColorStop(0,'#fff');fall.addColorStop(.44,'#ffffffa0');fall.addColorStop(1,'#ffffff00')
  occlusion.fillStyle=fall;occlusion.fillRect(0,0,128,128)
  const soft=new T.CanvasTexture(occlusion.canvas)
  function pool(parent:Parent,x:number,y:number,z:number,w:number,d:number,opacity:number,color=0x241824){
    const spot=place(parent,plane,new T.MeshBasicMaterial({map:soft,color,depthWrite:false,transparent:true,opacity}),x,y,z)
    spot.scale.set(w,d,1);spot.rotation.x=-Math.PI/2
    return spot
  }

  const sky=lit(0xffddbc),horizon=place(scene,plane,sky,0,1.66,-40)
  const jet=group(scene,0,0,-15,2.09)
  // Coalesce the first render and both local downloads. Avoid compiling and
  // painting the full bare room before its backdrop has even decoded.
  let loading=2
  const initial=performance.now()
  const airport=new T.TextureLoader().load(backdrop,t=>{
    loading--
    if(dead){t.dispose();return}
    t.colorSpace=T.SRGBColorSpace;sky.map=t;sky.color.setHex(0xffffff)
    sky.needsUpdate=true;dirty=true
  },undefined,()=>{loading--})
  void new GLTFLoader().loadAsync('/models/aircraft-exterior.glb').then(({scene:model})=>{
    if(dead){release(model);return}
    jet.add(model)
    model.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      for(const m of [o.material].flat()){
        if(!(m instanceof T.MeshStandardMaterial))continue
        const glass=/glaz|laminate/i.test(m.name),alloy=/titanium|leading|silver/i.test(m.name)
        m.metalness=glass?.24:alloy?.45:.12
        m.roughness=glass?.19:alloy?.36:.46
        // Reflect the same horizon as the window, using the view-space
        // normal of the fuselage. This sampler belongs only to this GLB.
        m.onBeforeCompile=shader=>{
          shader.uniforms.apron={value:airport}
          shader.fragmentShader='uniform sampler2D apron;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
            vec3 R=reflect(-normalize(vViewPosition),normal);
            vec3 bounce=texture2D(apron,vec2(.5+.47*R.x,.42+.49*R.y),2.).rgb;
            outgoingLight=mix(outgoingLight,bounce,${glass?'.19':alloy?'.2':'.097'})+vec3(.016,.011,.009);
            #include <opaque_fragment>`)
        }
        m.customProgramCacheKey=()=>glass?'glass':alloy?'alloy':'paint'
      }
    })
    // Metres in the aircraft's source coordinate system. Every wheel
    // touches -4.42. Project the contact onto the photographed apron.
    const tyre=matte(0x211f21),strut=matte(0xafa699,.38,.51)
    for(const [x,z,r] of [[0,-13.3,.39],[-3.6,2.5,.56],[3.6,2.5,.56]]){
      lathe(jet,strut,x,-3,z,.114,.093,2.02)
      const brace=lathe(jet,iron,x,-3,z+.38,.073,.064,1.85)
      brace.rotation.x=.45
      for(const side of [-1,1]){
        lathe(jet,tyre,x+side*.24,-4.42+r,z,r,r,.39).rotation.z=Math.PI/2
        lathe(jet,strut,x+side*.445,-4.42+r,z,r*.48,r*.48,.06).rotation.z=Math.PI/2
      }
      pool(jet,x,-4.42,z,3.1,r*4.8,.96)
      pool(jet,x+1,-4.42,z,5.2,2,.46)
    }
    pool(jet,0,-4.42,0,12,42,.77)
    pool(jet,1,-4.42,3,39,12,.32)
    for(const x of [-6,6])pool(jet,x,-4.42,-1,6,10,.53)
    dirty=true
  }).catch(()=>{/* Keep the complete apron if the model fails. */}).finally(()=>{loading--})

  const stone=limestone()
  const rock=matte(0xbdac9d,.61)
  rock.map=rock.roughnessMap=stone.color
  rock.normalMap=stone.normal;rock.normalScale.setScalar(.18)
  const resolution=new T.Vector2()
  rock.onBeforeCompile=shader=>{
    shader.uniforms.reflection={value:mirror.texture}
    shader.uniforms.size={value:resolution}
    shader.fragmentShader='uniform vec2 size; uniform sampler2D reflection;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 screen=gl_FragCoord.xy/size;
      vec2 tile=vMapUv*vec2(2.,3.);
      vec2 dist=abs(fract(tile)-.5);
      float joint=smoothstep(.493,.5,max(dist.x,dist.y));
      float panels=fract((tile.x+.16*tile.y)*.68);
      float daylight=smoothstep(.015,.092,abs(panels-.5));
      float gold=pow(1.-screen.x,3.)*.24;
      vec3 reflected=texture2D(reflection,vec2(screen.x,1.-screen.y)+normal.xz*.016,3.32).rgb;
      outgoingLight*=.49+.14*daylight+.09*fract(floor(tile.y)*.48+floor(tile.x)*.73);
      outgoingLight+=daylight*gold*vec3(1.,.55,.22);
      outgoingLight=mix(outgoingLight,reflected,.148+.09*screen.y);
      outgoingLight*=1.-.27*joint;
      #include <opaque_fragment>`)
  }
  const floor=place(scene,plane,rock,0,0,2.8)
  floor.scale.set(29,11.6,1);floor.rotation.x=-Math.PI/2

  // Bronze glazing bars with an inset gasket, fine highlights and warm
  // reflections of ceiling strips across the inside of the glass.
  slab(scene,dark,0,.107,-3,30,.214,.16)
  slab(scene,bronze,0,.215,-3,30,.032,.19)
  slab(scene,inlay,0,.038,-2.91,30,.017,.014)
  const glass=new T.MeshBasicMaterial({color:0xffedd5,opacity:.044,transparent:true,depthWrite:false})
  slab(scene,glass,0,1.65,-3.055,30,3.15,.006)
  const reflection=glass.clone();reflection.opacity=.13
  const trimLight=lit(0xdec095)
  for(let i=-6;i<=6;i++){
    const x=i*3.065+.026
    slab(scene,iron,x,1.66,-3, .061,2.95,.11)
    slab(scene,bronze,x,1.66,-2.935,.034,2.95,.014)
    slab(scene,trimLight,x-.019,1.66,-2.93,.007,2.95,.014)
    slab(scene,reflection,x+.85,2.78,-3.072,1.36,.012,.006)
    slab(scene,reflection,x+.85,2.75,-3.072,1.36,.007,.006)
  }
  slab(scene,dark,0,3.33,-2.96,30,.6,.35)
  slab(scene,bronze,0,3.03,-2.92,30,.052,.34)
  slab(scene,inlay,0,3.096,-2.78,30,.033,.015)
  slab(scene,dark,0,3.44,1,30,.2,8)
  const oak=matte(0x895639)
  for(let i=-66;i<=66;i++){
    slab(scene,i%3?ash:oak,i*.137,3.292,1,.094,.13,8)
    if(i%13===0)slab(scene,inlay,i*.137+.068,3.245,1,.028,.032,8)
  }
  for(const m of [ash,oak,dark,inlay,bronze,iron,trimLight,reflection])combine(m)
  // Porcelain lettering on a slim suspended gate sign.
  const plaque=tile(512)
  plaque.canvas.width=1024;plaque.canvas.height=138
  plaque.fillStyle='#282426';plaque.fillRect(0,0,1024,138)
  plaque.strokeStyle='#b58d5b';plaque.lineWidth=3;plaque.strokeRect(6,6,1012,126)
  plaque.fillStyle='#ffbb91';plaque.font='italic bold 86px Georgia,serif'
  plaque.fillText('0km',63,93)
  plaque.fillStyle='#fff1da';plaque.font='600 55px Arial,sans-serif'
  plaque.letterSpacing='5px';plaque.fillText('BOARDING  LOUNGE',304,90)
  const sign=lit(0xffffff)
  sign.map=new T.CanvasTexture(plaque.canvas);sign.map.colorSpace=T.SRGBColorSpace
  const marker=group(scene,0,2.742,-2.685)
  place(marker,plane,sign,0,0,.01).scale.set(1.54,.209,1)
  for(const x of [-.557,.557])slab(marker,iron,x,.222,0,.011,.245,.012)

  // The ribbed weave and grain are independent of the floor tile repeat.
  const linen=tile(64)
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const l=78+((x+y)%3)*35+((x*17+y*11)%53)
    linen.fillStyle='rgb('+l+','+l+','+l+')';linen.fillRect(x,y,1,1)
  }
  function fabric(color:number){
    const m=matte(color,.92)
    m.bumpMap=repeat(linen,4,2);m.bumpScale=.009
    return m
  }
  const oat=fabric(0xd9c0a7),clay=fabric(0xaf735a),thread=matte(0xecc4a1)
  const left=group(scene,0,0,-1.47),right=group(scene,0,0,-1.28)
  function chair(side:Parent,x:number,z:number,angle:number,cloth:T.Material){
    const seat=group(side,x,0,z,angle)
    pool(seat,.08,.006,.04,2.29,1.86,.67)
    pool(seat,0,.01,0,1.39,1.15,.58)
    lathe(seat,iron,0,.047,0,.36,.398,.068)
    lathe(seat,bronze,0,.087,0,.309,.36,.032)
    lathe(seat,dark,0,.165,0,.367,.238,.14)
    const cushion=place(seat,new RoundedBoxGeometry(1.02,.235,.9,5,.113),cloth,0,.366,.065)
    const pos=cushion.geometry.attributes.position
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),z=pos.getZ(i)
      if(pos.getY(i)>0)pos.setY(i,pos.getY(i)-.036*Math.exp(-16*(x*x+z*z)))
    }
    cushion.geometry.computeVertexNormals()
    place(seat,new RoundedBoxGeometry(1.045,.12,.93,4,.054),ash,0,.25,.018)
    // Wrap a padded horseshoe around the squab, with a lower arm at either end.
    const path=(t:number,r:number,y:number)=>{
      const a=t*2.22,back=Math.pow(Math.cos(t*Math.PI*.5),1.48)
      return v(r*Math.sin(a),.261+(.41+.37*back)*y,-r*.89*Math.cos(a)-y*.047)
    }
    const section=[[.46,0],[.54,-.01],[.58,.04],[.61,.23],[.628,.84],[.61,.962],[.58,1],[.524,.994],[.478,.95],[.443,.82],[.407,.15]]
    const coords:number[]=[],indices:number[]=[],uv:number[]=[],n=section.length
    for(let i=0;i<=64;i++){
      for(let k=0;k<n;k++){
        const [r,y]=section[k],u=i*n+k,w=i*n+(k+1)%n
        coords.push(...path(i/32-1,r,y).toArray());uv.push(i/64,k/n)
        if(i<64)indices.push(u,w,u+n,w,w+n,u+n)
        if(k>1&&(i===0||i===64))indices.push(i*n,u-1,u)
      }
    }
    const shell=new T.BufferGeometry()
    shell.setAttribute('position',new T.Float32BufferAttribute(coords,3))
    shell.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    shell.setIndex(indices);shell.computeVertexNormals()
    cloth.side=T.DoubleSide
    place(seat,shell,cloth,0,0,0)
    for(const [r,y] of [[.61,.963],[.581,.059]]){
      const curve=new T.CatmullRomCurve3(Array.from({length:33},(_,j)=>path(j/16-1,r,y)))
      place(seat,new T.TubeGeometry(curve,56,.005,6),thread,0,0,0)
    }
    const pad=place(seat,new RoundedBoxGeometry(.724,.415,.24,5,.113),cloth,0,.649,-.21)
    pad.rotation.x=-.23
    pool(seat,0,.471,-.04,.95,.62,.41)
    const shade=pool(seat,0,.601,-.051,.83,.42,.38)
    shade.rotation.x=-.24
    const roll=place(seat,new RoundedBoxGeometry(.536,.236,.192,5,.09),cloth===oat?clay:oat,.035,.546,-.066)
    roll.rotation.set(-.18,.08,.09)
  }
  function lamp(side:Parent,x:number,z:number){
    const table=group(side,x,0,z)
    pool(table,.08,.007,.075,1.46,1.19,.74)
    lathe(table,bronze,0,.022,0,.228,.247,.043)
    lathe(table,dark,0,.263,0,.055,.117,.475)
    lathe(table,bronze,0,.467,0,.327,.298,.04)
    lathe(table,ash,0,.502,0,.346,.346,.054)
    lathe(table,bronze,0,.547,0,.084,.103,.036)
    lathe(table,bronze,0,.678,0,.018,.022,.259)
    const shade=lit(0xffe4b9),silk=tile(128)
    const grad=silk.createLinearGradient(0,0,0,128)
    grad.addColorStop(0,'#cca997');grad.addColorStop(.64,'#fffdf6');grad.addColorStop(1,'#ffd9a0')
    silk.fillStyle=grad;silk.fillRect(0,0,128,128)
    silk.fillStyle='#72423238'
    for(let i=0;i<128;i+=4)silk.fillRect(i,0,2,128)
    shade.map=repeat(silk,2,1)
    lathe(table,shade,0,.891,0,.117,.181,.211)
    lathe(table,inlay,0,.784,0,.181,.181,.009)
    const glow=pool(table,0,.846,.035,.97,.91,.24,0xffb15f)
    glow.rotation.x=0;glow.material.blending=T.AdditiveBlending
    const bulb=new T.PointLight(0xffb758,.34,1.6)
    bulb.position.y=.775;table.add(bulb)
  }
  function palm(side:Parent,x:number,z:number){
    const pot=group(side,x,0,z)
    pot.scale.set(.96,side===left?.855:1.08,.96)
    lathe(pot,matte(0x716050),0,.278,0,.248,.174,.55)
    lathe(pot,bronze,0,.542,0,.253,.252,.015)
    lathe(pot,dark,0,.555,0,.232,.232,.009)
    pool(pot,.061,.009,0,1.17,.93,.62)
    const leaves=[0x445435,0x707b45,0x364736,0x737033].map(x=>matte(x))
    for(let i=0;i<32;i++){
      const p=i/32,a=i*2.4,blade=new T.PlaneGeometry(1,1,2,12)
      const pos=blade.attributes.position
      for(let j=0;j<pos.count;j++){
        const t=pos.getY(j)+.5,l=pos.getX(j)
        pos.setXYZ(j,l*(.014*(1-t)+.148*Math.sin(Math.PI*t*t)),.49+t*(.57+1.06*p)-t**4*(.43-.34*p),(.72-.49*p)*t*t-.047*Math.abs(l))
      }
      blade.computeVertexNormals()
      const m=leaves[i%4];m.side=T.DoubleSide
      place(pot,blade,m,0,0,0).rotation.y=a
    }
  }
  chair(left,-1.57,.34,.62,clay)
  chair(left,-.24,.02,.63,clay)
  lamp(left,.708,.085)
  palm(left,-.02,-.986)
  chair(right,-.91,-.235,.65,oat)
  chair(right,1.12,.461,-.79,clay)
  lamp(right,.081,.24)
  palm(right,1.157,-.76)

  // Cache the architecture, not the participants. A low-resolution reflected
  // view supplies rough floor reflections without a per-frame mirror pass.
  return {
    texture:target.texture,
    draw(w:number,h:number,depart:number){
      if(!width&&loading&&performance.now()-initial<420)return false
      if(!dirty&&width===w&&height===h&&flight===depart)return true
      const resized=w!==width||h!==height
      if(resized){
        width=w;height=h
        const scale=Math.min(1.5,devicePixelRatio,2560/w,1440/h)
        resolution.set(Math.round(w*scale),Math.round(h*scale))
        target.setSize(resolution.x,resolution.y)
        mirror.setSize(Math.ceil(resolution.x*.375),Math.ceil(resolution.y*.375))
      }
      const aspect=w/h,span=Math.max(51.3,28.8*aspect)
      horizon.scale.set(span,span/3,1)
      const scale=Math.min(.164,aspect*.092)
      jet.scale.setScalar(scale)
      jet.position.set(-1.73*aspect,-.93+4.42*scale,-15)
      const aisle=Math.max(2.11,aspect*2.07)
      marker.position.x=-.81*aspect
      marker.visible=aspect>1.24
      left.position.x=-aisle;right.position.x=aisle-.26
      camera.position.set(depart*.46,1.67+depart*.21,8-depart*2.5)
      const offset=.13-.084*depart
      if(resized||dirty){
        floor.visible=false;camera.position.y*=-1
        camera.setViewOffset(w,h,0,-h*offset,w,h)
        renderer.setRenderTarget(mirror);renderer.render(scene,camera)
        camera.position.y*=-1;floor.visible=true
      }
      camera.setViewOffset(w,h,0,h*offset,w,h)
      renderer.setRenderTarget(target);renderer.render(scene,camera)
      renderer.setRenderTarget(null)
      dirty=false;flight=depart
      return true
    },
    dispose(){
      dead=true;mirror.dispose();target.dispose()
      scene.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose()})
      if(!sky.map)airport.dispose()
      release(scene)
    }
  }
}
