"""Incremental 7.3 cabin tailoring. Run in Blender against a saved 7.2 source directory."""
from pathlib import Path
import argparse, hashlib, json, sys
import bpy
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio
from cabin_joinery import Assembly, mats

p=argparse.ArgumentParser()
p.add_argument('--original',type=Path,required=True)
p.add_argument('--stage',type=Path,required=True)

args=p.parse_args(sys.argv[sys.argv.index('--')+1:])
name='aircraft-cabin-studio'
src=args.original.resolve()
doc=json.loads((src/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.2.0' and len(doc['seats'])==72
source=src/(name+'.blend')
studio.BLEND=args.stage.resolve()/'blender'
studio.GLB=args.stage.resolve()/'models'
for d in [studio.BLEND,studio.GLB]:
    assert d!=src
    d.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
for key,label,rough,gain in [
 ('polymer','satin moulding',.67,.32),('alloy','brushed alloy',.29,0),
 ('hide','fine nappa',.53,.56),('cloth','diagonal twill',.81,.73),
 ('walnut','quarter-cut walnut',.39,.38),('opal','opal cove',.56,0)]:
    mat=mats[key]=bpy.data.materials['Cabin | '+label]
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value=rough
    for node in mat.node_tree.nodes:
        if node.type=='NORMAL_MAP':node.inputs['Strength'].default_value=gain


from math import sin, cos, pi, tau, copysign
import seat_occlusion

def chair(k):
    m=Assembly()
    w=[.388,.302,.251][k]
    fabric=['hide:d5ba96','hide:3d5162','cloth:4b5e75'][k]
    thread=['hide:b08a68','hide:a97652','cloth:8794a5'][k]
    cap=['hide:ecd9bf','hide:9e6648','hide:bac3c3'][k]
    # A quilted lumbar roll. The edge laps into the original tapered back.
    # A single continuous grid gives the seams smooth normals on both sides.
    nx=[32,24,20][k]
    ny=12
    verts=[]; faces=[]; ao=[]
    for j in range(ny+1):
        v=j/ny
        y=.574+v*.517
        for i in range(nx+1):
            u=i/nx
            x=(2*u-1)*w*.736
            loft=(sin(pi*u)*sin(pi*v))**.48
            channel=sin(pi*u*(nx//4))**2
            depth=.039*loft+.008*channel*loft+.011*sin(2*pi*v)*loft
            verts.append((x,y,.117+(y-.886)*.127-depth))
            ao.append(.69+.21*loft+.10*channel)
            if i and j:
                n=j*(nx+1)+i
                faces.append((n-nx-2,n-1,n,n-nx-1))
    m.poly(verts,faces,fabric,True,light=ao)
    # Soft, turned head pad and two bolster seams. Leave seat contact and eyes fixed.
    m.form((0,1.213,.136),(w*1.33,.179,.070),cap,.051,.029,soft=True,lean=.095,steps=4)
    for side in (-1,1):
        x=side*w*.61
        m.rod((x,1.16,.111),(x,1.264,.121),.0016,thread,n=6)
        m.form((side*(w+.019),.673,.012),(.054,.028,.328),'hide:45434a',.019,.011,up=True,soft=True,steps=3)
        m.rod((side*(w+.019),.632,-.261),(side*(w+.019),.632,-.266),.014,'alloy:ad9983',n=12)
        if k:
            m.box((side*.182,.779,.316),(.004,.14,.004),'alloy:9b9187')
    # Upholstered waterfall edge below the existing seat contact plane.
    m.form((0,.46,-.301),(w*1.83,.124,.103),fabric,.045,.033,soft=True,steps=4)
    m.rod((-w*.79,.49,-.348),(w*.79,.49,-.348),.0017,thread,n=6)
    mesh=m.data('Tailored upholstery '+str(k))
    seat_occlusion.bake(mesh)
    return mesh

shared={}
for rec in doc['seats']:
    k=['First','Business','Economy'].index(rec['cabinClass'])
    parent=bpy.data.objects['Seat_'+rec['seatId']]
    if k not in shared:shared[k]=chair(k)
    child=bpy.data.objects.new('Tailoring_'+rec['seatId'],shared[k])
    parent.users_collection[0].objects.link(child)
    child.parent=parent

# Rounded interior gasket with a narrow, recessed shadow line, continuous
# through every station. Keep the original clear aperture and outer skin.
m=Assembly()
for bay in doc['cabinDesign']['windows']:
    s,z=bay['side'],bay['station']
    def loop(x,w,h):
        def curve(t):return copysign(abs(t)**.84,t)
        return [(s*x,1.175+h*curve(sin(i*tau/64)),z+w*curve(cos(i*tau/64))) for i in range(64)]
    rings=[(2.321,.282,.339),(2.314,.279,.335),(2.316,.275,.331),(2.326,.273,.329)]
    for a,b,tint in zip(rings,rings[1:],['75685f','423834','211e22']):
        faces=[(i,(i+1)%64,64+(i+1)%64,64+i) for i in range(64)]
        m.poly(loop(*a)+loop(*b),faces if s>0 else [f[::-1] for f in faces],tint,True)
    m.form((s*2.312,.787,z),(.054,.028,.391),'ccb89f',.045,.011,up=True,steps=3)
    m.form((s*2.304,1.497,z),(.023,.017,.079),'alloy:b69c80',.006,.003,steps=3)
bpy.context.scene.collection.objects.link(bpy.data.objects.new('CabinGaskets',m.data('Window gaskets and pull tabs')))
revision='7.3.0'
bpy.context.scene['visualRevision']=revision
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],
    blendSha256=hashlib.sha256(source.read_bytes()).hexdigest())
booking=doc['version']
studio.export(name)
out=studio.GLB/(name+'.json')
doc.update(json.loads(out.read_text(encoding='utf8')))
doc.update(version=booking,assetVersion=revision,visualRevision=revision)
out.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('ATELIER',revision,doc['sha256'],doc['triangleCount'])
