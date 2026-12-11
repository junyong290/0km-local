"""Blender 5.2. Pass a backed-up 7.5 blend/json directory and staging directory."""
import bpy,bmesh,sys,json,hashlib
from pathlib import Path
from mathutils import Vector
from math import exp
sys.path.insert(0,str(Path(__file__).resolve().parent))
import author_scenes as studio
src,out=map(lambda v:Path(v).resolve(),sys.argv[sys.argv.index('--')+1:])
name='aircraft-cabin-studio'
doc=json.loads((src/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.5.0' and len(doc['seats'])==72 and src!=out
studio.BLEND=studio.GLB=out
out.mkdir(parents=True,exist_ok=True)
source=src/(name+'.blend')
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
def edit(name):
    o=bpy.data.objects[name];bm=bmesh.new();bm.from_mesh(o.data)
    # Keep untouched vertices bit-for-bit, including the far tip of the tail.
    bm.verts.ensure_lookup_table()
    original={v:v.co.copy() for v in bm.verts}
    bm.transform(o.matrix_world)
    originals[name]={v:(p,v.co.copy()) for v,p in original.items()}
    return o,bm
originals={}
def save(o,bm):
    inv=o.matrix_world.inverted()
    for v in bm.verts:
        old=originals[o.name].get(v)
        v.co=old[0] if old and v.co==old[1] else inv@v.co
    bm.normal_update();bm.to_mesh(o.data);bm.free();o.data.update()
# The root caps belong to a different object from the wing skin. All four
# terminate inside the pressure vessel and never contribute to the silhouette.
def root(v):
    x,y,z=v.co
    return 1.90<abs(x)<2.00 and abs(y)<7.2 and .18<z<1.01
o,bm=edit('Airframe_HullDecals')
caps=[v for v in bm.verts if root(v)]
assert len(caps)==36,len(caps)
bmesh.ops.delete(bm,geom=caps,context='VERTS');save(o,bm)
o,bm=edit('Airframe_WingsEnginesAndTail')
ends=[v for v in bm.verts if root(v)]
assert len(ends)==36,len(ends)
# Trim each longitudinal edge at the same cutting plane, without touching
# the next station, the nacelle, or the flaps. Seat the joint below the glazing.
for v in ends:
    outer=[e.other_vert(v) for e in v.link_edges if abs(e.other_vert(v).co.x)>4]
    assert len(outer)==1,len(outer)
    w=outer[0];t=(2.635-abs(v.co.x))/(abs(w.co.x)-abs(v.co.x))
    v.co=v.co.lerp(w.co,t);v.co.z-=.15
assert max(v.co.z for v in ends)<.87
save(o,bm)
# Roll the foot of the liner into the carpet. A recessed kick strip catches
# contact shade. The upper lip meets the exact existing window profile.
o,bm=edit('Daylight • moulded window liners')
old=[v for v in bm.verts if v.co.z<.65]
assert len(old)==28,len(old)
mat=old[0].link_faces[0].material_index
old.extend({v for p in old for e in p.link_edges for v in e.verts if v.co.z>.65})
assert len(old)==32
bmesh.ops.delete(bm,geom=old,context='VERTS')
pig=bm.verts.layers.color.get('Finish');assert pig is not None
profile=[(2.195,-.009,.18),(2.195,.012,.23),(2.197,.021,.33),(2.203,.029,.4),
 (2.216,.039,.46),(2.224,.05,.49),(2.230,.066,.52),(2.238,.106,.56),
 (2.241,.115,.48),(2.246,.119,.29),(2.247,.122,.24),(2.243,.125,.53),
 (2.242,.129,.71),(2.244,.135,.75),(2.25,.153,.76),(2.276,.23,.83),
 (2.299,.302,.87),(2.317,.372,.9),(2.332,.445,.92),(2.342,.52,.93),
 (2.35,.603,.9),(2.354,.664,.8),(2.355,.674,.64),(2.354,.68,.68)]
stations=sorted(set(round(-s['windowZ']-.020,5) for s in doc['seats']))
assert len(stations)==15
samples=sorted([-9.864,9.864]+[v+d for v in stations for d in [-.44,0,.44]])
for sign in [-1,1]:
    prev=None
    for y in samples:
        row=[]
        for x,h,l in profile:
            v=bm.verts.new((sign*x,y,h))
            light=l*(.95+.08*exp(-(min(abs(y-s) for s in stations)/.32)**2)*min(1,h/.6))
            v[pig]=tuple(min(1,c/255*light**.45) for c in (213,207,197))+(1,)
            row.append(v)
        if prev:
            for i in range(len(row)-1):
                verts=[prev[i],row[i],row[i+1],prev[i+1]]
                face=bm.faces.new(verts if sign<0 else verts[::-1])
                face.smooth=True;face.material_index=mat
        prev=row
save(o,bm)
bpy.context.scene['visualRevision']='7.6.0'
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],blendSha256=hashlib.sha256(source.read_bytes()).hexdigest())
booking=doc['version']
studio.export(name)
dest=out/(name+'.json')
doc.update(json.loads(dest.read_text(encoding='utf8')))
doc.update(version=booking,assetVersion='7.6.0',visualRevision='7.6.0',wingRootMetres=2.635)
dest.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('SEALED',doc['sha256'],doc['triangleCount'])
