"""Run after atelier.py in Blender. Final optical fitting and portable wardrobe library.
Both GLB rest positions and source positions use the same correction in metres.
"""
from pathlib import Path
import bpy,json,hashlib,math,struct
from math import sin,cos,pi
root=Path(__file__).resolve().parents[2]
assets=root/'client/public/models/atelier'
source=root/'assets/blender/atelier-20.blend'
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
sc=bpy.context.scene
manifest=json.loads((assets/'sockets.json').read_text())
def ease(v):
    t=min(1,max(0,v));return t*t*(3-2*t)
def fit(kind,name,x,y,z):
    ex,ey,front,r,ear,earY,earZ,crown,cap,cheek=manifest[kind]['face']
    if name in ('glasses','square','reader','shade','visor') and z>front*.75:
        # Lenses keep their optical centre. Curve the distal wire behind the ear.
        end={'hamster':.301,'snow':.351,'gecko':.421,'siam':.331,'beagle':.405,'giraffe':.211,'sheep':.376}.get(kind,.359)
        t=ease((z-front*.75)/(earZ+.073-front*.75))
        x=math.copysign(abs(x)+(end-max(ear,cheek)-.011)*t,x)
        y-=t*max(.012,earY-ey-.088)
    if name=='varsity' and abs(x)<.28:
        # Bring the contrasting rib into view above the knit.
        if y<.761 and y>.688 and abs(x)>.026:
            x*=1.024;z*=1.032
    if name in ('classic','trainer','high','loafer','slides') and kind=='hamster':
        x*=1.028
    if name=='puff':
        x*=1.062;z*=1.063
        y-=.053*ease((.631-y)/.214)
    if kind=='beagle' and name in ('aviator','headset'):
        x*=.946
    if name in ('hood','zip') and z<0:
        z*=1.05
    return x,y,z

def correct(kind):
    f=assets/(kind+'.glb')
    raw=f.read_bytes();length=struct.unpack_from('<I',raw,12)[0]
    d=json.loads(raw[20:20+length]);b=bytearray(raw[28+length:]);used=set()
    for node in d['nodes']:
        name=node.get('extras',{}).get('part')
        if not name or 'mesh' not in node:continue
        if name not in ('glasses','square','reader','shade','visor','varsity','puff','aviator','headset','hood','zip','classic','trainer','high','loafer','slides'):continue
        for primitive in d['meshes'][node['mesh']]['primitives']:
            idx=primitive['attributes']['POSITION']
            if idx in used:continue
            used.add(idx)
            acc=d['accessors'][idx];view=d['bufferViews'][acc['bufferView']]
            assert acc['componentType']==5126 and acc['type']=='VEC3'
            vs=[]
            for i in range(acc['count']):
                p=view.get('byteOffset',0)+acc.get('byteOffset',0)+i*view.get('byteStride',12)
                v=fit(kind,name,*struct.unpack_from('<3f',b,p))
                struct.pack_into('<3f',b,p,*v);vs.append(v)
            acc.update(min=list(map(min,zip(*vs))),max=list(map(max,zip(*vs))))
    j=json.dumps(d,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
    raw=struct.pack('<4sIII4s',b'glTF',2,28+len(j)+len(b),len(j),b'JSON')+j+struct.pack('<I4s',len(b),b'BIN\0')+b
    f.write_bytes(raw)
    manifest[kind].update(version='2.0.1',sha256=hashlib.sha256(raw).hexdigest())
for kind,info in manifest.items():
    if info.get('version')=='2.0.1':continue
    correct(kind)
    for ob in bpy.data.collections['Atelier '+kind].objects:
        if ob.type!='MESH':continue
        for v in ob.data.vertices:
            x,z,y=v.co;x,y,z=fit(kind,ob['part'],x,y,-z);v.co=(x,-z,y)
        ob.data.update()
(assets/'sockets.json').write_text(json.dumps(manifest,indent=2)+'\n')
sc['collectionVersion']='Atelier 2.0.1'
# No links, textures, text blocks, screens or local preferences in the shared library.
for ob in list(sc.objects):
    if ob.type not in {'MESH','ARMATURE','EMPTY'}:bpy.data.objects.remove(ob,do_unlink=True)
sc.frame_set(0)
dest=root/'assets/atelier'
dest.mkdir(exist_ok=True)
# Export only the original articulated works, no loaded workstation session.
group=bpy.data.collections.new('0km Atelier 2.0')
for child in sc.collection.children:
    if child.name.startswith('Atelier '):group.children.link(child)
for ob in sc.objects:
    if ob.type=='ARMATURE' or ob.name.startswith('Wear_'):group.objects.link(ob)
bpy.data.libraries.write(str(dest/'collection.blend'),{group,*bpy.data.actions},path_remap='NONE',fake_user=True,compress=False)
bpy.ops.wm.save_as_mainfile(filepath=str(source),compress=True)
