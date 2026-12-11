"""Blender -b --python-exit-code 1 -P assets/tools/cabin_movement.py -- STAGE.
Edit the two studio originals in memory. Review the staged six files before promotion.
"""
import bpy, sys, math, json, hashlib, struct
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
from cinematic_avatar import make_pose,ease
root=here.parents[1]
stage=Path(sys.argv[sys.argv.index('--')+1]).resolve()
studio.BLEND=stage/'blender'
studio.GLB=stage/'models'
for d in (studio.BLEND,studio.GLB):d.mkdir(parents=True,exist_ok=True)
def load(name):
    bpy.ops.wm.open_mainfile(filepath=str(root/'assets/blender'/(name+'.blend')))
    bpy.context.preferences.filepaths.save_version=0
    bpy.context.preferences.filepaths.file_preview_type='NONE'
    return json.loads((root/'client/public/models'/(name+'.json')).read_text(encoding='utf8'))
def write(name,data):
    (studio.GLB/(name+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def inspect(name):
    raw=(studio.GLB/(name+'.glb')).read_bytes()
    return json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
name='aircraft-cabin-studio'
doc=load(name)
assert doc['assetVersion']=='7.1.1' and len(doc['seats'])==72
group=bpy.data.collections.get('Cabin movement · metres')
if not group:
    group=bpy.data.collections.new('Cabin movement · metres')
    bpy.context.scene.collection.children.link(group)
def marker(key,x,y,z):
    obj=group.objects.get(key)
    if obj is None:
        obj=bpy.data.objects.new(key,None)
        group.objects.link(obj)
    obj.location=(x,-z,y)
    obj.empty_display_type='SPHERE'
    obj.empty_display_size=.035
    return obj
a=doc['aisle']=dict(minZ=-9.14,maxZ=8.57,halfWidth=.075,cameraHalfWidth=.29)
doc['movementVersion']='1.0'
for key,w,h in [('WalkerBounds',a['halfWidth'],1.52),('FollowCameraBounds',a['cameraHalfWidth'],1.95)]:
    o=marker(key,0,h/2,(a['minZ']+a['maxZ'])/2)
    o.empty_display_type='CUBE';o.empty_display_size=1
    o.scale=(w,(a['maxZ']-a['minZ'])/2,h/2)
    o['purpose']='centre limits, already inset for collision clearance'
for seat in doc['seats']:
    key=seat['seatId'];x,y,z=seat['camera']
    station=seat['windowZ']
    crossing=round(station-(.82 if seat['cabinClass']=='First' else .67),5)
    assert a['minZ']<=crossing<=a['maxZ']
    seat['aisleZ']=crossing
    marker('Board_'+key,x,0,crossing)
    marker('SeatedContact_'+key,x,.529,station-.246)
    marker('FollowPivot_'+key,0,1.23,crossing)
    eye=bpy.data.objects[seat['cameraNode']]
    eye['returnFrom']='FollowPivot_'+key
    eye['booking']=key
studio.export(name)
fresh=json.loads((studio.GLB/(name+'.json')).read_text(encoding='utf8'))
assert doc['triangleCount']==fresh['triangleCount']
assert set(doc['requiredNodes'])<=set(fresh['requiredNodes'])
for k in ['sha256','bytes','requiredNodes','exportedAt','textureBytes']:doc[k]=fresh[k]
write(name,doc)
name='atlas-party'
doc=load(name)
sc=bpy.context.scene
rig=bpy.data.objects['Study_rig']
old=rig.animation_data.action
vis={o.name:(o.hide_get(),o.hide_render) for o in sc.objects if o.get('part')}
for n in vis:
    bpy.data.objects[n].hide_set(False)
    bpy.data.objects[n].hide_render=False
for clip,walking,count in [('CabinWalk',True,24),('CabinSitDown',False,26)]:
    action=bpy.data.actions.get(clip) or bpy.data.actions.new(clip)
    action.use_fake_user=True;rig.animation_data.action=action;prev={}
    for i in range(count+1):
        t=i/count
        pose=make_pose(rig,None if walking else 'CHAIR',0 if walking else ease(t),math.tau*t,walking,0,clip)
        for p in rig.pose.bones:
            local=pose[p.parent.name]@p.parent.bone.matrix_local.inverted()@p.bone.matrix_local if p.parent else p.bone.matrix_local
            loc,q,_=(local.inverted()@pose[p.name]).decompose()
            if p.name in prev:q.make_compatible(prev[p.name])
            prev[p.name]=q.copy()
            p.location=loc;p.rotation_mode='QUATERNION';p.rotation_quaternion=q
            for prop in ['location','rotation_quaternion']:p.keyframe_insert(data_path=prop,frame=i,group=p.name)
    if clip not in doc['clips']:doc['clips'].append(clip)
rig.animation_data.action=old
sc.frame_set(0)
file=studio.GLB/(name+'.glb')
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True)
for n,(hidden,render) in vis.items():
    bpy.data.objects[n].hide_set(hidden)
    bpy.data.objects[n].hide_render=render
sc.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=str(studio.BLEND/(name+'.blend')),compress=True)
g=inspect(name)
assert set(doc['clips'])<={a['name'] for a in g['animations']}
assert {'Wear_'+p for p in doc['parts']}<={n.get('name') for n in g['nodes']}
doc.update(cabinStrideMetres=.92,sha256=hashlib.sha256(file.read_bytes()).hexdigest())
write(name,doc)
print('CABIN_MOVEMENT_OK',doc['sha256'])
