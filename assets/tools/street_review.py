"""Render turnarounds and save editable libraries separately from local reference boards.
Run from the project with Blender -b -t 2 -P assets/tools/figure_review.py -- hamster ...
"""
import bpy, json, sys, math, os
from mathutils import Vector
from pathlib import Path

root=Path(__file__).resolve().parents[2]
work=root/'work/street'
library=work/'library'
dest=root/'assets/blender/street'
images=work/('proof' if 'proof' in sys.argv else 'blender')
for path in (library,dest,images):path.mkdir(parents=True,exist_ok=True)
rows=json.loads(Path(__file__).with_name('figure-sheet.json').read_text())['rows']
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'

def point(obj,xyz):
    obj.location=xyz
    obj.rotation_euler=(Vector((0,0,.89))-obj.location).to_track_quat('-Z','Y').to_euler()

def review(id):
    bpy.ops.wm.open_mainfile(filepath=str(work/'build'/(id+'.blend')))
    scene=bpy.context.scene
    group=bpy.data.collections['Silhouette '+id]
    # Allow-list only rig, meshes, pigment materials and action data. Neither
    # images nor the workstation scene travel with the asset library.
    assert all(ob.type in {'ARMATURE','MESH'} or (ob.type=='EMPTY' and ob.data is None) for ob in group.objects)
    for mat in bpy.data.materials:
        if mat.node_tree:
            for node in mat.node_tree.nodes:
                if node.type=='TEX_IMAGE':assert node.image.packed_file and not node.image.filepath
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.data.libraries.write(str(library/(id+'.blend')),{group,*bpy.data.actions},fake_user=True,compress=False)
    sheet=rows[id]

    scene.camera=None
    scene.render.engine='CYCLES'
    scene.cycles.device='CPU'
    scene.cycles.samples=2 if 'proof' in sys.argv else 4
    scene.cycles.max_bounces=2
    scene.cycles.use_denoising=True
    scene.render.film_transparent=True
    scene.render.resolution_x=scene.render.resolution_y=448 if 'proof' in sys.argv else 768
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGBA'
    scene.view_settings.view_transform='Standard'
    scene.view_settings.look='None'
    scene.view_settings.exposure=0
    scene.world=bpy.data.worlds.new('Softbox')
    scene.world.color=(.51,.48,.469)
    scene.world.use_nodes=True
    for node in scene.world.node_tree.nodes:
        if node.type=='BACKGROUND':
            node.inputs[0].default_value=(.86,.81,.79,1)
            node.inputs[1].default_value=.67
    for name,xyz,power,size in [('Daylight',(2.7,4.3,5.1),421,3.4),('Rim',(-3,-3,3.8),368,3)]:
        data=bpy.data.lights.new(name,'AREA')
        data.energy=power;data.shape='DISK';data.size=size
        ob=bpy.data.objects.new(name,data);scene.collection.objects.link(ob);point(ob,xyz)
    cams=[]
    side=-5 if id in ('girl','boy') else 5
    scene.frame_set(22)
    for i,(name,xyz) in enumerate([('front',(0,5,.89)),('side',(side,0,.89)),('back',(0,-5,.89))]):
        cam=bpy.data.cameras.new(name);cam.type='ORTHO';cam.ortho_scale=2.14
        ob=bpy.data.objects.new(name,cam);scene.collection.objects.link(ob);point(ob,xyz);cams.append(ob)
        scene.camera=ob
        image=bpy.data.images.load(str(work/'refs'/(id+'-'+name+'.png')))
        image.pack()
        if image:
            panel=bpy.data.objects.new('Sheet '+name,None);scene.collection.objects.link(panel)
            panel.empty_display_type='IMAGE';panel.data=image
            panel.empty_display_size=887*sheet[0]/(sheet[2]-sheet[1])
            panel.empty_image_offset=(-((sheet[21+i]-([0,497,1258] if id=='croc' else [0,592,1208])[i])/image.size[0]),-(887-sheet[2])/887)
            panel.empty_image_depth='BACK';panel.color[3]=.44
            panel.use_empty_image_alpha=True
            panel.rotation_euler=ob.rotation_euler
            panel.location=(-xyz[0]*.16,-xyz[1]*.16,0)
            panel.show_empty_image_perspective=False;panel.hide_render=True;panel.hide_set(True)
        scene.render.filepath=str(images/(id+'-'+name+'.png'))
        bpy.ops.render.render(write_still=True)
    scene.camera=cams[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(dest/(id+'.blend')),compress=True)
for id in ['croc','leopard']:
    if id in sys.argv:review(id)
