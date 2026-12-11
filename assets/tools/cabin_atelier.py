"""Open the editable 7.1.1 original. Export a staged pilot or all three cabins."""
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
p.add_argument('--pilot',action='store_true')
args=p.parse_args(sys.argv[sys.argv.index('--')+1:])
name='aircraft-cabin-studio'
src=args.original.resolve()
doc=json.loads((src/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.1.1' and len(doc['seats'])==72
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
 ('polymer','satin moulding',.61,.26),('alloy','brushed alloy',.34,0),
 ('hide','fine nappa',.49,.43),('cloth','diagonal twill',.84,.64),
 ('walnut','quarter-cut walnut',.42,.32),('opal','opal cove',.56,0)]:
    mat=mats[key]=bpy.data.materials['Cabin | '+label]
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value=rough
    for node in mat.node_tree.nodes:
        if node.type=='NORMAL_MAP':node.inputs['Strength'].default_value=gain

def trim(k,s):
    m=Assembly()
    brass='alloy:c4a478'
    w=[.388,.302,.251][k]
    upholstery=['hide:cfb592','hide:374752','cloth:506170'][k]
    welt=['hide:b28b66','hide:ab7755','cloth:84929d'][k]
    for t in [-1,1]:
        # Contoured, padded shoulder wings with a turned seam and dark seat runners.
        x=t*w*.875
        m.form((x,1.171,.19),(.216*w,.251,.151),upholstery,.026,.016,lean=.096,soft=True,steps=3)
        m.rod((x,1.075,.105),(x,1.258,.123),.002,welt,n=6)
        m.form((t*w*.88,.485,-.079),(.209*w,.115,.448),upholstery,.024,.016,up=True,soft=True)
        m.rod((t*w*.89,.545,-.26),(t*w*.89,.545,.098),.0019,welt,n=6)
        if k==2:
            m.rod((t*.169,.655,.301),(t*.169,.708,.31),.005,'alloy:a6a29a',n=7)
    if k==0:
        # Fluted wood behind the private reading light and a rolled leather desk pad.
        x=-s*.704
        for j in range(-8,9):
            m.form((x+j*.021,1.033,.336),(.016,.566,.026),'walnut',.007,.004,steps=1)
        m.box((x,1.328,.326),(.379,.006,.012),brass)
        m.box((x,1.319,.323),(.363,.005,.008),'opal')
        m.form((x,.682,-.346),(.36,.011,.409),'hide:865e43',.021,.004,up=True)
        for t in [-1,1]:
            m.rod((x+t*.168,.688,-.53),(x+t*.168,.688,-.161),.001,brass,n=5)
        # Trim the reverse of the partition, facing the next passenger.
        m.form((-s*.68,1.059,.449),(.405,.481,.015),'hide:ad9375',.029,.006)
        m.box((-s*.68,1.313,.449),(.402,.004,.008),brass)
        m.box((0,.867,.482),(.607,.003,.005),'opal')
    elif k==1:
        x=-s*.506
        m.form((x,1.261,.176),(.045,.023,.35),'walnut',.011,.005,up=True)
        m.form((x+s*.019,1.095,.178),(.015,.251,.292),'hide:785844',.005,.003)
        m.box((x+s*.029,1.19,.178),(.008,.006,.246),'opal')
        m.form((x+s*.032,1.119,.251),(.025,.064,.064),brass,.011,.004)
        m.rod((x+s*.037,1.115,.251),(x+s*.068,1.077,.225),.022,'alloy:605346',n=14)
        m.rod((x+s*.068,1.077,.225),(x+s*.069,1.075,.224),.017,'opal',n=14)
    else:
        m.form((0,.917,.344),(.019,.047,.009),'alloy:acaea9',.004,.002)
        m.box((0,.622,.299),(.342,.002,.002),welt)
        m.box((-.066,.659,.281),(.137,.005,.001),'426867')
    return m.data('Atelier '+str(k)+' '+str(s))

shared={}
for rec in doc['seats']:
    k=['First','Business','Economy'].index(rec['cabinClass'])
    if args.pilot and k:continue
    s=-1 if rec['camera'][0]<0 else 1
    parent=bpy.data.objects['Seat_'+rec['seatId']]
    if (k,s) not in shared:shared[k,s]=trim(k,s)
    child=bpy.data.objects.new('Finish_'+rec['seatId'],shared[k,s])
    parent.users_collection[0].objects.link(child)
    child.parent=parent
# The liner is a superellipse. Fit a continuous rolled reveal and a
# shallow sill to its existing lip, leaving the glazing and shade travel clear.
from math import sin,cos,copysign,tau
frame=Assembly()
for bay in doc['cabinDesign']['windows']:
    s,z=bay['side'],bay['station']
    def ring(x,w,h):
        def curve(v):return copysign(abs(v)**.84,v)
        return [(s*x,1.175+h*curve(sin(i*tau/80)),z+w*curve(cos(i*tau/80))) for i in range(80)]
    for a,b,finish in [
        ((2.338,.304,.360),(2.317,.286,.343),'c2ad94'),
        ((2.317,.286,.343),(2.317,.281,.337),'alloy:b99c76'),
        ((2.317,.281,.337),(2.329,.274,.330),'574b45')]:
        faces=[(i,(i+1)%80,80+(i+1)%80,80+i) for i in range(80)]
        frame.poly(ring(*a)+ring(*b),faces if s>0 else [f[::-1] for f in faces],finish,True)
    frame.form((s*2.333,.794,z),(.105,.026,.461),'cdbba4',.041,.009,up=True,steps=3)
    frame.form((s*2.345,1.498,z),(.067,.021,.118),'bca78c',.008,.004,up=True)
    frame.box((s*2.313,1.497,z),(.006,.005,.083),'alloy:846949')
bpy.context.scene.collection.objects.link(bpy.data.objects.new('AtelierWindowTrim',frame.data('Rolled lips and sills')))
revision='7.2.0-pilot' if args.pilot else '7.2.0'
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
