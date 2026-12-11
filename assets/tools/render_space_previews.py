"""Render editorial thumbnails from the exact packed Blender file in a stage."""
import argparse
import sys
from pathlib import Path
import bpy

parser=argparse.ArgumentParser()
parser.add_argument('--stage',type=Path,required=True)
parser.add_argument('--samples',type=int,default=12)
parser.add_argument('names',nargs='+')
a=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
for name in a.names:
    root=a.stage.resolve()
    bpy.ops.wm.open_mainfile(filepath=str(root/'blender'/(name+'.blend')))
    s=bpy.context.scene
    s.camera=bpy.data.objects['Editorial_camera']
    s.render.engine='CYCLES'
    s.cycles.samples=a.samples
    s.render.resolution_x=880;s.render.resolution_y=550;s.render.resolution_percentage=100
    s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=90
    dest=root/'models'/(name+'.jpg')
    tmp=dest.with_name(name+'.rendering.jpg')
    s.render.filepath=str(tmp)
    bpy.ops.render.render(write_still=True)
    tmp.replace(dest)
    print('V51_FINAL_THUMBNAIL',name,flush=True)
