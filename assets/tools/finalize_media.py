"""Bind reviewed media to playback; retain source evidence separately."""
from pathlib import Path
import hashlib,json,shutil,datetime
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
p=ROOT/'client/public/media';e=ROOT/'tests/evidence/blender/media'
source=ROOT/'assets/source-media';source.mkdir(exist_ok=True)
manifest=json.loads((p/'manifest.json').read_text(encoding='utf8'))
meta=json.loads((e/'loop-metadata.json').read_text())
levels={x['role']:x for x in json.loads((e/'audio-levels.json').read_text())}
def measure(a,b):
    x=np.asarray(Image.open(e/('loop-'+a+'.jpg')),dtype=float)
    y=np.asarray(Image.open(e/('loop-'+b+'.jpg')),dtype=float)
    return round(float(np.mean(np.abs(x-y))),3)
seam=dict(lastToFirstMAE=measure('last','first'),firstToNextMAE=measure('first','next'),previousToLastMAE=measure('prev','last'),unit='sRGB 8-bit mean absolute difference per channel; JPEG decoded frames')
(e/'loop-boundary.json').write_text(json.dumps(seam,indent=2))
assert seam['lastToFirstMAE']<6,seam
stamp=datetime.datetime.now(datetime.timezone.utc).isoformat()
for a in manifest['assets']:
    if a['id'] in levels:a['audioMeasurement']=levels[a['id']]
    if a['id']=='cruise':
        a.update(path=None,archivePath='assets/source-media/cruise-original.mp4',status='SOURCE_MONTAGE',
                 review='Black head/tail and edited camera dissolves; fixed side crop used for playback.')
if (p/'cruise.mp4').exists():
    shutil.move(p/'cruise.mp4',source/'cruise-original.mp4')
shutil.copyfile(e/'loop-middle.jpg',p/'cruise-fixed.jpg')
fixed=dict(id='cruise-fixed',role='CRUISE',path='/media/cruise-fixed.mp4',posterPath='/media/cruise-fixed.jpg',
           **meta,sha256=hashlib.sha256((p/'cruise-fixed.mp4').read_bytes()).hexdigest(),hasAudio=False,
           mimeType='video/mp4',codec='avc1',viewKey='side',loop=True,loopBoundaryReviewed=True,
           source='USER_SUPPLIED_DERIVATIVE',parentId='cruise',status='LOCAL_PREVIEW',usageRightsConfirmed=False,
           edit='Frames 61 through 360 of the side view; 24-frame cyclic dissolve; original montage and audio retained in archive.',reviewedAt=stamp)
sky=dict(id='cabin-sky',path='/media/cabin-sky.jpg',role='CABIN_SKY',source='ORIGINAL_PROCEDURAL_ART',mimeType='image/jpeg',
         sha256=hashlib.sha256((p/'cabin-sky.jpg').read_bytes()).hexdigest(),usageRightsConfirmed=True,
         mustExcludeExternalAircraft=True,status='READY')
manifest['assets']=[item for item in manifest['assets'] if item['id'] not in [fixed['id'],sky['id']]]+[fixed,sky]
manifest.update(defaultCruiseView='side',autoCycleViews=False,timelinePolicy='DEPARTURE_AND_LANDING_INSIDE_ROUTE_DURATION')
manifest['scenes']['departure'].update(containsHangar=True,loop=False,orderedClips=['departure'])
manifest['scenes']['cruise']=dict(status='LOCAL_PREVIEW',loopBoundaryReviewed=True,views=[fixed],sources=['cruise-fixed'])
manifest['scenes']['landing'].update(loop=False)
manifest['scenes']['cabinSky']=dict(status='READY',sources=[sky],mustExcludeExternalAircraft=True)
(p/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
print('Seam',seam)
