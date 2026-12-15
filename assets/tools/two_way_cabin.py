"""Open the local 7.6 cabin and export a staged two-way cabin with Blender 5.2.
blender -b -t 2 -P assets/tools/two_way_cabin.py -- work/two-way
"""
import bpy, sys, json, math, hashlib
from pathlib import Path
from mathutils import Vector
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
stage=Path(sys.argv[sys.argv.index('--')+1]).resolve()
src=here.parents[1]
name='aircraft-cabin-studio'
original=src/'assets/blender'/(name+'.blend')
models=src/'client/public/models'
studio.BLEND,studio.GLB=stage/'blender',stage/'models'
for d in [studio.BLEND,studio.GLB]:
    assert d not in (models,original.parent)
    d.mkdir(exist_ok=True,parents=True)
doc=json.loads((models/(name+'.json')).read_text(encoding='utf8'))
assert len(doc['seats'])==72 and doc['aisle']['halfWidth']==.075
bpy.ops.wm.open_mainfile(filepath=str(original))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
objects=bpy.context.scene.objects
spread=.55
aisle=doc['aisle']
aisle.update(halfWidth=.51,cameraHalfWidth=.805,bankShift=spread)
# Translate intact seat assemblies, bookable IDs, eye paths and row markers.
moved=set()
for s in doc['seats']:
    dx=math.copysign(spread,s['camera'][0])
    for pt in [s['camera'],s['look'],*s['cameraApproach']]:
        pt[0]=round(pt[0]+dx,6)
    for k in [s['seatNode'],s['cameraNode'],s['cameraApproachNode'],'Board_'+s['seatId'],'SeatedContact_'+s['seatId']]:
        o=objects[k]
        assert o.parent is None
        o.location.x+=dx
        moved.add(o)
        moved.update(o.children_recursive)
objects['WalkerBounds'].scale.x=aisle['halfWidth']
objects['FollowCameraBounds'].scale.x=aisle['cameraHalfWidth']
exit=objects['AtlasExit']
moved.update(exit.children_recursive)
# Extend centre floor, ceiling and hull continuously while preserving each
# window reveal, galley edge and sidewall cross section. Fade extensions
# at the nose/tail and wingtips. The centre exit and its anchor stay fixed.
def ramp(t):
    t=max(0,min(1,t))
    return t*t*(3-2*t)
for obj in objects:
    if obj in moved or obj.type!='MESH': continue
    if obj.data.users>1: obj.data=obj.data.copy()
    local=obj.matrix_world.inverted().to_3x3()@Vector((1,0,0))
    for v in obj.data.vertices:
        x,y,z=obj.matrix_world@v.co
        gain=ramp((19-abs(y))/7)*ramp((12-abs(x))/8)
        v.co+=local*(max(-1,min(1,x/.33))*spread*gain)
    obj.data.update()
doc['cabinDesign']['glazingX']+=spread
doc['wingRootMetres']+=spread
doc['movementVersion']='2.0'
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],blendSha256=hashlib.sha256(original.read_bytes()).hexdigest())
doc['assetVersion']=doc['visualRevision']=bpy.context.scene['visualRevision']='7.7.0'
studio.export(name)
manifest=studio.GLB/(name+'.json')
fresh=json.loads(manifest.read_text(encoding='utf8'))
assert set(doc['requiredNodes'])<=set(fresh['requiredNodes'])
assert doc['triangleCount']==fresh['triangleCount']
for key in ['sha256','bytes','textureBytes','materials','requiredNodes','exportedAt','bounds']:
    doc[key]=fresh[key]
manifest.write_text(json.dumps(doc,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
# The distant window index file is keyed to the full model hash. Its topology
# is unchanged, and verified against the actual web buffers before promotion.
data=(models/'cabin-distance.bin').read_bytes()
assert data[:32].hex()==doc['parentAsset']['sha256']
(studio.GLB/'cabin-distance.bin').write_bytes(bytes.fromhex(doc['sha256'])+data[32:])
print('TWO_WAY_OK',doc['sha256'])
