import {tailor,essentials,pieces,channels} from './fashion'
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
export type Outfit = Record<string, string>;
export type Catalog = {
  slots: Record<string, Record<string, string>>;
  defaults: Outfit;
  exclusions:Record<string,Record<string,string[]>>;
  sets:Record<string,Outfit>;
  rules: Record<string, { label: string; price?: number }>;
};
export type Wardrobe = {
  outfit: Outfit;
  presets: Record<string, Outfit>;
  owned: string[];
  points: number;
};

export const kinds:Outfit={giraffe:'기린',boy:'고글 소년',girl:'고글 소녀',sheep:'양',snow:'백호',gecko:'레오파드 게코',beagle:'비글',siam:'샴고양이',hamster:'햄스터',croc:'악어',leopard:'표범'}
export const crewKind=(id:string)=>Object.hasOwn(kinds,id)?id:id==='white'?'sheep':['tiger','lion'].includes(id)?'giraffe':'boy'
export const avatarAsset=(id:string)=>'/models/atelier/'+crewKind(id)+'.glb'
export const animal=(id:string)=>!['boy','girl'].includes(crewKind(id))
export const names:Outfit={top:'상의',bottom:'하의',foot:'신발',eyes:'안경',hat:'모자',bag:'가방',neck:'목 장식',audio:'헤드셋',pin:'배지',hair:'헤어',hairColor:'머리색',skin:'피부·털',iris:'눈동자',face:'표정',study:'공부 동작',color:'상의 색',pants:'하의 색',shoes:'신발 색'}
const looks:Record<string,string[]>={
  croc:['493e38','66432c','352d29','racer','wideCargo','court','d28a20'],
  leopard:['373438','536379','352d29','washed','wideDenim','court','92843f'],
  giraffe:['344e88','ed9027','ffe4bf','shirt'],boy:['3155ab','b55727','ffe4bf'],
  girl:['3155ab','b55727','29498e','varsity','cargo','high'],sheep:['225847','fff0d7','573b2d','zip','shorts'],
  snow:['ac4835','423c39','3a3634','leather','cargo','classic','85b6c8'],
  gecko:['25474a','654633','355754','shirt','shorts','trainer','301c14'],
  beagle:['e5a426','313348','f9debb','varsity','shorts','trainer'],
  siam:['ae849b','85715f','f9debb','shirt','shorts','classic','2665a1'],
  hamster:['858459','ffc271','c6602a','zip','puff','classic','301c14'],
}
export function signature(id:string):Outfit {
  const kind=crewKind(id),[color,pants,shoes,top='basic',bottom='cargo',foot='classic',iris='49291c']=looks[kind]
  return {kind,color,pants,shoes,top,bottom,foot,iris,skin:'auto',hair:kind==='girl'?'bob':'crop',hairColor:'854326',face:'normal',pin:'none',hat:'none',audio:'none',eyes:'none',neck:'none',bag:'none',study:'Study'}
}
export const currentLook=(o:Outfit):Outfit=>({...signature(o.kind),...o,kind:crewKind(o.kind)})
export const streetColors:Outfit={racer:'493e38',washed:'373438',wideCargo:'66432c',wideDenim:'536379',court:'352d29'}
export function selectPart(o:Outfit,k:string,v:string){
  if(k==='kind')Object.assign(o,signature(v))
  else {
    if(k==='bottom'&&pieces[o.top]?.joined){
      const base=signature(o.kind)
      o.top=base.top;o.color=base.color
    }
    if(channels[k]){
      const tint=channels[k]
      if(streetColors[v])o[tint]=streetColors[v]
      else if(pieces[v])o[tint]='original'
      else if(o[tint]==='original')o[tint]=signature(o.kind)[tint]
    }
    o[k]=v
  }
  if(k==='hat'&&v!=='none')o.audio='none'
  if(k==='audio'&&v!=='none')o.hat='none'
}
export function dresser(root:T.Object3D){
  const tailorRig=tailor(root)
  const parts=new Map<string,T.Object3D>(),mats=new Map<string,T.MeshStandardMaterial>()
  let anchor:T.SkinnedMesh|undefined
  function prepare(n:T.Object3D,extra=false){
    if(!anchor&&n instanceof T.SkinnedMesh)anchor=n
    if(n.userData.part)parts.set(n.userData.part,n)
    if(!(n instanceof T.Mesh))return
    const old=n.material as T.MeshStandardMaterial
    const key=old.name.replace(/^(Atlas|Crew|Fit)/,'').replace(/_\d+$/,'')
    const id=extra?'street-'+key:key
    if(!mats.has(id)){
      const m=old.clone()
      m.vertexColors=key==='Detail'||!!old.normalMap
      m.roughness=key==='Lens'?.19:key==='Pants'?.77:key==='Iris'?.26:key==='Hair'?.47:.58
      if(key==='Lens'){ m.transparent=true; m.opacity=.61 }
      if(key==='Top'||key==='Pants'){
        // Fibre follows the rest position, so the grain stays on the garment
        // when its bones move. Fade it out before the weave becomes subpixel.
        m.onBeforeCompile=shader=>{
          shader.vertexShader='varying vec3 weavePos;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nweavePos=position;')
          shader.fragmentShader='varying vec3 weavePos;\n'+shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            float grainScale = 1.0-smoothstep(.002, .009, length(fwidth(weavePos)));
            vec2 textile=vec2(weavePos.x + weavePos.z * .89, weavePos.y);
            float stitch=sin(textile.y*982.)*cos(textile.x*880.+textile.y*93.);
            vec3 seed=fract(floor(weavePos*296.)*vec3(.1031,.1030,.0973));
            seed+=dot(seed,seed.yzx+33.33);
            float pore=fract((seed.x+seed.y)*seed.z)-.5;
            float hide=1.-smoothstep(.42,.64,roughness);
            diffuseColor.rgb *= 1.0+grainScale*mix(stitch*.053+pore*.03,pore*.081,hide);`)
        }
      }
      mats.set(id,m)
    }
    n.material=mats.get(id)!
  }
  root.traverse(n=>prepare(n))
  // Native Kai and Leo keep every original mesh. The other rigs load a
  // clothing-only library once, on demand, in their own rest coordinates.
  const native=parts.has('racer')
  let fitting:Promise<void>|undefined,dead=false
  let kit:T.Object3D|undefined
  function releaseKit(scene:T.Object3D){
    scene.removeFromParent()
    scene.traverse(n=>{
      if(n instanceof T.Mesh){n.geometry.dispose();n.material.normalMap?.dispose();n.material.dispose()}
    })
  }
  function loadKit(id:string){
    if(!fitting)fitting=new GLTFLoader().loadAsync('/models/street/'+id+'.glb').then(g=>{
      if(dead){releaseKit(g.scene);return}
      const target=anchor!
      const layers=new T.Group()
      g.scene.traverse(n=>{if(n.userData.part)layers.add(n.clone())})
      for(const layer of layers.children){
        layer.visible=false
        if(layer.userData.part==='shell')layer.userData.part='streetShell'
        layer.traverse(n=>{
          if(n instanceof T.SkinnedMesh){
            if(!n.skeleton.bones.every((b,i)=>b.name===target.skeleton.bones[i]?.name))
              throw Error('Street rig mismatch')
            n.bind(target.skeleton,target.bindMatrix)
            n.frustumCulled=false;n.castShadow=true;n.receiveShadow=true
            n.userData.fitted=true
          }
          prepare(n,true)
        })
      }
      kit=layers
      root.add(layers)
    }).catch(e=>{fitting=undefined;throw e})
    return fitting
  }
  const tail=root.getObjectByName('Flick'),left=root.getObjectByName('FlopL'),right=root.getObjectByName('FlopR')
  const rests=[tail,left,right].map(b=>b?.quaternion.clone()),q=new T.Quaternion(),axis=new T.Vector3(0,0,1),up=new T.Vector3(0,1,0)
  let first=true
  let smiling=false,face='human',kind='boy'
  return {
    get ready(){return tailorRig.ready},
    apply(outfit:Outfit){
      const o=currentLook(outfit)
      // On entry the file contains every legacy accessory. Hold a complete
      // signature outfit until the first async outfit can replace it in full.
      if(first){
        first=false
        if(Object.keys(channels).some(k=>pieces[o[k]]||!native&&streetColors[o[k]])){
          const initial=signature(o.kind)
          if(essentials[initial.top])initial.top='basic'
          this.apply(initial)
        }
      }
      kind=o.kind
      const top=pieces[o.top]
      if(top?.joined)o.bottom=''
      const human=!animal(kind)
      face=parts.has('open')?'face':human?'human':kind==='sheep'?'wool':kind==='giraffe'?'giraffe':'face'
      const fur=({croc:'887c42',leopard:'f6ac49',snow:'fff0df',gecko:'ffc252',hamster:'f59e42',sheep:'c68f67',giraffe:'ffb536'} as Outfit)[kind]||'ffcc9e'
      const base=signature(kind)
      const cloth=(s:string)=>o[channels[s]]==='original'?pieces[o[s]]?.dye??base[channels[s]]:o[channels[s]]
      const dyes:Outfit={Skin:o.skin==='auto'?fur:o.skin,Hair:o.hairColor,Iris:o.iris,Top:o.top==='star'?'523b91':cloth('top'),Pants:top?.joined?cloth('top'):cloth('bottom'),Shoes:cloth('foot')}
      const extra=!native&&Object.keys(channels).some(k=>streetColors[o[k]])
      const on=new Set(['core','shell',face,'tail',o.top,o.bottom,o.foot,
        o.top==='racer'?'racerArm':o.top==='washed'?'washedArm':o.top==='varsity'?'contrast':o.top==='tee'||(o.top==='shirt'&&!['siam','giraffe'].includes(kind))?'teeSleeve':'sleeve',
        o.hat,o.neck,o.audio,o.pin,o.bag,o.eyes])
      if (parts.has('woolArm') || parts.has('trimSleeve') || parts.has('puffSleeve')) {
        if (kind==='sheep' && o.bottom==='shorts') { on.delete('shorts'); on.add('fleece') }
        if (kind==='sheep' && o.top==='zip') { on.delete('sleeve'); on.add('woolArm') }
        if (kind==='hamster' && o.top==='zip') { on.delete('sleeve'); on.add('puffSleeve') }
        if (kind==='boy' && o.top==='basic') { on.delete('sleeve'); on.add('trimSleeve') }
      }
      if(human){
        on.add(kind==='girl'?'freckles':'patch')
        if(o.hair==='braid'){on.add('braid');if(parts.has('open'))on.add('fringe')}
        else {on.add('fringe');on.add(o.hair==='bob'?'bob':'short')}
        if(o.hat==='none'&&o.audio==='none'&&o.eyes==='none')on.add('goggles')
      }
      if(top){on.delete('shell');on.delete('sleeve')}
      if(essentials[o.top]){
        for(const part of [o.top,'contrast','teeSleeve','woolArm','puffSleeve'])on.delete(part)
      }
      if(!native&&streetColors[o.top]){on.delete('shell');on.add('streetShell')}
      const skin=({beagle:'fff1dc',siam:'693b28',hamster:'ffdfb7',sheep:'fff0d8'} as Outfit)[kind]||dyes.Skin
      tailorRig.update(o,skin,()=>{
        for(const [id,m] of mats){
          const key=id.replace(/^street-/,'')
          if(dyes[key])m.color.set('#'+dyes[key])
          if(key==='Top')m.roughness=({washed:.91,racer:.79,leather:.448,knit:.93,denim:.84,shirt:.73,zip:.81,hood:.88} as Record<string,number>)[o.top]??.68
        }
        for(const [key,node] of parts)node.visible=on.has(key)
        this.blink(false)
      },extra&&!kit?loadKit(kind):undefined)
      smiling=o.face==='smile'
      this.blink(false)
    },
    blink(shut:boolean){
      const a=parts.get(face==='face'?'open':face+'Eyes'),b=parts.get(face==='face'?'closed':face+'Smile')
      if(a)a.visible=!smiling&&!shut
      if(b)b.visible=smiling||shut
    },
    move(t:number,walk:number,seated:number){
      this.blink(t%4.17<.104)
      if(tail)tail.quaternion.copy(rests[0]!).multiply(q.setFromAxisAngle(up,(.065+.19*walk)*Math.sin(t*4.6)-seated*.72))
      if(kind==='beagle'){
        const flap=.025*Math.sin(t*2)+walk*.126*Math.sin(t*10)
        left?.quaternion.copy(rests[1]!).multiply(q.setFromAxisAngle(axis,flap))
        right?.quaternion.copy(rests[2]!).multiply(q.setFromAxisAngle(axis,-flap))
      }
    },
    dispose(){dead=true;tailorRig.dispose();if(kit)releaseKit(kit);for(const m of mats.values())m.dispose()}
  }
}
