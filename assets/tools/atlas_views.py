"""Blender -b -t 2 -P assets/tools/atlas_views.py -- [slug ...].
Preserve the canonical layout and packed art. Export a UV shell + frame
separately so asset-bound reservations, chair anchors and hashes stay valid.
"""
from pathlib import Path
from math import pi, sin, cos, tanh
import sys, os, json
import bpy
import bmesh

root=Path(__file__).resolve().parents[2]
out=root/'work/service/blender'
out.mkdir(exist_ok=True,parents=True)
public=root/'client/public/art/atlas'
public.mkdir(exist_ok=True,parents=True)
views={'gwangalli-ocean':2.85,'eiffel-atelier':0,'hangang-sunset':4.65,'louvre-secret-study':None}

def landscape(shift):
    obj=bpy.data.objects['Interior_and_landscape']
    i=next(i for i,m in enumerate(obj.data.materials) if m and m.name.startswith('Commissioned landscape'))
    art=obj.data.materials[i]
    bm=bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index==i],context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    # The original front projection covers 170 x 51.4 m. Preserve its
    # central angular size. Roll off at the shoulders of the view. The
    # concealed rear arc only samples peripheral water/sky, never a second
    # bridge or tower in the glazing. Cap above the roof and below the floor.
    points=[];uv=[];faces=[]
    rows=[-210,-110,-62,-40,-28,-21,-18,-15,-10,0,10,15,18,21,28,40,62,110,210]
    n=128
    for j,h in enumerate(rows):
        y=h+1.21
        edge=25.7+(1 if h<0 else -1)*(1.8+shift-1.21)
        reach=edge-13
        v=h if abs(h)<=13 else (1 if h>0 else -1)*(13+reach*tanh((abs(h)-13)/reach))
        for k in range(n+1):
            a=2*pi*(k/n-.5)
            w=abs(a)
            u=(w*41+20*(w/1.52)**3) if w<=1.52 else (82.32-17*(w-1.52))
            points.append((49*sin(a),49*cos(a)-1.5,y*49/41))
            uv.append((.5+(u if a>=0 else -u)/170,(1.21+v+23.9-shift)/51.4))
            if j and k:
                p=j*(n+1)+k
                faces.append((p-n-2,p-n-1,p,p-1))
    me=bpy.data.meshes.new('Surround UV')
    me.from_pydata(points,[],faces)
    me.update()
    layer=me.uv_layers.new()
    for loop in me.loops:layer.data[loop.index].uv=uv[loop.vertex_index]
    shell=bpy.data.objects.new('AtlasSurround',me)
    bpy.context.collection.objects.link(shell)
    # One shared web mesh. WebGL reuses the original embedded image.
    def strip(name,loc,size,tint,metal):
        bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
        o=bpy.context.object;o.name=name;o.dimensions=size
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
        bevel=o.modifiers.new('Rolled edge','BEVEL')
        bevel.width=.011;bevel.segments=3
        mat=bpy.data.materials.new(name);mat.use_nodes=True
        bs=mat.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=(*tint,1)
        bs.inputs['Metallic'].default_value=metal
        bs.inputs['Roughness'].default_value=.38
        o.data.materials.append(mat)
        return o
    casing=strip('Sill return',(0,7.52,.387),(22.84,.17,.08),(.17,.105,.057),.38)
    bead=strip('Champagne reveal',(0,7.462,.429),(22.84,.042,.019),(.56,.345,.157),.59)
    drip=strip('Outer coping',(0,8.72,.187),(26,.32,.102),(.25,.235,.20),.21)
    glass=strip('Low iron glazing',(0,7.585,2.1),(22.84,.016,3.34),(.60,.77,.84),.12)
    mat=glass.data.materials[0]
    mat.node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value=.035
    if shift==2.85:
        bpy.ops.object.select_all(action='DESELECT')
        for part in (shell,casing,bead,drip,glass):part.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(public/'surround.glb'),use_selection=True,
            export_format='GLB',export_apply=True,export_animations=False,export_cameras=False)
    shell.data.materials.append(art)

for slug in sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv and sys.argv[-1]!='--' else views:
    bpy.ops.wm.open_mainfile(filepath=str(root/'assets/blender'/(slug+'.blend')))
    scene=bpy.context.scene
    scene.camera=bpy.data.objects['Editorial_camera']
    if views[slug]!=None:landscape(views[slug])
    # Soft bounce for warm edges, preserving the original lighting direction.
    bpy.ops.object.light_add(type='AREA',location=(2,4.5 if views[slug]!=None else 1,3.7))
    fill=bpy.context.object
    fill.name='Atrium bounce'
    fill.data.energy=145 if views[slug]!=None else 210
    fill.data.shape='RECTANGLE';fill.data.size=7;fill.data.size_y=2
    fill.data.color=(1,.87,.70)
    scene.render.engine='CYCLES'
    scene.cycles.samples=6
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=4
    scene.cycles.transparent_max_bounces=5
    scene.render.resolution_x=2240;scene.render.resolution_y=1260
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='WEBP'
    scene.render.image_settings.quality=94
    scene.render.filepath=str(public/(slug+'.webp'))
    bpy.ops.wm.save_as_mainfile(filepath=str(out/(slug+'.blend')),compress=True)
    from mathutils import Vector
    mat=scene.camera.matrix_world
    def web(p):return [round(p.x,5),round(p.z,5),round(-p.y,5)]
    (out/(slug+'.json')).write_text(json.dumps(dict(eye=web(mat.translation),look=web(mat@Vector((0,0,-1))),fov=scene.camera.data.angle)))
    if os.getenv('ATLAS_OFFLINE_RENDER')=='1':
        scene.cycles.use_auto_tile=True
        scene.cycles.tile_size=512
        bpy.ops.render.render(write_still=True)
    print('PREPARED',slug,flush=True)
