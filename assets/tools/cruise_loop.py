"""Inspect the original montage and export one stable camera angle via Blender VSE."""
from pathlib import Path
import sys,bpy
ROOT=Path(__file__).resolve().parents[2]
p=ROOT/'client/public/media'
e=ROOT/'tests/evidence/blender/media'
s=bpy.context.scene
s.render.fps=30
s.render.resolution_x=1280
s.render.resolution_y=720
s.render.resolution_percentage=100
s.view_settings.view_transform='Standard'
seq=s.sequence_editor_create()
original=p/'cruise.mp4'
if not original.is_file():
    original=ROOT/'assets/source-media/cruise-original.mp4'
source=seq.strips.new_movie('Original montage',str(original),channel=1,frame_start=1)
source.transform.scale_x=1/3
source.transform.scale_y=1/3
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
if not args:
    s.render.image_settings.file_format='JPEG'
    s.render.resolution_percentage=32
    for t in range(0,64):
        s.frame_set(1+t*30)
        s.render.filepath=str(e/f'angle-{t:02}.jpg')
        bpy.ops.render.render(write_still=True)
else:
    start,end=map(int,args[:2])
    # First second of the take overlays its final second. Playback begins after the
    # crossfaded head, so the last image precedes the first by exactly one frame.
    n=end-start
    overlap=min(24,n//4)
    copy=seq.strips.new_movie('Tail to head dissolve',str(original),channel=2,frame_start=end-overlap-start)
    copy.transform.scale_x=copy.transform.scale_y=1/3
    copy.frame_offset_start=start
    copy.frame_offset_end=copy.frame_duration-start-overlap
    copy.blend_type='ALPHA_OVER'
    copy.blend_alpha=0;copy.keyframe_insert('blend_alpha',frame=end-overlap)
    copy.blend_alpha=1;copy.keyframe_insert('blend_alpha',frame=end-1)
    s.frame_start=start+overlap
    s.frame_end=end-1
    s.render.image_settings.media_type='VIDEO'
    s.render.image_settings.file_format='FFMPEG'
    s.render.ffmpeg.format='MPEG4';s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='MEDIUM'
    s.render.ffmpeg.audio_codec='NONE'
    s.render.filepath=str(p/'cruise-fixed.mp4')
    bpy.ops.render.render(animation=True)
