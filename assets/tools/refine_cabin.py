"""Run with Blender --background -t 2 --python-exit-code 1 -P this_file -- --stage DIR [--pilot]."""
import argparse, hashlib, json, sys
from pathlib import Path
import bpy

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
from studio_geometry import web
from cabin_joinery import finishes
from cabin_lining import lining
from cabin_seats import chair

parser=argparse.ArgumentParser()
parser.add_argument('--stage',type=Path,required=True)
parser.add_argument('--pilot',action='store_true')
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
root=here.parents[1]
base='aircraft-cabin-premium'
name=base if args.pilot else 'aircraft-cabin-studio'
source=root/'assets/blender'/(base+'.blend')
doc=json.loads((root/'client/public/models'/(base+'.json')).read_text(encoding='utf8'))
studio.BLEND=args.stage.resolve()/'blender'
studio.GLB=args.stage.resolve()/'models'
for d in [studio.BLEND,studio.GLB]:d.mkdir(exist_ok=True,parents=True)
assert studio.BLEND/(name+'.blend')!=source
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
bpy.context.preferences.view.language='en_US'
ob=bpy.data.objects
scene=bpy.context.scene
revision='7.0-pilot' if args.pilot else '7.0'
scene['visualRevision']=revision
scene.view_settings.view_transform='Standard'
scene.view_settings.look='None'
scene.view_settings.exposure=0
finishes(root/'assets/textures/cabin')
stations=sorted(set(s['windowZ'] for s in doc['seats']))
assert len(stations)==15 and len(doc['seats'])==72
lining(stations,ob)
shared={}
for seat in doc['seats']:
    k=['First','Business','Economy'].index(seat['cabinClass'])
    x,y,z=seat['camera']
    actual=web(ob[seat['cameraNode']].matrix_world.translation)
    assert max(abs(a-b) for a,b in zip(actual,[x,y,z]))<.0001,(actual,seat)
    if args.pilot and seat['seatId'] not in [r+c for r in ['07','08','09'] for c in 'ABC']:continue
    key=k,1 if k==2 or x>0 else -1
    if key not in shared:shared[key]=chair(*key)
    ob[seat['seatNode']].data=shared[key]
studio.export(name)
p=studio.GLB/(name+'.json')
record=json.loads(p.read_text(encoding='utf8'))
booking_version=doc['version']
doc.update(record)
doc.update(version=booking_version,assetVersion='7.0.0-pilot' if args.pilot else '7.0.0',visualRevision=revision,
           previousBlendSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
           cabinDesign={'windowCentreY':1.175,'windowOffsetZ':-.020,'glazingX':2.459,
                        'aperture':[.436,.540],'cushionCrown':.538,'centreCeiling':2.558,
                        'bookingLayoutVersion':booking_version,'independentDeskRows':[1,4,7],
                        'screenFromEyeZ':{'First':-1.170,'Business':-.7388,'Economy':-.7388},
                        'screenSize':{'First':[.590,.310],'Business':[.484,.228],'Economy':[.414,.228]},
                        'pilot':args.pilot})
p.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('CABIN_READY',doc['sha256'],doc['bytes'],doc['triangleCount'],flush=True)
