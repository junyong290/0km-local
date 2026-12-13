"""Render turnarounds and save editable libraries separately from local reference boards.
Run from the project with Blender -b -t 2 -P assets/tools/figure_review.py -- hamster ...
"""
import bpy, json, sys, math, os
from mathutils import Vector
from pathlib import Path

root=Path(__file__).resolve().parents[2]
work=root/'work/figure22'
library=work/'library'
dest=root/'assets/blender/figures-22'
images=work/'blender'
for path in (library,dest,images):path.mkdir(parents=True,exist_ok=True)
rows=json.loads(Path(__file__).with_name('figure-sheet.json').read_text())['rows']
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'

def point(obj,xyz):
    obj.location=xyz
    obj.rotation_euler=(Vector((0,0,1.05))-obj.location).to_track_quat('-Z','Y').to_euler()

def review(id):
    bpy.ops.wm.open_mainfile(filepath=str(work/'build'/(id+'.blend')))
    scene=bpy.context.scene
    group=bpy.data.collections['Silhouette '+id]
    # Allow-list only rig, meshes, pigment materials and action data. Neither
    # images nor the workstation scene travel with the asset library.
    assert all(ob.type in {'ARMATURE','MESH'} or (ob.type=='EMPTY' and ob.data is None) for ob in group.objects)
    assert not any(node.type=='TEX_IMAGE' for mat in bpy.data.materials if mat.node_tree for node in mat.node_tree.nodes)
    bpy.data.libraries.write(str(library/(id+'.blend')),{group,*bpy.data.actions},fake_user=True,compress=False)
    sheet=rows[id]
    ref=work/'refs'/(id+'.png')
    image=bpy.data.images.load(str(ref)) if ref.exists() else None
    if image:image.pack()
    scene.camera=None
    scene.render.engine='CYCLES'
    scene.cycles.device='CPU'
    scene.cycles.samples=3
    scene.cycles.max_bounces=2
    scene.cycles.use_denoising=True
    scene.render.film_transparent=True
    scene.render.resolution_x=scene.render.resolution_y=512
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
    # Workbench reads the original mesh corner data. Bake each role's
    # current display colour for the diagnostic render only. Keep the PBR
    # shader and the editable colour layers untouched in the saved scene.
    preview=[]
    if 'CYCLES_ONLY' not in os.environ:
        scene.render.engine='BLENDER_WORKBENCH'
        shade=scene.display.shading
        shade.light='STUDIO';shade.color_type='VERTEX';shade.show_specular_highlight=True
        shade.show_cavity=True;shade.cavity_type='WORLD'
        shade.curvature_ridge_factor=.32;shade.curvature_valley_factor=.57
        scene.display.render_aa='8'
        for obj in group.objects:
            if obj.type!='MESH' or obj.hide_render:continue
            me=obj.data
            swatches=[tuple(m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value) if m.name!='FitDetail' else None for m in me.materials]
            out=me.color_attributes.new(name='Look',type='BYTE_COLOR',domain='POINT')
            rgb=me.color_attributes['Pigment']
            for idx,value in enumerate(rgb.data):out.data[idx].color=value.color
            for poly in me.polygons:
                c=swatches[poly.material_index]
                if c:
                    for i in poly.vertices:out.data[i].color=c
            me.color_attributes.active_color=out
            preview.append(me)
    cams=[]
    side=-5 if id in ('girl','boy') else 5
    scene.frame_set(22)
    for i,(name,xyz) in enumerate([('front',(0,5,1.05)),('side',(side,0,1.05)),('back',(0,-5,1.05))]):
        cam=bpy.data.cameras.new(name);cam.type='ORTHO';cam.ortho_scale=2.24
        ob=bpy.data.objects.new(name,cam);scene.collection.objects.link(ob);point(ob,xyz);cams.append(ob)
        scene.camera=ob
        if image:
            panel=bpy.data.objects.new('Sheet '+name,None);scene.collection.objects.link(panel)
            panel.empty_display_type='IMAGE';panel.data=image
            panel.empty_display_size=1774*sheet[0]/(sheet[2]-sheet[1])
            panel.empty_image_offset=(-sheet[21+i]/1774,-(887-sheet[2])/887)
            panel.empty_image_depth='BACK';panel.color[3]=.44
            panel.use_empty_image_alpha=True
            panel.rotation_euler=ob.rotation_euler
            panel.location=(-xyz[0]*.16,-xyz[1]*.16,0)
            panel.show_empty_image_perspective=False;panel.hide_render=True;panel.hide_set(True)
        scene.render.filepath=str(images/(id+'-'+name+'.png'))
        bpy.ops.render.render(write_still=True)
    # Capture the actual evaluated quads as a clay study. Duplicate only the
    # visible edge network for a temporary render, never for the game or library.
    scene.render.resolution_x=864;scene.render.resolution_y=574
    scene.cycles.samples=4
    for name,angle,cy,scale in [('quarter',.785398,1.05,3.32),('head',.08,{'hamster':1.18,'giraffe':1.746,'sheep':1.159}.get(id,1.412),1.615),('joint',.48,{'hamster':.69,'sheep':.769}.get(id,.86),1.38)]:
        cam=bpy.data.cameras.new(name);cam.type='ORTHO';cam.ortho_scale=scale
        ob=bpy.data.objects.new(name,cam);scene.collection.objects.link(ob)
        ob.location=(5*math.sin(angle),5*math.cos(angle),cy+.15)
        ob.rotation_euler=(Vector((0,0,cy))-ob.location).to_track_quat('-Z','Y').to_euler()
        scene.camera=ob
        if name=='quarter' or id in ('beagle','snow'):
            scene.render.filepath=str(images/(id+'-'+name+'.png'))
            bpy.ops.render.render(write_still=True)
    clay=bpy.data.materials.new('Toile');clay.use_nodes=True
    clay.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.72,.65,.58,1)
    wire=bpy.data.materials.new('Draft');wire.use_nodes=True
    wire.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.026,.072,.081,1)
    seam=bpy.data.materials.new('Joint');seam.use_nodes=True
    seam.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.96,.165,.018,1)
    # Save the local scene before adding the diagnostic lines.
    scene.camera=cams[0]
    for me in preview:
        me.color_attributes.remove(me.color_attributes['Look'])
        me.color_attributes.active_color=me.color_attributes['Pigment']
    scene.render.engine='CYCLES'
    bpy.ops.wm.save_as_mainfile(filepath=str(dest/(id+'.blend')),compress=True)
    scene.camera=ob
    if preview:
        scene.render.engine='BLENDER_WORKBENCH'
        shade.color_type='MATERIAL'
        clay.diffuse_color=(.72,.65,.58,1);wire.diffuse_color=(.026,.072,.081,1);seam.diffuse_color=(.96,.165,.018,1)
    deps=bpy.context.evaluated_depsgraph_get()
    edges=[[],[]];report={}
    chosen={'shell','sleeve','teeSleeve','contrast','puffSleeve','trimSleeve','woolArm'}
    for obj in list(group.objects):
        if obj.type!='MESH' or obj.hide_render:continue
        if obj['part'] not in chosen:
            obj.hide_render=True
            continue
        orig=obj.evaluated_get(deps)
        geo=orig.data
        counts=[0]*len(geo.edges)
        for loop in geo.loops:counts[loop.edge_index]+=1
        report[obj['part']]={'quads':sum(len(p.vertices)==4 for p in geo.polygons),'boundary':counts.count(1)}
        assert counts.count(1)==64
        for edge,n in zip(geo.edges,counts):
            a,b=[orig.matrix_world@geo.vertices[i].co for i in edge.vertices]
            edges[int(n==1)].append((a,b))
        for slot in obj.material_slots:slot.material=clay
    for join,segments in enumerate(edges):
        trace=bpy.data.curves.new('Outline','CURVE')
        trace.dimensions='3D';trace.bevel_depth=.0029 if join else .001
        trace.bevel_resolution=0;trace.materials.append(seam if join else wire)
        for a,b in segments:
            seg=trace.splines.new('POLY');seg.points.add(1)
            seg.points[0].co=(*a,1);seg.points[1].co=(*b,1)
        drawn=bpy.data.objects.new('Topology',trace);scene.collection.objects.link(drawn)
    (images/(id+'-quads.json')).write_text(json.dumps(report))
    scene.render.filepath=str(images/(id+'-quads.png'))
    bpy.ops.render.render(write_still=True)
    print('Turnaround',id,flush=True)
for id in sys.argv[sys.argv.index('--')+1:]:review(id)
