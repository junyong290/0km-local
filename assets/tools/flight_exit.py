"""Run in Blender with -- <staging directory>. Seat coordinates are in web metres."""
import bpy, math, json, sys
from pathlib import Path
from mathutils import Vector
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
root=here.parents[1]
stage=Path(sys.argv[sys.argv.index('--')+1]).resolve()
studio.BLEND=stage/'blender'
studio.GLB=stage/'models'
for d in (studio.BLEND,studio.GLB):d.mkdir(parents=True,exist_ok=True)
def prefs():
    bpy.context.preferences.filepaths.save_version=0
    bpy.context.preferences.filepaths.file_preview_type='NONE'
def mat(name,rgb,metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs
    bs['Base Color'].default_value=(*rgb,1)
    bs['Metallic'].default_value=metal
    bs['Roughness'].default_value=.43
    return m
def group(name):
    o=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(o)
    return o
def box(name,x,y,z,w,d,h,m,r=.01):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    o=bpy.context.object;o.name=name;o.dimensions=(w,d,h)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.data.materials.append(m)
    mod=o.modifiers.new('Rounded trim','BEVEL');mod.width=r;mod.segments=5
    o.modifiers.new('Finish','WEIGHTED_NORMAL')
    o.parent=parent
    return o
def cord(name,a,b,r,m):
    a,b=Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=10,radius=r,depth=(b-a).length,location=(a+b)/2)
    o=bpy.context.object;o.name=name;o.parent=parent
    o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler();o.data.materials.append(m)
def save(name,extra):
    studio.export(name)
    f=studio.GLB/(name+'.json')
    fresh=json.loads(f.read_text())
    extra.update({k:fresh[k] for k in fresh if k in ['sha256','bytes','requiredNodes','exportedAt','textureBytes','triangleCount','materials','animations']})
    f.write_text(json.dumps(dict(fresh,**extra),ensure_ascii=False,indent=2)+'\n',encoding='utf8')
name='aircraft-cabin-studio'
bpy.ops.wm.open_mainfile(filepath=str(root/'assets/blender'/(name+'.blend')))
prefs()
doc=json.loads((root/'client/public/models'/(name+'.json')).read_text(encoding='utf8'))
assert len(doc['seats'])==72
if 'AtlasExit' in bpy.data.objects:
    for o in list(bpy.data.objects['AtlasExit'].children_recursive)+[bpy.data.objects['AtlasExit']]:
        bpy.data.objects.remove(o,do_unlink=True)
parent=group('AtlasExit')
parent.location.y=9.60
ivory=mat('Porcelain',(.77,.72,.62));dark=mat('Gasket',(.034,.049,.048))
steel=mat('Brushed aluminium',(.41,.39,.36),.65)
red=mat('Exit enamel',(.66,.045,.017));glass=mat('Sky glass',(.18,.39,.55),.25)
box('Surround',0,.03,1.06,1.13,.13,2.12,ivory,.064)
box('Seal',0,-.044,1,.985,.046,1.99,dark,.022)
box('Closed leaf',0,-.071,1,.956,.04,1.96,ivory,.019)
box('Sill',0,-.09,.046,.95,.028,.06,steel)
for n,y,r,m in [('Rim',-.095,.152,steel),('Rubber',-.108,.133,dark),('Porthole',-.116,.115,glass)]:
    cord(n,(0,y,1.47),(0,y-.012,1.47),r,m)
box('Latch recess',.19,-.096,1.01,.36,.022,.125,dark)
box('Latch',.29,-.126,1.01,.082,.076,.102,steel)
box('Grip',.18,-.157,1.01,.27,.052,.046,steel,.02)
box('Tip',.065,-.158,1.01,.044,.055,.048,red)
box('Illuminated sign',0,-.105,1.845,.50,.032,.17,red)
bpy.ops.object.text_add(location=(0,-.123,1.84),rotation=(math.pi/2,0,0))
o=bpy.context.object;o.parent=parent;o.name='Exit lettering'
o.data.body='E X I T';o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.size=.119;o.data.extrude=.001
o.data.materials.append(ivory);bpy.ops.object.convert(target='MESH')
for n,y,z in [('ExitCamera',8.18,1.47),('ExitInteraction',8.18,0)]:
    o=group(n);o.parent=parent;o.location=(0,y-parent.location.y,z)
doc['exit']={'anchor':'ExitInteraction','camera':'ExitCamera','reach':1.58}
if 'AtlasExit' not in doc['cinematic']['seatedOnlyNodes']:doc['cinematic']['seatedOnlyNodes'].append('AtlasExit')
save(name,doc)
bpy.ops.wm.read_factory_settings(use_empty=True)
prefs()
sc=bpy.context.scene;sc.render.fps=30;sc.frame_end=156
rig=group('Descent')
parent=group('Silk');parent.parent=rig;parent.location.z=3.34
colors=[mat('Apricot silk',(.96,.23,.054)),mat('Pearl silk',(.99,.84,.58)),mat('Lagoon silk',(.024,.24,.22))]
line=mat('Braided cord',(.095,.068,.046));belt=mat('Webbing',(.051,.070,.062))
brass=mat('Champagne clasp',(.80,.43,.11),.62)
N=16
def pt(i,t,u):
    a=math.tau*(i+u)/N
    r=2.55*math.sin(t*1.43)
    z=1.43*math.cos(t*1.43)+.115*math.sin(math.pi*u)*t
    return (r*math.cos(a),r*.74*math.sin(a),z)
for i in range(N):
    verts=[pt(i,max(.028,j/16),k/6) for j in range(17) for k in range(7)]
    faces=[(a,a+7,a+8,a+1) for j in range(16) for k in range(6) for a in [j*7+k]]
    mesh=bpy.data.meshes.new('Gore');mesh.from_pydata(verts,[],faces)
    for poly in mesh.polygons:poly.use_smooth=True
    o=bpy.data.objects.new('Silk panel',mesh);sc.collection.objects.link(o);o.parent=parent
    mesh.materials.append(colors[[0,1,0,2][i%4]])
    o.modifiers.new('Hem','SOLIDIFY').thickness=.007
    tip=Vector(pt(i,1,0));side=1 if tip.x>=0 else -1
    cord('Suspension',(side*.54,0,1.22-3.34),tip,.008,line)
parent=group('Harness');parent.parent=rig
for sign in [-1,1]:
    cord('Riser',(sign*.16,.19,.91),(sign*.54,0,1.22),.026,belt)
    cord('Strap',(sign*.16,.19,.91),(sign*.10,.211,.68),.027,belt)
    box('Buckle',sign*.141,.224,.838,.059,.018,.049,brass)
    cord('Leg loop',(sign*.15,.136,.57),(sign*.10,.211,.68),.022,belt)
box('Waist',0,.19,.68,.42,.056,.052,belt)
box('Clasp',0,.227,.68,.082,.026,.067,brass)
for frame,angle in [(0,-.025),(47,.035),(108,-.022),(156,.012)]:
    rig.rotation_euler.y=angle;rig.keyframe_insert(data_path='rotation_euler',frame=frame)
rig.animation_data.action.name='Drift'
sc.frame_set(0)
save('descent',{})
