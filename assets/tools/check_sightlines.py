"""Check all actual camera rigs against geometry in their saved Blender scenes."""
from pathlib import Path
from mathutils import Vector
import argparse,json,sys,math
import bpy
ROOT=Path(__file__).resolve().parents[2]
MODELS=ROOT/'client/public/models'
parser=argparse.ArgumentParser()
parser.add_argument('--stage',type=Path)
parser.add_argument('--report',type=Path,default=ROOT/'tests/evidence/blender/sightline-rays.json')
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
blends=ROOT/'assets/blender'
if args.stage:
    MODELS=args.stage.resolve()/'models'
    blends=args.stage.resolve()/'blender'
rows=[]
for slug in ('hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study'):
    bpy.ops.wm.open_mainfile(filepath=str(blends/(slug+'.blend')))
    graph=bpy.context.evaluated_depsgraph_get()
    scene=bpy.context.scene
    mani=json.loads((MODELS/(slug+'.json')).read_text(encoding='utf8'))
    for s in mani['seats']:
        ob=bpy.data.objects[s['studyCamera']]
        origin=ob.matrix_world.translation
        quat=ob.matrix_world.to_quaternion()
        target=bpy.data.objects[s['lookTarget']].matrix_world.translation
        aim=(target-origin).normalized()
        forward=quat@Vector((0,0,-1))
        hits=[]
        for dx,dy in [(0,0),(-.35,.2),(.35,.2),(-.35,-.2),(.35,-.2)]:
            ray=(quat@Vector((dx,dy,-1))).normalized()
            success,place,normal,i,hit,matrix=scene.ray_cast(graph,origin,ray,distance=200)
            hits.append(round((place-origin).length,3) if success else None)
        near=min(v for v in hits if v is not None) if any(v is not None for v in hits) else 200
        rows.append(dict(slug=slug,seat=s['seatId'],eyeHeight=round(origin.z,3),headingErrorDegrees=round(math.degrees(aim.angle(forward,0.0)),4),nearestOf5Rays=near,
                         status='PASS' if near>.34 and aim.dot(forward)>.999 and 1.1<origin.z<1.4 else 'FAIL'))
report=args.report
report.parent.mkdir(parents=True,exist_ok=True)
report.write_text(json.dumps(rows,indent=2),encoding='utf8')
print('CAMERA_RAYS',len(rows),'failures',sum(r['status']!='PASS' for r in rows),flush=True)
assert all(r['status']=='PASS' for r in rows)
