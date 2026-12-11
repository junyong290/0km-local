"""Decode actual exported loop frames for endpoint inspection."""
from pathlib import Path
import bpy,json
ROOT=Path(__file__).resolve().parents[2]
MEDIA=ROOT/'client/public/media'
OUT=ROOT/'tests/evidence/blender/media'
s=bpy.context.scene
strip=s.sequence_editor_create().strips.new_movie('Fixed side view',str(MEDIA/'cruise-fixed.mp4'),channel=1,frame_start=1)
width=strip.elements[0].orig_width
height=strip.elements[0].orig_height
n=strip.frame_duration
s.render.fps=30
s.render.resolution_x=width;s.render.resolution_y=height;s.render.resolution_percentage=55
s.render.image_settings.file_format='JPEG'
s.view_settings.view_transform='Standard'
for frame,filename in [(1,'loop-first'),(2,'loop-next'),(n//2,'loop-middle'),(n-1,'loop-prev'),(n,'loop-last')]:
    s.frame_set(frame);s.render.filepath=str(OUT/(filename+'.jpg'));bpy.ops.render.render(write_still=True)
(OUT/'loop-metadata.json').write_text(json.dumps(dict(width=width,height=height,frames=n,fps=strip.fps,durationMs=round(n/strip.fps*1000)),indent=2))
