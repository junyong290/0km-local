"""Edit the existing v5.1 Blender scenes, writing staged sources and actual GLB assets."""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix, Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import author_scenes as studio
from studio_geometry import Mesh,material,web,bco,empty
from upgrade_aircraft import band,cushion,adopt

MODELS=studio.GLB
BLENDS=studio.BLEND
ROOMS=studio.SCENES
GENERAL={'assetId','sourceBlend','exportGlb','authoringTool','exportedAt','license','sha256','bytes','triangleCount','textureBytes','bounds','requiredNodes','animations','materials'}
AIR_SCALE=1.12
AIR_LEVEL=.90

def unpack(node):
    return [web(node.matrix_world @ vertex.co) for vertex in node.data.vertices]

def filter_mesh(target,source,keep,planes=()):
    mesh=source.data.copy()
    bm=bmesh.new()
    bm.from_mesh(mesh)
    for point,normal in planes:
        bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                               plane_co=point,plane_no=normal,dist=.00001)
    dead=[f for f in bm.faces if not keep(web(f.calc_center_median()),f)]
    bmesh.ops.delete(bm,geom=dead,context='FACES')
    bm.to_mesh(mesh);bm.free();mesh.update()
    obj=bpy.data.objects.new(target,mesh)
    bpy.context.collection.objects.link(obj)
    return obj

def remove_faux_wings(node):
    bm=bmesh.new();bm.from_mesh(node.data)
    faces=[f for f in bm.faces if any(abs(v.co.x)>2.7 for v in f.verts)]
    bmesh.ops.delete(bm,geom=faces,context='FACES')
    bm.to_mesh(node.data);bm.free();node.data.update()

def fit_external(node):
    node.scale=(AIR_SCALE,)*3
    node.location=bco((0,AIR_LEVEL,0))

def aircraft(doc):
    rows=doc['rows'];length=rows*1.12+1.25
    origin_names=['Exterior_Upper','Exterior_Lower','Wings_nacelles_fin_and_trim']
    with bpy.data.libraries.load(str(BLENDS/'aircraft-exterior.blend'),link=False) as (src,dst):
        dst.objects=list(origin_names)
    original=dict(zip(origin_names,dst.objects))
    remove_faux_wings(bpy.data.objects['Cutaway_floor_windows_and_luggage_bins'])
    fore=max(-13.05,-length/2/AIR_SCALE-3.7)
    aft=min(12.90,length/2/AIR_SCALE+3.1)
    cut=.57
    def canopy(p,f):
        return fore-.0001<p[2]<aft+.0001 and p[1]>cut
    planes=[(bco((0,cut,0)),(0,0,1)),(bco((0,0,fore)),(0,-1,0)),(bco((0,0,aft)),(0,-1,0))]
    upper=original['Exterior_Upper']
    cover=filter_mesh('Airframe_OpeningCrown',upper,canopy,planes)
    fixed=filter_mesh('Airframe_NoseTailAndSills',upper,lambda p,f:not canopy(p,f),planes)
    lower=original['Exterior_Lower'];bpy.context.collection.objects.link(lower);lower.name='Airframe_Belly'
    trim=original['Wings_nacelles_fin_and_trim']
    # The original material assembly includes both wings/engines/fin and
    # small hull graphics. Retain lifting surfaces in seated window views.
    def body_trim(p,f):
        return abs(p[0])<3 and p[1]<2.05 and -18.71<p[2]<11.69 and all(abs(v.co.x)<2.64 for v in f.verts)
    detail=filter_mesh('Airframe_HullDecals',trim,body_trim)
    lifts=filter_mesh('Airframe_WingsEnginesAndTail',trim,lambda p,f:not body_trim(p,f))
    for node in [cover,fixed,lower,detail,lifts]:fit_external(node)
    for n in [upper,trim]:bpy.data.objects.remove(n,do_unlink=True)
    trim_mat=material('Honeycomb core seal','866f53',.54,.12)
    rim=Mesh()
    # Trace the exact cut edges of the original fuselage at the side sills
    # and both rounded end hoops, making the exposed sandwich shell visible.
    bm=bmesh.new();bm.from_mesh(cover.data)
    for edge in bm.edges:
        if len(edge.link_faces)!=1:continue
        a,b=[web(v.co) for v in edge.verts]
        if not (abs(a[1]-cut)<.002 and abs(b[1]-cut)<.002 or
                abs(a[2]-fore)<.002 and abs(b[2]-fore)<.002 or
                abs(a[2]-aft)<.002 and abs(b[2]-aft)<.002):continue
        points=[a,b,[b[0]*.977,b[1]-.035,b[2]],[a[0]*.977,a[1]-.035,a[2]]]
        rim.poly(points,[(0,1,2,3)],trim_mat)
    bm.free();edge=rim.finish('Airframe_CutEdge');fit_external(edge)
    utility=Mesh()
    ivory=material('Galley composite','d2d0c5',.46,.10)
    slate=material('Galley draw fronts','777d7d',.47,.33)
    brass=material('Galley latch','b6a688',.31,.56)
    for direction,zend in [(-1,AIR_SCALE*fore),(1,AIR_SCALE*aft)]:
        cabin_end=direction*length/2
        span=abs(zend-cabin_end)
        if span<.15:continue
        middle=(cabin_end+zend)/2
        utility.box((0,-.067,middle),(3.86,.145,span),slate)
        for side in [-1,1]:
            for i in range(3):
                z=cabin_end+direction*(i+.5)*span/3
                utility.box((side*1.15,.56,z),(.92,1.12,span/3-.11),ivory)
                utility.box((side*(1.15-.471),.64,z),(.021,.86,span/3-.19),slate)
                utility.box((side*(1.15-.491),.92,z),(.029,.025,.19),brass)
    utility.finish('GalleyCasesAndFloor')
    for seat in doc['seats']:
        x,y,z=seat['camera']
        # Descend through the aisle before moving sideways. Vertical travel
        # above a window seat intersects the raised overhead luggage bin.
        seat['cameraApproach']=[[0,4.5,z-.20],[0,2.36,z-.20],[x*.42,1.53,z-.17],[x,1.49,z-.075],[x,y,z]]
        sid=seat['seatId']
        gate=empty('EyeApproach_'+sid,seat['cameraApproach'][-2],{'seatId':sid,'phase':'EYE_APPROACH'})
        seat['cameraApproachNode']=gate.name
    hidden=[fixed.name,lower.name,detail.name]
    doc['cinematic']=dict(canopyNodes=[cover.name],cutRimNodes=[edge.name],
        seatedOnlyNodes=doc.get('seatedOnlyNodes',[]),seatedHideNodes=hidden,
        overviewDirection=[1.08,2.42,.21],forward=[0,0,-1],metresPerUnit=1,
        cutEndsZ=[round(AIR_SCALE*fore,4),round(AIR_SCALE*aft,4)],cutHeight=AIR_LEVEL+AIR_SCALE*cut,
        silhouetteNodes=[fixed.name,lower.name,lifts.name],fullViewDirection=[1.28,-.36,-1.02])
    doc['visualRevision']='5.2'

def export(name,stage):
    src=BLENDS/(name+'.blend')
    data=json.loads((MODELS/(name+'.json')).read_text(encoding='utf8'))
    if data.get('visualRevision')=='5.2':raise ValueError('Use the v5.1 source snapshot as input')
    bpy.ops.wm.open_mainfile(filepath=str(src))
    bpy.context.preferences.filepaths.save_version=0
    bpy.context.preferences.filepaths.file_preview_type='NONE'
    if name.startswith('aircraft-cabin'):aircraft(data)
    elif name=='boarding-pass':
        from cinematic_ticket import ticket
        ticket(data)
    elif name=='avatar-base':
        from cinematic_avatar import animate
        animate(data)
    elif name in ROOMS:
        from cinematic_rooms import remodel
        remodel(name,data)
    elif name=='aircraft-exterior':
        cam=bpy.data.objects['Aircraft_portrait']
        loc=Vector(bco((26.79,-3.89,-20.59))); cam.location=loc
        cam.rotation_euler=(Vector(bco((0,2.65,0)))-loc).to_track_quat('-Z','Y').to_euler()
        data['overviewDirection']=[1.28,-.36,-1.02]
    bpy.context.scene['visualRevision']='5.2'
    studio.BLEND=stage/'blender';studio.GLB=stage/'models'
    studio.BLEND.mkdir(parents=True,exist_ok=True);studio.GLB.mkdir(parents=True,exist_ok=True)
    studio.export(name)
    path=studio.GLB/(name+'.json');record=json.loads(path.read_text(encoding='utf8'))
    record.update({k:v for k,v in data.items() if k not in GENERAL})
    record.update(visualRevision='5.2',previousBlendSha256=hashlib.sha256(src.read_bytes()).hexdigest())
    path.write_bytes((json.dumps(record,indent=2,ensure_ascii=False)+'\n').encode('utf8'))
    print('CINEMATIC_READY',name,record['sha256'],flush=True)

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--stage',type=Path,required=True)
    cli.add_argument('--source-root',type=Path,default=studio.ROOT,
                     help='Existing v5.1 checkout with editable Blender sources and matching runtime manifests.')
    cli.add_argument('names',nargs='+')
    args=cli.parse_args(sys.argv[sys.argv.index('--')+1:])
    BLENDS=args.source_root.resolve()/'assets/blender'
    MODELS=args.source_root.resolve()/'client/public/models'
    for name in args.names:export(name,args.stage.resolve())
