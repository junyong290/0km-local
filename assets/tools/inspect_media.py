"""Inspect the supplied, local flight clips with Blender's FFmpeg decoder."""
import bpy
import hashlib
import json
import shutil
import struct
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'client/public/media'
EVIDENCE = ROOT / 'tests/evidence/blender/media'
INPUT = Path(sys.argv[sys.argv.index('--') + 1])
PUBLIC.mkdir(exist_ok=True, parents=True)
EVIDENCE.mkdir(exist_ok=True, parents=True)


def atoms(file, start, end):
    while start + 8 <= end:
        file.seek(start)
        size, kind = struct.unpack('>I4s', file.read(8))
        header = 8
        if size == 1:
            size, = struct.unpack('>Q', file.read(8))
            header = 16
        elif size == 0:
            size = end - start
        if size < header or start + size > end:
            raise ValueError('Invalid MP4 atom')
        yield kind, start + header, start + size
        start += size


def tracks(path):
    def child(file, bounds, name):
        return next((a,b) for k,a,b in atoms(file,*bounds) if k == name)
    with path.open('rb') as file:
        moov = child(file, (0, path.stat().st_size), b'moov')
        result = []
        for k,a,b in atoms(file, *moov):
            if k != b'trak':
                continue
            mdia = child(file, (a,b), b'mdia')
            h,_ = child(file, mdia, b'hdlr')
            file.seek(h+8)
            role = file.read(4).decode('ascii')
            t,_ = child(file, mdia, b'mdhd')
            file.seek(t)
            v = file.read(1)[0]
            file.seek(t + (20 if v else 12))
            scale, = struct.unpack('>I',file.read(4))
            duration, = struct.unpack('>Q' if v else '>I',file.read(8 if v else 4))
            table = child(file, child(file, mdia, b'minf'), b'stbl')
            entry,_ = child(file, table, b'stsd')
            file.seek(entry+12)
            codec = file.read(4).decode('ascii')
            result.append(dict(role=role,codec=codec,durationMs=round(duration/scale*1000)))
        return result


manifest = dict(schemaVersion='0km.media.v1',selectedTheme='sunset',autoCycleViews=False,
                startPolicy='BOARD_AND_START_ATOMIC',scenes={},assets=[])
for role,name in [('departure','이륙영상.mp4'),('cruise','상공영상.mp4'),('landing','착륙영상.mp4')]:
    src = INPUT / name
    data = tracks(src)
    target = PUBLIC / (role+'.mp4')
    shutil.copyfile(src,target)
    with target.open('rb') as file:
        digest = hashlib.file_digest(file,'sha256').hexdigest()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    seq=s.sequence_editor_create()
    strip=seq.strips.new_movie(role,str(target),channel=1,frame_start=1)
    fps=strip.fps
    s.render.fps=round(fps)
    s.render.fps_base=s.render.fps/fps
    e=strip.elements[0]
    width,height=e.orig_width,e.orig_height
    s.render.resolution_x=width
    s.render.resolution_y=height
    s.render.resolution_percentage=max(1,min(100,round(960/max(width,height)*100)))
    s.render.image_settings.file_format='JPEG'
    s.render.image_settings.quality=88
    s.view_settings.view_transform='Standard'
    frames=strip.frame_duration
    for f,label in [(1,'first'),(max(1,frames//4),'quarter'),(max(1,frames//2),'middle'),(max(1,3*frames//4),'late'),(frames,'last')]:
        s.frame_set(f)
        s.render.filepath=str(EVIDENCE/f'{role}-{label}.jpg')
        bpy.ops.render.render(write_still=True)
    shutil.copyfile(EVIDENCE/f'{role}-middle.jpg',PUBLIC/f'{role}.jpg')
    video=next(t for t in data if t['role']=='vide')
    rec=dict(id=role,role=role.upper(),path='/media/'+target.name,sourceFilename=name,
             mimeType='video/mp4',codec=video['codec'],width=width,height=height,fps=fps,
             durationMs=video['durationMs'],sha256=digest,hasAudio=any(t['role']=='soun' for t in data),
             posterPath=f'/media/{role}.jpg',source='USER_SUPPLIED',usageRightsConfirmed=False,
             reviewedAt=datetime.now(timezone.utc).isoformat(),tracks=data,
             status='LOCAL_PREVIEW',review='Decoder and sample frames verified; public release rights require confirmation.')
    manifest['assets'].append(rec)
    manifest['scenes'][role]=dict(status='LOCAL_PREVIEW',sources=[rec['id']],durationMs=rec['durationMs'])
    (PUBLIC/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
print('0KM_MEDIA_INSPECTION_COMPLETE')
