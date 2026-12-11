"""Open editable v5 sources, remodel in place and export verified-layout revision 5.1.

blender -b -P assets/tools/remodel_v51.py -- --stage <folder> [asset ...]
The stage holds blender/ and models/; published GLBs do not change during authoring.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
import author_scenes as studio
from studio_geometry import Mesh,material,rgb,web,bco
from upgrade_aircraft import adopt,band,cushion,cabin,exterior

ROOMS=['hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']
PLANES=['aircraft-exterior','aircraft-cabin-18','aircraft-cabin']
ROOT=studio.ROOT
TEX=studio.TEX
ORIGINALS=studio.BLEND
MANIFESTS=studio.GLB
GENERATED={'assetId','version','sourceBlend','exportGlb','authoringTool','exportedAt','license','sha256','bytes','triangleCount','textureBytes','bounds','requiredNodes','animations','materials'}

def wood_tone():
    return bpy.data.materials['Quarter-sawn timber']

def patinated_metals():
    return material('Burnished brass detail','a58252',.36,.55),material('Blackened steel','343a39',.43,.30)

def study_chair(i,d,theme):
    fabrics=['saddle','ocean','moss','flax']
    cloth=material('Tactile upholstery '+fabrics[theme],'d1c3ac',.91,texture=TEX/(fabrics[theme]+'-weave.jpg'))
    oak=wood_tone();brass,iron=patinated_metals()
    m=Mesh()
    cushion(m,0,.465,0,.311,.306,.064,cloth)
    for sx in [-1,1]:
        for sz in [-1,1]:
            a=(sx*.253,.013,sz*.249);b=(sx*.178,.428,sz*.181)
            m.rod(a,b,.021 if theme!=3 else .031,oak,.032 if theme!=3 else .043,9)
            m.rod(a,(a[0]*.993,.044,a[2]*.993),.021,brass,.022,9)
        m.rod((sx*.222,.425,-d*.179),(sx*.265,.909,-d*.243),.024,oak,.028,10)
        m.rod((sx*.212,.256,-.201),(sx*.212,.256,.201),.012,iron,n=7)
    # Bent timber back follows the spine and curves forward around the shoulders.
    rings=[]
    for j in range(17):
        a=j/16*2-1
        bx=a*.307;bz=-d*(.279-.133*a*a)
        rings.append([(bx,y,bz+d*dep) for y,dep in [(.737+.033*a*a,-.018),(.727+.033*a*a,.002),(.75+.033*a*a,.021),(.886+.026*a*a,.026),(.911+.026*a*a,0),(.904+.026*a*a,-.023)]])
    band(m,rings,oak if theme in [0,1,2] else cloth)
    cushion(m,0,.414,-.01,.29,.277,.026,oak)
    return adopt('CafeSeat_'+f'{i:02}',m)

def align_floor(mesh,theme,slug):
    # Retain the original floor face; replace only its finish and physical UVs.
    floor=material('Baked contact shadows on '+slug,'d4c7ad',.72,.035,texture=TEX/(slug+'-floor.jpg'))
    mesh.materials.append(floor);i=len(mesh.materials)-1
    width=23;depth=23 if theme==3 else 15.2
    uv=mesh.uv_layers.active
    for poly in mesh.polygons:
        if len(poly.vertices)!=4:continue
        points=[web(mesh.vertices[v].co) for v in poly.vertices]
        if all(abs(p[1])<.001 for p in points) and max(p[0] for p in points)-min(p[0] for p in points)>22.9:
            poly.material_index=i
            for loop,p in zip(poly.loop_indices,points):uv.data[loop].uv=(p[0]/width+.5,.5-p[2]/depth)

def photographic_view(mesh,theme):
    name=['hangang','gwangalli','paris'][theme]
    image=bpy.data.images.load(str(TEX/(name+'-window-view.jpg')),check_existing=True);image.pack()
    mat=bpy.data.materials['Painted horizon'];mat.name='Commissioned landscape study '+name
    mat.use_nodes=True;nodes=mat.node_tree.nodes;nodes.clear()
    out=nodes.new('ShaderNodeOutputMaterial');emit=nodes.new('ShaderNodeEmission');tex=nodes.new('ShaderNodeTexImage');tex.image=image
    mat.node_tree.links.new(tex.outputs['Color'],emit.inputs['Color'])
    mat.node_tree.links.new(emit.outputs[0],out.inputs['Surface'])
    for poly in mesh.polygons:
        if mesh.materials[poly.material_index]!=mat:continue
        for idx in poly.vertices:
            v=mesh.vertices[idx].co
            # K-style panorama ground / skyline sit close to the viewer's eye line.
            # Place the photographed bank, not the image midpoint, slightly
            # above a seated viewer so water remains visible over the sill.
            offset=[4.65,2.85,0][theme]
            v.z=(-23.9 if v.z<0 else 27.5)+offset
    return image.name

def saucer(m,x,y,z,theme,angle):
    ceramic=material(['Speckled porcelain','Sea-salt stoneware','Porcelaine celadon'][theme],['d6cbb7','efe4d1','bdc7af'][theme],.32)
    coffee=material('Espresso glaze','513d30',.23)
    m.rod((x,y,z),(x,y+.013,z),.112,ceramic,.124,22)
    m.rod((x,y+.014,z),(x,y+.105,z),.058,ceramic,.078,20)
    m.rod((x,y+.096,z),(x,y+.103,z),.068,coffee,n=20)
    pts=[(x+.079*math.cos(angle)+.029*math.cos(a)*math.cos(angle),y+.066+.034*math.sin(a),z+.079*math.sin(angle)+.029*math.cos(a)*math.sin(angle)) for a in [i*math.tau/12 for i in range(12)]]
    for a,b in zip(pts,pts[1:]+pts[:1]):m.rod(a,b,.010,ceramic,n=6)

def book(m,x,y,z,s=1):
    linen=material('Book linen binding','57625b',.88);pages=material('Deckle book edges','dbd2b4',.86)
    w=.29*s;d=.21*s;h=.036*s
    m.box((x,y+h/2,z),(w,h,d),linen)
    m.box((x+.002,y+h/2,z+.001),(w-.011,h*.71,d+.002),pages)
    m.box((x-w*.48,y+h/2,z),(.014,h+.001,d+.002),linen)

def cafe_details(m,doc,theme):
    wood=wood_tone();brass,iron=patinated_metals()
    paper=material('Paper lampshade','f3dfb8',.82,0,.10)
    for idx,c in enumerate(doc['colliders']):
        w=c['maxX']-c['minX'];d=c['maxZ']-c['minZ'];x=(c['maxX']+c['minX'])/2;z=(c['maxZ']+c['minZ'])/2
        if w<.65 or d>2.4:continue
        for side in ([-1,1] if w>3 else [1]):
            xx=x+side*(w*.32);saucer(m,xx,.814,z+.063,theme,idx*.78)
            if w>1.25:book(m,xx-side*.31,.815,z-.075)
        if theme==2:
            # Silk shade, articulated arm and brass pivots, atop each atelier desk.
            xx=x-.32;zz=z-.12
            m.rod((xx,.812,zz),(xx,.838,zz),.108,brass,n=18)
            m.rod((xx,.838,zz),(xx,1.09,zz),.014,brass,n=8)
            m.rod((xx,1.09,zz),(xx+.18,1.25,zz-.04),.013,brass,n=8)
            m.rod((xx+.18,1.20,zz-.04),(xx+.18,1.32,zz-.04),.098,paper,.05,16)
    for sx in [-1,1]:
        m.box((sx*11.365,.14,.09),(.067,.28,14.8),wood)
    if theme==0:
        for x in [-9.54,-6.39,-3.17,.01,3.17,6.35,9.53]:
            m.box((x,3.906,.08),(.19,.24,14.8),wood)
        m.box((0,.893,-7.36),(22.88,.079,.36),wood)
        m.box((0,.826,-7.358),(22.86,.045,.345),brass)
        for x in [-9.2,-5.8,-2.4,.99,4.4,7.8,10.8]:
            m.rod((x,.39,-7.35),(x,.83,-7.35),.024,brass,n=8)
    elif theme==1:
        # Pale coastal millwork and white horizontal boards on rear wall.
        for y in [1.38,1.58,1.78,1.98,2.18,2.38,2.58,2.78,2.98,3.18,3.38]:
            m.box((0,y,7.45),(22.7,.017,.026),paper)
        for x in [-10.5,-6.4,-2.3,1.8,5.9,10]:
            m.box((x,3.81,.12),(.12,.21,14.7),paper)
        for x in [-9,-5,-1,3,7]:
            m.box((x,.70,-7.39),(3.95,.046,.27),wood)
    else:
        for bay in range(5):
            cx=-9.18+bay*4.59
            for k in range(13):
                a=math.pi*k/13;b=math.pi*(k+1)/13
                for rad in [2.19,2.27]:
                    v=(cx+rad*math.cos(a),2.37+1.53*math.sin(a),-7.38)
                    w=(cx+rad*math.cos(b),2.37+1.53*math.sin(b),-7.38)
                    m.rod(v,w,.023,brass,n=7)
        for x in [-9.4,-4.7,0,4.7,9.4]:
            m.box((x,3.96,.05),(.24,.11,14.7),paper)
        m.box((0,.47,-7.34),(22.7,.064,.31),wood)

def artwork(m,x,y,z,index):
    """Framed architectural print with a varied arch, sun and ground engraving."""
    brass,ink=patinated_metals();paper=material('Cotton rag paper','ece2cf',.88)
    colors=['ae8160','84928d','a08874','858b99','989573','b18b85']
    pigment=material('Print mineral '+str(index%6),colors[index%6],.89)
    m.box((x,y,z),(.64,.65,.033),brass)
    m.box((x,y,z+.021),(.603,.615,.015),paper)
    for k in range(2):
        r=.122+k*.047
        pts=[(x+r*math.cos(a),y-.020+r*math.sin(a),z+.031) for a in [math.pi*i/16 for i in range(17)]]
        for a,b in zip(pts,pts[1:]):m.rod(a,b,.004,pigment,n=4)
        for sign in [-1,1]:m.rod((x+sign*r,y-.020,z+.031),(x+sign*r,y-.167,z+.031),.004,pigment,n=4)
    m.orb((x-.065,y+.111,z+.033),(.033,.033,.002),pigment,12,6)
    for k in range(4):m.box((x+.02,y-.202+k*.012,z+.03),(.28-k*.037,.003,.003),ink)

def louvre_details(doc):
    wood=wood_tone();brass,iron=patinated_metals()
    light=material('Gallery opal luminaires','ffe6b3',.33,0,.7)
    suede=material('Writing surface suede','58635a',.88,texture=TEX/'moss-weave.jpg')
    limestone=bpy.data.materials['Honed limestone']
    fixed=Mesh()
    for j,s in enumerate(doc['seats']):
        booth=bpy.data.objects[s['boothNode']];x,_,z=web(booth.location)
        for off in [-.72,.72]:
            for k in range(4):
                xx=x+off+k*.014
                fixed.rod((xx,.20,z-1.127),(xx,2.11,z-1.127),.009,brass if k==0 else limestone,n=5)
        artwork(fixed,x,1.60,z-1.053,j//5)
        for sx in [-.52,.52]:
            fixed.rod((x+sx,1.32,z-1.099),(x+sx,1.81,z-1.099),.039,brass,n=10)
            fixed.rod((x+sx,1.40,z-1.056),(x+sx,1.75,z-1.056),.025,light,n=10)
        # Editable desk keeps animation pivot and collapses its pad and pen with it.
        desk=Mesh();cushion(desk,0,0,.265,.539,.261,.033,wood)
        cushion(desk,0,.032,.277,.369,.174,.004,suede)
        desk.rod((.31,.046,.103),(.37,.046,.359),.008,brass,.005,7)
        adopt(s['deskNode'],desk)
        for side in [-1,1]:
            fixed.box((x+side*.78,1.15,z+1.243),(.042,2.24,.055),brass)
    for side in [-1,1]:
        for y in [.29,3.66]:
            fixed.box((side*11.39,y,0),(.067,.086,22.73),brass)
    for z in [-8.4,-2.4,3.8,9.3]:
        fixed.box((0,3.89,z),(22.80,.11,.16),brass)
        fixed.box((0,3.815,z),(22.77,.036,.09),light)
    fixed.finish('Gallery millwork framed prints and sconces')

def room(name,doc):
    theme=ROOMS.index(name)
    agg=bpy.data.objects['Gallery_stone_and_lighting' if theme==3 else 'Interior_and_landscape']
    align_floor(agg.data,theme,name)
    if theme<3:
        photographic_view(agg.data,theme)
        details=Mesh();cafe_details(details,doc,theme);details.finish('Architectural millwork and table settings')
    else:louvre_details(doc)
    # Link identical geometry within each facing, while retaining all original IDs.
    prototypes={}
    for i,s in enumerate(doc['seats'],1):
        direction=-1 if s['yaw']==0 else 1
        if direction not in prototypes:prototypes[direction]=study_chair(i,direction,theme)
        else:
            ob=bpy.data.objects[s['seatNode']];previous=ob.data;ob.data=prototypes[direction].data
            if not previous.users:bpy.data.meshes.remove(previous)
    for lamp in bpy.data.lights:
        if lamp.type=='AREA':
            lamp.energy*=.87 if theme==0 else 1.06
            lamp.color=[(1,.77,.60),(.83,.94,1),(1,.86,.69),(1,.88,.74)][theme]
    studio.area('Ambient daylight return',(-4.6,3.8,-5.1),(1,1.0,.5),[690,770,630,470][theme],5.2,[(1,.72,.49),(.79,.92,1),(1,.82,.61),(1,.87,.73)][theme])
    bpy.context.scene.cycles.samples=12
    bpy.context.scene.cycles.max_bounces=4

def build(name,stage,render=True):
    src=ORIGINALS/(name+'.blend')
    doc=json.loads((MANIFESTS/(name+'.json')).read_text(encoding='utf8'))
    if doc.get('visualRevision')=='5.1':raise ValueError('Input is already 5.1. Start with the baseline v5 source and manifest.')
    baseline=hashlib.sha256(src.read_bytes()).hexdigest()
    bpy.ops.wm.open_mainfile(filepath=str(src))
    bpy.context.preferences.filepaths.save_version=0
    for key in GENERATED:doc.pop(key,None)
    if name in ROOMS:room(name,doc)
    elif name=='aircraft-exterior':exterior()
    else:
        cabin(3 if name.endswith('-18') else 12,TEX)
        doc['seatedOnlyNodes']=['CabinClosed_Ceiling','CabinClosed_Bulkheads']
    bpy.context.scene['visualRevision']='5.1'
    # Record independent rendering revision without changing server seat IDs/layout.
    doc.update(visualRevision='5.1',baselineBlendSha256=baseline)
    studio.BLEND=stage/'blender';studio.GLB=stage/'models'
    studio.BLEND.mkdir(parents=True,exist_ok=True);studio.GLB.mkdir(parents=True,exist_ok=True)
    studio.export(name,doc if name in ROOMS else None,render and name in ROOMS)
    out=studio.GLB/(name+'.json')
    record=json.loads(out.read_text(encoding='utf8'))
    if name not in ROOMS:record.update(doc)
    out.write_bytes(json.dumps(record,indent=2,ensure_ascii=False).encode('utf8'))
    print('V51_ASSET_READY',name,flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--stage',type=Path,required=True)
    parser.add_argument('--geometry-only',action='store_true',help='Save Blender, GLB and manifest without rendering thumbnails.')
    parser.add_argument('assets',nargs='*',default=PLANES+ROOMS)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    for name in (args.assets or PLANES+ROOMS):build(name,args.stage.resolve(),not args.geometry_only)
