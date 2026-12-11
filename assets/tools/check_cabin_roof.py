"""Ray-test both final saved cabins above every seat eye, including the window rows."""
import json,sys
from pathlib import Path
from mathutils import Vector
import bpy

root=Path(__file__).resolve().parents[2]
stage=Path(sys.argv[sys.argv.index('--')+1]).resolve() if '--' in sys.argv else None
src=stage/'blender' if stage else root/'assets/blender'
models=stage/'models' if stage else root/'client/public/models'
rows=[]
for name in ['aircraft-cabin-18','aircraft-cabin']:
    bpy.ops.wm.open_mainfile(filepath=str(src/(name+'.blend')))
    man=json.loads((models/(name+'.json')).read_text(encoding='utf8'))
    assert set(man['seatedOnlyNodes'])=={'CabinClosed_Ceiling','CabinClosed_Bulkheads'}
    graph=bpy.context.evaluated_depsgraph_get();scene=bpy.context.scene
    for seat in man['seats']:
        eye=bpy.data.objects[seat['cameraNode']].matrix_world.translation
        hit,point,normal,index,ob,matrix=scene.ray_cast(graph,eye,Vector((0,0,1)),distance=2)
        assert hit and ob.name in {'CabinClosed_Ceiling','Cutaway_floor_windows_and_luggage_bins'},(name,seat['seatId'],ob.name if hit else None)
        ceiling=bpy.data.objects['CabinClosed_Ceiling']
        canopy_hit,_,_,_=ceiling.ray_cast(ceiling.matrix_world.inverted()@eye,Vector((0,0,1)),distance=2)
        assert canopy_hit,(name,seat['seatId'],'uncovered cabin section')
        h=(point-eye).length
        assert .69<h<1.55,(seat['seatId'],h)
        rows.append({'asset':name,'seat':seat['seatId'],'aboveEyeMetres':round(h,3),'hit':ob.name})
    # At the clear centre aisle, looking in either direction reaches a real end wall.
    for d in [-1,1]:
        hit,point,normal,index,ob,matrix=scene.ray_cast(graph,Vector((0,0,1.22)),Vector((0,d,0)),distance=20)
        assert hit and ob.name=='CabinClosed_Bulkheads',(name,d,ob.name if hit else None)
evidence=root/'tests/evidence/v51/blender/cabin-enclosure.json'
evidence.write_text(json.dumps({'verticalEyeRays':rows,'centreAisleEndTests':4},indent=2),encoding='utf8')
print('CABIN_ENCLOSURE',len(rows),'seated roof rays, 4 aisle-end rays',flush=True)
