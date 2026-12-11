import * as T from 'three';
export type Outfit = Record<string, string>;
export type Catalog = {
  slots: Record<string, Record<string, string>>;
  defaults: Outfit;
  rules: Record<string, { label: string; price?: number }>;
};
export type Wardrobe = {
  outfit: Outfit;
  presets: Record<string, Outfit>;
  owned: string[];
  points: number;
};
// Resolve retired IDs on display only. Leave saved outfits and purchases intact.
export const crewKind = (k:string) => ({tiger:'giraffe',lion:'giraffe',white:'sheep'} as Outfit)[k] || k || 'boy';
export const animal = (k:string) => ['giraffe','sheep'].includes(crewKind(k));
export const currentLook=(o:Outfit):Outfit=>({...o,kind:crewKind(o.kind)});
export const names: Outfit = {
  kind: '캐릭터',
  hair: '헤어',
  hairColor: '머리색',
  skin: '피부·털',
  iris: '눈동자',
  face: '표정',
  top: '상의',
  color: '상의 색',
  pants: '하의',
  shoes: '신발',
  hat: '모자',
  neck: '목도리',
  bag: '가방',
  eyes: '안경',
  audio: '헤드셋',
  pin: '배지',
  study: '공부 동작',
};
export const kinds: Outfit = {
  giraffe:'기린', boy:'고글 소년', girl:'고글 소녀', sheep:'양',
};
const paletteByKind:Record<string,string[]>={
  giraffe:['344e88','ed9027','ffe4bf'],boy:['3155ab','b55727','ffe4bf'],
  girl:['3155ab','b55727','29498e'],sheep:['225847','fff0d7','573b2d'],
};
export function selectPart(o: Outfit, k: string, v: string) {
  o[k] = v;
  if (k === 'kind') {
    const [color,pants,shoes]=paletteByKind[v];
    Object.assign(o,{color,pants,shoes,skin:'auto',hair:v==='girl'?'bob':'crop',
      iris:'49291c',hairColor:'854326',face:'normal',top:'basic',pin:'none',
      hat:'none',audio:'none',eyes:'none',neck:'none',bag:'none'});
  }
  if (k === 'hat' && v !== 'none') o.audio = 'none';
  if (k === 'audio' && v !== 'none') o.hat = 'none';
}
export function dresser(root: T.Object3D) {
  const parts = new Map<string, T.Object3D>(),
    mats=new Map<string,T.MeshStandardMaterial>();
  root.traverse(n=>{
    if(n.userData.part)parts.set(n.userData.part,n);
    if(!(n instanceof T.Mesh))return;
    const old=n.material as T.MeshStandardMaterial;
    const key=old.name.replace(/^(Atlas|Crew)/,'').replace(/_\d+$/,'');
    if(!mats.has(key)){
      const m=old.clone();
      m.vertexColors=key==='Detail';
      m.roughness=key==='Lens' ? .19 : key==='Top' ? .63 : .49;
      mats.set(key,m);
    }
    n.material=mats.get(key)!;
  });
  let smiling=false,face='human';
  return {
    apply(o:Outfit){
      const kind=crewKind(o.kind),beast=animal(kind),girl=kind==='girl';
      const [color,pants,shoes]=paletteByKind[kind]??paletteByKind.boy;
      face=beast?(kind==='sheep'?'wool':'giraffe'):'human';
      const skin=o.skin&&o.skin!=='auto'?o.skin:face==='wool'?'c68f67':beast?'ffb536':'ffcc9e';
      const dyes:Outfit={Skin:skin,Hair:o.hairColor||'854326',Iris:o.iris||'49291c',
        Top:o.top==='star'?'523b91':o.color||color,Pants:o.pants||pants,Shoes:o.shoes||shoes};
      for(const [key,m] of mats)if(dyes[key])m.color.set('#'+dyes[key]);
      const active=new Set(['base',face,beast?'hooves':'hands',beast?'field':'sport',
        o.top==='star'?'coat':o.top,...['hat','bag','neck','audio','eyes','pin'].map(k=>o[k])]);
      if(!beast){
        active.add(girl?'freckles':'patch');
        if(o.hair==='braid')active.add('braid');
        else {active.add('fringe');active.add((o.hair||(girl?'bob':'crop'))==='bob'?'bob':'short');}
        if((!o.hat||o.hat==='none')&&o.audio!=='headset')active.add('goggles');
      }
      for(const [k,n] of parts)n.visible=active.has(k);
      smiling=o.face==='smile';this.blink(false);
    },
    blink(shut:boolean){
      const a=parts.get(face+'Eyes'),b=parts.get(face+'Smile');
      if(a)a.visible=!smiling&&!shut;
      if(b)b.visible=smiling||shut;
    },
    dispose() {
      for (const m of mats.values()) m.dispose();
    },
  };
}
