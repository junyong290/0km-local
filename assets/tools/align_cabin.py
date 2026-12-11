"""Blender background migration from the editable Studio 7.0 cabin.

Use --source for a staged 7.0 directory with blender/ and models/ subfolders.
Always export into a separate staging directory before compatibility checks.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import bpy

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
from pressure_windows import align, CLEAR, CUT
from seat_occlusion import shade_seats

parser=argparse.ArgumentParser()
parser.add_argument('--stage',type=Path,required=True)
parser.add_argument('--source',type=Path)
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
root=here.parents[1]
name='aircraft-cabin-studio'
source=(args.source/'blender' if args.source else root/'assets/blender')/(name+'.blend')
models=args.source/'models' if args.source else root/'client/public/models'
doc=json.loads((models/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.0.0','Supply a 7.0 staging directory with --source'
studio.BLEND=args.stage.resolve()/'blender'
studio.GLB=args.stage.resolve()/'models'
for d in [studio.BLEND,studio.GLB]:d.mkdir(exist_ok=True,parents=True)
assert (studio.BLEND/(name+'.blend')).resolve()!=source.resolve()
assert (studio.GLB/(name+'.json')).resolve()!=(models/(name+'.json')).resolve()
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
bpy.context.preferences.view.language='en_US'
scene=bpy.context.scene
scene['visualRevision']='7.1.1'
stations=sorted(set(round(s['windowZ']-.020,6) for s in doc['seats']))
assert len(stations)==15 and len(doc['seats'])==72
details=align(stations)
doc['cabinDesign']['seatOcclusion']=shade_seats(bpy.data.objects,doc['seats'])
doc['cinematic']['seatedHideNodes']=[]
doc['cabinDesign'].update(outerClear=[2*v for v in CLEAR],skinCut=[2*v for v in CUT],
                          windows=details,physicalWindows=True)
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],
                        blendSha256=hashlib.sha256(source.read_bytes()).hexdigest())
booking=doc['version']
studio.export(name)
p=studio.GLB/(name+'.json')
doc.update(json.loads(p.read_text(encoding='utf8')))
doc.update(version=booking,assetVersion='7.1.1',visualRevision='7.1.1')
p.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('ALIGNED_CABIN',doc['sha256'],doc['bytes'],doc['triangleCount'],flush=True)
