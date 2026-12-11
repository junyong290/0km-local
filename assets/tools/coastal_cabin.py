"""Blender 5.2, incremental 7.4 -> 7.5. Arguments after -- are source backup and staging directory."""
import bpy, numpy as np, sys, json, hashlib
from pathlib import Path
from math import sin,cos,pi,tau,copysign
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio,seat_occlusion
from cabin_joinery import Assembly,mats
src,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
name='aircraft-cabin-studio'
source=src/(name+'.blend')
doc=json.loads((src/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.4.0' and len(doc['seats'])==72 and src!=out
studio.BLEND=out/'blender'
studio.GLB=out/'models'
for d in [studio.BLEND,studio.GLB,out/'media']:d.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
import bmesh
from collections import defaultdict
scene=bpy.context.scene
obj=bpy.data.objects['Daylight • wing inspection panels']
mesh=obj.data
print('WING', [m.name for m in mesh.materials])
# Separate the original thin tubes by connectivity. The leading-edge overlay
# intersects the curved skin, so keep the structural skin and its own finish.
bm=bmesh.new();bm.from_mesh(mesh)
seen=set();runs=defaultdict(list);remove=[]
for face in bm.faces:
    if face in seen or 'Flush wing' not in mesh.materials[face.material_index].name:continue
    stack=[face];faces=set()
    while stack:
        f=stack.pop()
        if f in faces:continue
        faces.add(f);stack.extend(n for v in f.verts for n in v.link_faces if n not in faces)
    seen.update(faces)
    v={p for f in faces for p in f.verts}
    x=[p.co.x for p in v]
    if max(x)-min(x)<1:remove.extend(v);continue
    # In Blender the aircraft's aft direction is -Y. The penultimate
    # longitudinal tube follows the original .74 flap/aileron hinge.
    runs[round(sum(x)/len(x))].append((sum(p.co.y for p in v)/len(v),v))
print('HINGES',[(x,len(v)) for x,v in runs.items()])
assert len(runs)==8 and all(len(v)==5 for v in runs.values())
for rows in runs.values():
    for i,(_,verts) in enumerate(sorted(rows)):
        if i!=1:remove.extend(verts)
for face in bm.faces:
    if 'Brushed leading' in mesh.materials[face.material_index].name:remove.extend(face.verts)
bmesh.ops.delete(bm,geom=list(set(remove)),context='VERTS')
bm.to_mesh(mesh);bm.free();mesh.update()
obj['finish']='Continuous structural leading edge and original trailing control hinges'
for mat in bpy.data.materials:
    n=mat.name.lower()
    if not mat.node_tree:continue
    shader=next((x for x in mat.node_tree.nodes if x.type=='BSDF_PRINCIPLED'),None)
    if not shader:continue
    rough=next((v for k,v in [('pearl',.31),('brushed leading',.37),('leather',.46),('weave',.79),('walnut',.39),('flush wing',.52)] if k in n),None)
    if rough is not None and not shader.inputs['Roughness'].is_linked:
        shader.inputs['Roughness'].default_value=rough
    if 'flush wing' in n:shader.inputs['Base Color'].default_value=(.29,.30,.32,1)
    if 'pearl' in n:
        shader.inputs['Coat Weight'].default_value=.13
        shader.inputs['Coat Roughness'].default_value=.29
# Retain the warm horizon for reflections. Blend the sea only into downward
# camera rays in the editable World, without adding geometry to the cutaway.
tree=scene.world.node_tree
bg=next(x for x in tree.nodes if x.type=='BACKGROUND')
old=bg.inputs[0].links[0].from_socket
def node(kind,x,y):
    n=tree.nodes.new(kind);n.location=(x,y);return n
coord=node('ShaderNodeTexCoord',-1350,390)
sep=node('ShaderNodeSeparateXYZ',-1150,180)
ramp=node('ShaderNodeMapRange',-940,160)
ramp.inputs[1].default_value=.10;ramp.inputs[2].default_value=.48
uv=node('ShaderNodeMapping',-1120,520)
uv.inputs[1].default_value=(.5,.5,0);uv.inputs[3].default_value=(.55,.55,1)
sea=node('ShaderNodeTexImage',-810,530);sea.extension='MIRROR'
sea.image=bpy.data.images.load(str(here.parents[1]/'client/public/media/archipelago-75.webp'));sea.image.pack()
mix=node('ShaderNodeMixRGB',-290,270)
for a,b in [(coord.outputs['Generated'],sep.inputs[0]),(sep.outputs['Z'],ramp.inputs[0]),(coord.outputs['Generated'],uv.inputs[0]),(uv.outputs[0],sea.inputs[0]),(ramp.outputs[0],mix.inputs[0]),(old,mix.inputs[1]),(sea.outputs[0],mix.inputs[2]),(mix.outputs[0],bg.inputs[0])]:tree.links.new(a,b)
for lamp in bpy.data.lights:
    if lamp.name.startswith('Warm window key'):lamp.angle=.14;lamp.color=(1,.80,.63)
doc['wingFinish']='Retained leading edges and eight control hinge runs. Removed inspection lattice.'
revision='7.5.0';scene['visualRevision']=revision
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],blendSha256=hashlib.sha256(source.read_bytes()).hexdigest())
booking=doc['version']
studio.export(name)
dest=studio.GLB/(name+'.json')
doc.update(json.loads(dest.read_text(encoding='utf8')))
doc.update(version=booking,assetVersion=revision,visualRevision=revision)
dest.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('HORIZON',doc['sha256'],doc['triangleCount'])
