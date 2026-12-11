"""Blender background rebuild from the preserved 5.2 cabin. All identifiers survive."""
import sys,math,json,hashlib
from pathlib import Path
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import author_scenes as studio
from studio_geometry import Mesh,material,bco,web
from upgrade_aircraft import cabin,cushion
from cinematic_models import remove_faux_wings,GENERAL

root=Path(__file__).resolve().parents[2]
studio.BLEND=root/'assets/blender'
studio.GLB=root/'client/public/models'
src=studio.BLEND/'aircraft-cabin.blend'
bpy.ops.wm.open_mainfile(filepath=str(src))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
bpy.context.preferences.view.language='en_US'
bpy.context.preferences.view.use_translate_new_dataname=False
ob=bpy.data.objects
doc=json.loads((studio.GLB/'aircraft-cabin.json').read_text('utf8'))
for n in ['CabinClosed_Ceiling','CabinClosed_Bulkheads']:
    ob.remove(ob[n],do_unlink=True)
cabin(15,root,custom_windows=True)
remove_faux_wings(ob['Cutaway_floor_windows_and_luggage_bins'])
# Give the suites extra pitch. Keep the tail artwork, nose and wing profiles intact.
def cabin_z(z):return z+.84+max(-1.68,min(0,(z+4.95)*.5))
def hull_z(z):return z+max(-2.52,min(2.52,z*.315))
def galley_z(z):return z+math.copysign(2.52,z)
for o in bpy.context.scene.objects:
    if o.type!='MESH' or o.name.startswith('Seat_'):continue
    warp=hull_z if o.name.startswith('Airframe_') else galley_z if o.name=='GalleyCasesAndFloor' else cabin_z
    inv=o.matrix_world.inverted()
    for v in o.data.vertices:
        p=o.matrix_world@v.co
        p.y=-warp(-p.y)
        v.co=inv@p
    o.data.update()
doc['cinematic']['cutEndsZ']=[hull_z(z) for z in doc['cinematic']['cutEndsZ']]
doc['cinematic']['overviewDirection']=[1,5.2,.065]
from daylight_cabin import windows,wing_panels
windows(cabin_z)
wing_panels(hull_z)
wood=material('Smoked walnut','513628',.48,texture=root/'assets/textures/teak.jpg')
edge=material('Champagne anodised trim','c5a776',.34,.72)
ink=material('Midnight leather','28353b',.53)
pearl=material('Bone nappa','eadac3',.56)
linen=material('Mist linen piping','b2b1a6',.82)
wool=bpy.data.materials['Slate cabin wool']
gold=material('Cove diffuser','ffcf85',.45,0,1.7)
glass=material('Sleep display','101d27',.23,.13)
shell=material('Alabaster suite shell','c8b69b',.47)
steel=material('Rail','4e5052',.42,.46)
# Tangent-space woven and grained microrelief, packed into the source and GLB.
for mat in [wool,ink,pearl,wood]:
    import random
    rng=random.Random(47)
    im=bpy.data.images.new(mat.name+' relief',width=128,height=128)
    im.colorspace_settings.name='Non-Color'
    pix=[]
    for y in range(128):
        for x in range(128):
            u,v=rng.uniform(-1,1),rng.uniform(-1,1)
            if mat==wool:u,v=math.sin(x*math.pi/2),math.cos(y*math.pi/2)
            if mat==wood:u,v=math.sin(x*.49+.8*math.cos(y*.098)),v*.08
            pix.extend([.5+.15*u,.5+.15*v,.97,1])
    im.pixels[:]=pix;im.pack()
    nt=mat.node_tree;t=nt.nodes.new('ShaderNodeTexImage');t.image=im
    n=nt.nodes.new('ShaderNodeNormalMap');n.inputs['Strength'].default_value=.42
    nt.links.new(t.outputs[0],n.inputs['Color']);nt.links.new(n.outputs[0],nt.nodes['Principled BSDF'].inputs['Normal'])
def chair(k,s):
    m=Mesh();w=[.395,.303,.253][k];trim=[wood,ink,ink][k];pad=[pearl,ink,wool][k]
    box=m.box
    for sign in [-1,1]:
        box((sign*w*.65,.21,0),(.047,.39,.34),steel)
        box((sign*w*.65,.034,0),(.06,.04,.52),steel)
        cushion(m,sign*(w+.018),.65,-.024,.031,.246,.034,trim)
        box((sign*(w+.018),.511,0),(.038,.237,.2),steel)
        cushion(m,sign*w*.88,.92,.126,.039,.071,.27,pad,.14)
        m.rod((sign*w*.79,.65,.124),(sign*w*.79,1.14,.192),.004,linen,n=6)
    cushion(m,0,.46,-.056,w,.292,.078,pad)
    cushion(m,0,.92,.225,w,.067,.415,trim,.14)
    cushion(m,0,.90,.171,w*.92,.055,.351,pad,.14)
    cushion(m,0,1.195,.177,w*.82,.065,.109,pearl if k==0 else linen,.12)
    for h in [.74,.81,.88,.95,1.02]:
        m.rod((-w*.69,h,.114+(h-.9)*.14),(w*.69,h,.114+(h-.9)*.14),.0026,pad,n=5)
    if k==0:
        # Curved upholstered return, side credenza, privacy wall and reading sconce.
        box((-s*.22,.71,.43),(1.57,1.42,.065),wood)
        box((-s*1.01,.70,.015),(.07,1.40,.94),shell)
        box((-s*1.01,1.41,.015),(.075,.015,.94),edge)
        box((-s*.72,.32,-.14),(.45,.64,.99),wood)
        box((-s*.72,.65,-.14),(.46,.028,1),pearl)
        box((-s*.72,.62,-.14),(.461,.009,1.002),gold)
        box((-s*.73,.81,.13),(.023,.32,.023),edge)
        cushion(m,-s*.73,.974,.13,.107,.087,.086,gold)
        box((-s*.22,1.383,.389),(1.54,.009,.02),gold)
    elif k==1:
        box((-s*.414,.35,0),(.172,.68,.79),ink)
        box((-s*.414,.697,0),(.175,.019,.8),wood)
        box((-s*.414,.684,0),(.177,.006,.8),edge)
        cushion(m,0,.32,-.30,w*.96,.105,.094,pad)
        box((-s*.488,.87,.205),(.022,.47,.36),shell)
    else:
        box((0,.788,.315),(.379,.21,.025),linen)
        box((0,.906,.334),(.058,.019,.01),steel)
        box((0,.574,.303),(.38,.10,.032),ink)
    box((0,1.112,.342),(w*1.66,.282,.04),glass)
    box((0,1.112,.364),(w*.51,.005,.003),edge)
    tmp=m.finish(['Suite','Recline','Standard'][k]+str(s))
    mesh=tmp.data;ob.remove(tmp,do_unlink=True)
    return mesh
# Seal the unwindowed fore and aft bays and line the forward suite bulkhead.
ends=Mesh()
for side in [-1,1]:
    for start,stop in [(-10.72,cabin_z(-7.725-.56)),(cabin_z(-7.725+14*1.12+.56),9.88)]:
        ends.box((side*2.444,1.365,(start+stop)/2),(.068,1.39,stop-start+.016),bpy.data.materials['Satin wall lining'])
    ends.box((side*1.46,1.015,-10.55),(1.73,2.01,.078),wood)
    ends.box((side*1.46,1.12,-10.50),(1.55,1.43,.04),shell)
    ends.box((side*1.46,1.856,-10.491),(1.54,.009,.014),gold)
    for i in range(16):
        ends.box((side*(.66+i*.105),.252,-10.498),(.012,.31,.012),edge)
    for i in range(15):
        z=cabin_z(-7.725+1.12*i)
        ends.rod((side*2.34,.735,z-.45),(side*2.34,.735,z+.45),.009,edge,n=8)
ends.finish('Suite bulkhead and window reveals')
models={}
# Logical booking codes remain stable. Physical rows are explicit in the manifest.
rows=[['01A','01F'],['01B','01E'],['01C','01D'],['02A','02B','02E','02F'],['02C','02D','03B','03E'],['03A','03C','03D','03F']]+[[f'{n:02d}'+c for c in 'ABCDEF'] for n in range(4,13)]
lookup={r['seatId']:r for r in doc['seats']}
for i,ids in enumerate(rows):
    k=0 if i<3 else 1 if i<6 else 2
    z=cabin_z(-7.725+1.12*i)
    for j,(sid,x) in enumerate(zip(ids,[[-1.46,1.46],[-1.92,-.88,.88,1.92],[-1.95,-1.31,-.67,.67,1.31,1.95]][k])):
        s=1 if x>0 else -1;win=j in (0,len(ids)-1)
        key=(k,s if k<2 else 1)
        if key not in models:models[key]=chair(*key)
        r=lookup[sid];seat=ob[r['seatNode']];seat.data=models[key]
        def place(o,p):o.location=o.parent.matrix_world.inverted()@Vector(bco(p)) if o.parent else bco(p)
        place(seat,(x,0,z));bpy.context.view_layer.update()
        eye=[x,1.22,z-.035];look=[x+s*(.68 if win else -.09),1.005,z-1]
        path=[[x,4.65,z-.26],[x,2.8,z-.23],[x,1.57,z-.19],eye]
        r.update(camera=eye,look=look,cameraApproach=path,windowZ=z,cabinClass=['First','Business','Economy'][k],physicalRow=i+1)
        seat['cabinClass']=r['cabinClass'];seat['physicalRow']=i+1
        place(ob[r['cameraNode']],eye);place(ob[r['cameraApproachNode']],path[-2])
        if ob[r['cameraNode']].type=='CAMERA':ob[r['cameraNode']].rotation_euler=(Vector(bco(look))-Vector(bco(eye))).to_track_quat('-Z','Y').to_euler()
name='aircraft-cabin-premium'
bpy.context.scene['visualRevision']='6.1'
studio.export(name)
p=studio.GLB/(name+'.json');record=json.loads(p.read_text('utf8'))
record.update({k:v for k,v in doc.items() if k not in GENERAL})
record.update(version='6.0.0',visualRevision='6.1',layoutVersion='suite-1',physicalRows=rows,previousBlendSha256=hashlib.sha256(src.read_bytes()).hexdigest())
p.write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n','utf8')
