"""Rebuild the four skinned flight companions on the existing animated Atlas rig.
Blender 5.2 -b --python crew.py -- <previous atlas-party.blend> <output folder>
Coordinates in this file follow the web world, forward is -Z.
"""
import bpy,bmesh,math,sys,json,hashlib
from pathlib import Path
from math import pi,sin,cos,sqrt,tau
from mathutils import Vector
src,out=[Path(v).resolve() for v in sys.argv[sys.argv.index('--')+1:]]
out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(src))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
sc=bpy.context.scene
rig=bpy.data.objects['Study_rig']
keep={'pack','badge','glasses','headset','scarf','hood','coat','beanie','roll','beret','braid'}
for o in list(sc.objects):
    if not o.name.startswith('Wear_'):continue
    if o.get('part') in keep:o.hide_set(False);o.hide_render=False
    else:bpy.data.objects.remove(o,do_unlink=True)
sc.frame_set(0)
parts={}
cream='fff0d7';ink='42281f';cobalt='29498e';gold='e6a649';milk='fff9ec'
def sp(n,e):return math.copysign(abs(n)**e,n)
def mesh(rows,m,w=None):
    vs,fs,weights,cols=parts.setdefault(part,([],[],[],[]))
    base=len(vs);n=len(rows[0])
    for row in rows:
        for p in row:
            x,y,z=p;vs.append((x,-z,y));weights.append(w(p) if w else {bone:1});cols.append(m)
    for j in range(len(rows)-1):
        for i in range(n):
            a=base+j*n+i;b=base+j*n+(i+1)%n
            fs.append((a,b,b+n,a+n))
    fs.extend([tuple(reversed(range(base,base+n))),tuple(range(len(vs)-n,len(vs)))])
def oval(x,y,z,a,b,c,m,tilt=0,e=1,n=14,k=9,w=None,bend=0):
    rows=[]
    for j in range(k+1):
        t=(j/k-.5)*3.13;v=sp(sin(t),e);r=sp(cos(t),e);row=[]
        for i in range(n):
            u=a*r*sp(cos(tau*i/n),e);d=c*r*sp(sin(tau*i/n),e)
            row.append((x+u*cos(tilt)-b*v*sin(tilt)+bend*v*v,y+u*sin(tilt)+b*v*cos(tilt),z+d))
        rows.append(row)
    mesh(rows,m,w)
def cord(path,m,n=8,w=None):
    side=None;rows=[]
    for i,(*pt,r) in enumerate(path):
        t=(Vector(path[min(i+1,len(path)-1)][:3])-Vector(path[max(0,i-1)][:3])).normalized()
        if side is None:side=t.orthogonal()
        side=(side-t*side.dot(t)).normalized();other=t.cross(side)
        rows.append([Vector(pt)+r*(cos(tau*j/n)*side+sin(tau*j/n)*other) for j in range(n)])
    mesh(rows,m,w)
def joint(a,b,h,span):
    def weights(p):
        t=max(0,min(1,(p[1]-h)/span+.5));t=t*t*(3-2*t)
        return {a:t,b:1-t}
    return weights
def arc(x,y,z,r,h,m,t):
    cord([(x+r*u,y+h*u*u,z+.005*u*u,t*(1-.27*abs(u))) for u in [i/5 for i in range(-5,6)]],m)
# Shared articulated jacket, cuff, cargo shorts and shoes. Toe and heel rotate
# together; sleeve stripes carry the same two joint weights as the cloth.
part='base';bone='Hip'
oval(0,.67,0,.208,.121,.144,'Pants',e=.75)
bone='Spine'
oval(0,.861,0,.232,.193,.158,'Top',e=.71,n=20,w=joint('Spine','Hip',.79,.14))
oval(0,.725,0,.224,.036,.158,'Top',e=.55)
oval(0,1.048,0,.148,.056,.148,'Top',e=.68)
oval(0,.867,-.159,.011,.168,.009,cream,e=.5)
oval(0,1.008,-.173,.026,.038,.012,gold,e=.45)
oval(0,1,-.186,.011,.009,.003,ink,e=.5,n=8,k=4)
for j in range(12):oval(0,.75+j*.019,-.169,.013,.003,.002,gold,e=.5,n=6,k=4)
for s,l in [(-1,'L'),(1,'R')]:
    part='base';bone='Spine'
    cord([(s*.11,.85,-.15,.012),(s*.171,.785,-.132,.011)],'Top')
    bone='Thigh'+l
    oval(s*.122,.548,0,.118,.157,.128,'Pants',e=.56)
    oval(s*.122,.424,0,.12,.029,.13,'Pants',e=.55)
    oval(s*.194,.54,-.106,.049,.051,.023,'Pants',e=.48)
    oval(s*.194,.566,-.127,.05,.016,.009,'Pants',e=.48)
    oval(s*.127,.332,0,.081,.139,.083,'Skin',w=joint(bone,'Shin'+l,.38,.12))
    bone='Shin'+l
    oval(s*.128,.223,0,.084,.071,.085,cream,e=.6)
    bone='Foot'+l
    oval(s*.128,.109,-.054,.115,.101,.159,'Shoes',e=.68,n=18)
    oval(s*.128,.038,-.056,.119,.034,.165,'d09958',e=.49,n=18)
    oval(s*.128,.071,-.056,.12,.015,.164,cream,e=.55,n=18)
    for j in range(3):
        y=.19+j*.008;z=-.18+j*.028
        cord([(s*.128+u*.07,y-.025*u*u,z+.016*u*u,.009) for u in [-1,-.5,0,.5,1]],cream)
    bone='Arm'+l;w=joint(bone,'Forearm'+l,.774,.14)
    oval(s*.19,.957,0,.097,.079,.089,'Top',-s*.42)
    cord([(s*.189,1.013,0,.047),(s*.217,.984,0,.083),(s*.245,.929,0,.093),(s*.264,.83,0,.094),(s*.271,.742,-.01,.091),(s*.274,.697,-.018,.067)],'Top',16,w)
    part='sport'
    for d in [-.026,.002]:
        cord([(s*.231,1.02,d,.009),(s*.284,.98,d,.012),(s*.33,.919,d,.012),(s*.354,.826,d,.012),(s*.359,.741,d-.013,.01)],cream,8,w)
    part='base';bone='Forearm'+l
    oval(s*.274,.693,-.018,.082,.039,.081,'Top',e=.6)
    bone='Hand'+l
    part='hands'
    oval(s*.274,.606,-.035,.062,.08,.062,'Skin')
    oval(s*.238,.623,-.079,.029,.046,.026,'Skin',-s*.28)
    for i in range(3):oval(s*(.249+i*.026),.567,-.06,.019,.036,.027,'Skin',n=9,k=6)
    part='hooves'
    oval(s*.274,.615,-.035,.064,.076,.067,ink)
    oval(s*.24,.606,-.08,.031,.046,.034,ink,-s*.31)
    part='wool';bone='Arm'+l
    for i in range(4):oval(s*(.217+i*.017),.984-i*.071,-.007,.105,.099,.104,cream,w=w)
    bone='Forearm'+l;oval(s*.274,.699,-.019,.098,.082,.101,cream)
    bone='Thigh'+l;oval(s*.125,.5,0,.135,.124,.144,cream,e=.8)
    part='field';bone='Spine'
    oval(s*.14,.83,-.133,.057,.052,.023,'Top',e=.47)
    oval(s*.14,.856,-.155,.057,.018,.01,'Top',e=.5)
    oval(s*.14,.854,-.166,.009,.009,.004,cream,n=10,k=6)
    for y in [.764,.873,.982]:oval(s*.052,y,-.16,.016,.016,.009,cream,n=10,k=6)
# Faces are convex solids with a curved upper eyelid. Eye whites and irises
# terminate on the same lid line, so the expression holds in profile.
def gaze(prefix,x,y,z,r,tilt):
    global part
    for s in [-1,1]:
        def patch(rad,dx,depth,color):
            rows=[]
            for i in range(15):
                u=(i/14*2-1)*.998
                a=dx+u*rad
                top=tilt*a+.15*r
                low=top-sqrt(1-u*u)*rad*.97
                row=[]
                for j in range(12):
                    t=j*tau/12;v=cos(t)
                    row.append((s*(x+a),y+low+(top-low)*(.5+.5*v),z+s*0+.37*a+1.35*a*a+depth+.014*sqrt(1-u*u)*sin(t)))
                rows.append(row)
            mesh(rows,color)
        part=prefix+'Eyes'
        patch(r,0,0,milk);patch(.55*r,-.14*r,-.012,'Iris')
        cord([(s*(x+a),y+.15*r+tilt*a,z+.37*a+1.35*a*a-.016,.0045) for a in [-r,-r*.5,0,r*.5,r]],ink)
        part=prefix+'Smile';arc(s*x,y-.02,z-.015,r*.76,-.023,ink,.006)
# Human heads, swept fringe, caramel hair, moulded wraparound goggles.
bone='Head';part='human'
oval(0,1.357,-.022,.352,.296,.314,'Skin',e=.86,n=36,k=24)
oval(0,1.24,-.331,.021,.015,.015,'Skin')
arc(0,1.183,-.306,.041,.019,ink,.005)
for s in [-1,1]:
    oval(s*.348,1.288,-.025,.094,.103,.076,'Skin',n=18)
    oval(s*.371,1.29,-.091,.041,.043,.014,'e19568')
    cord([(s*.042,1.35,-.337,.005),(s*.089,1.38,-.332,.004)],ink)
gaze('human',.124,1.322,-.333,.093,.31)
part='patch';oval(-.18,1.217,-.281,.053,.019,.012,cream,-.39,.45)
def freckles(y,z):
    for s in [-1,1]:
        for a,b in [(0,0),(.021,.013),(.014,-.013)]:
            oval(s*(.179+a),y+b,z+.67*a,.007,.008,.006,'a4542b',n=8,k=5)
part='freckles';freckles(1.238,-.298)
part='fringe'
oval(0,1.463,.073,.39,.357,.344,'Hair',n=32,k=20)
for s in [-1,1]:
    oval(s*.32,1.484,-.085,.073,.174,.139,'Hair',s*.22)
for x,y,a in [(-.255,1.491,-.48),(-.087,1.516,-.86),(.115,1.503,-.72),(.258,1.485,-.46)]:
    oval(x,y,-.296+.98*x*x,.092,.157,.09,'Hair',a,n=20,k=12)
part='short'
for i in range(-2,3):oval(i*.116,1.345,.263-.019*i*i,.117,.19,.102,'Hair',i*.17)
oval(-.2,1.811,.043,.074,.115,.068,'Hair',.56)
oval(-.303,1.758,.04,.07,.049,.054,'Hair',.28)
part='bob'
for i in range(-3,4):
    oval(i*.105,1.348,.265-.023*i*i,.126,.277,.143,'Hair',i*.025,n=18,bend=i*.018)
for s in [-1,1]:oval(s*.336,1.193,.073,.119,.119,.157,'Hair',s*.43,bend=s*.061)
cord([(-.15,1.733,.041,.062),(-.216,1.824,.041,.065),(-.221,1.886,.041,.043),(-.192,1.952,.041,.004)],'Hair',14)
part='goggles'
for y,r in [(1.604,.035),(1.641,.02)]:
    cord([(.387*cos(a),y-.042*sin(a),.035+.365*sin(a),r) for a in [i*tau/48 for i in range(49)]],cobalt,10)
def lens(u,v):
    x=.338*u
    lo=1.613-.057*u*u+.062*math.exp(-u*u*28)
    return (x,lo+v*(1.794-.121*u*u-lo),-.376+.196*u*u+.105*v*v)
mesh([[lens(t,h) for h in [0,.25,.5,.75,1]]+[(x,y,z+.012) for x,y,z in
    [lens(t,h) for h in [1,.75,.5,.25,0]]] for t in [i/16 for i in range(-16,17)]],'Lens')
for h in [0,1]:cord([(*lens(i/16,h),.013) for i in range(-16,17)],cobalt)
for s in [-1,1]:
    oval(s*.338,1.614,-.175,.025,.072,.026,cobalt,e=.48)
    cord([(*lens(s*(.64-.14*v),v),.004) for v in [.16,.35,.55,.78]],'b6cce0')
# The giraffe's spots follow the neck and skull surfaces, including the back.
part='giraffe';bone='Head'
cord([(0,1,0,.116),(0,1.17,0,.102),(0,1.48,0,.085),(0,1.66,0,.099)],'Skin',24)
oval(0,1.724,0,.226,.214,.205,'Skin',n=28,k=18)
oval(0,1.603,-.191,.141,.095,.134,'ffe1ac',e=.85,n=22)
for s in [-1,1]:
    oval(s*.044,1.623,-.322,.011,.021,.006,ink)
    oval(s*.29,1.785,0,.134,.074,.048,'Skin',s*.21,n=20)
    oval(s*.29,1.785,-.029,.109,.047,.024,'ffde9b',s*.21)
    cord([(s*.089,1.88,0,.038),(s*.113,2.018,0,.029)],'Skin',12)
    oval(s*.113,2.023,0,.048,.051,.048,'99522b')
    arc(s*.105,1.816,-.162,.031,-.013,'99451b',.009)
def marking(surface,r):
    rows=[]
    for t in [-.999,-.8,-.45,0,.45,.8,.999]:
        rows.append([surface(t*r,sqrt(1-t*t)*r*cos(a),.001+.0027*sqrt(1-t*t)*sin(a))
                     for a in [j*tau/16 for j in range(16)]])
    mesh(rows,'b76120')
for y,u,r in [(1.14,-1.4,.05),(1.29,-.4,.043),(1.43,-2.35,.046),(1.31,1.4,.052),(1.15,2.8,.041),(1.51,.4,.036),(1.29,-2.93,.039),(1.47,2.04,.037)]:
    def neck(v,w,h):
        Y=y+v
        radius=(.102+(1.17-Y)*.014/.17 if Y<1.17 else
            .102-(Y-1.17)*.017/.31 if Y<1.48 else .085+(Y-1.48)*.014/.18)+h
        return radius*cos(u+w/.1),Y,radius*sin(u+w/.1)
    marking(neck,r)
for x,y,z,r in [(0,1.89,-.116,.058),(.199,1.69,.075,.052),(-.196,1.7,.08,.058),(.072,1.73,.184,.063),(-.113,1.84,.128,.042),(-.192,1.64,-.063,.04),(.19,1.64,-.065,.04)]:
    normal=Vector((x/.226,(y-1.724)/.214,z/.205)).normalized()
    tangent=normal.orthogonal().normalized();bitangent=normal.cross(tangent)
    def scalp(v,w,h):
        d=(normal+(v*tangent+w*bitangent)/.211).normalized()
        return (.226+h)*d.x,1.724+(.214+h)*d.y,(.205+h)*d.z
    marking(scalp,r)
bone='Hip';cord([(0,.632,.13,.019),(.04,.538,.155,.017),(.098,.457,.157,.014)],'Skin')
oval(.098,.443,.16,.035,.059,.032,'94491f',-.4)
bone='Head';gaze('giraffe',.097,1.743,-.19,.071,0)
part='wool'
oval(0,1.392,-.08,.307,.284,.25,'Skin',e=.87,n=30,k=18)
for j in range(13):
    a=tau*j/13
    oval(.304*cos(a),1.419+.303*sin(a),-.076,.125,.122,.123,cream,n=16)
for lat,n in [(.25,11),(.79,8),(1.27,4)]:
    for j in range(n):
        a=tau*(j+.37*lat)/n
        oval(.306*cos(lat)*cos(a),1.427+.316*cos(lat)*sin(a),.304*sin(lat),.142,.143,.14,cream)
for s in [-1,1]:
    oval(s*.347,1.382,-.137,.167,.067,.071,'Skin',-s*.49,n=20)
    oval(s*.37,1.372,-.189,.102,.036,.024,'c79670',-s*.49)
    oval(s*.111,1.625,-.235,.14,.134,.12,cream,n=20)
    for a,b in [(0,0),(.021,.013),(.016,-.015)]:
        oval(s*(.165+a),1.33+b,-.298+.56*a,.007,.008,.006,'874420',n=8,k=5)
oval(0,1.356,-.328,.022,.014,.014,'Skin')
arc(0,1.302,-.324,.039,.019,ink,.005)
gaze('wool',.114,1.424,-.32,.079,.015)
# One vertex-colour material for fixed details within each part, with separate
# dye slots only where the wardrobe needs them. Contact shading stays static.
colors=dict(Skin='ffcb98',Top='3155ab',Hair='854326',Iris='49291c',Pants='b55727',Shoes='ffe4bf',Lens='65689c',Detail='ffffff')
def linear(h):return tuple(((c/255+.055)/1.055)**2.4 for c in bytes.fromhex(h))
mats={}
for key,h in colors.items():
    m=bpy.data.materials.new('Crew'+key);m.use_nodes=True
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value=(*linear(h),1)
    bs.inputs['Roughness'].default_value=.19 if key=='Lens' else .46
    if key=='Detail':
        node=m.node_tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Pigment'
        m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
    mats[key]=m
for name,(vs,fs,ws,cs) in parts.items():
    me=bpy.data.meshes.new(name);me.from_pydata(vs,[],fs);me.update()
    o=bpy.data.objects.new('Wear_'+name,me);sc.collection.objects.link(o);o.parent=rig;o['part']=name
    bm=bmesh.new();bm.from_mesh(me);bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(me);bm.free()
    roles=[c if c in colors else 'Detail' for c in cs]
    keys=sorted(set(roles))
    for k in keys:me.materials.append(mats[k])
    for f in me.polygons:f.use_smooth=True;f.material_index=keys.index(roles[f.vertices[0]])
    attr=me.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
    for i,c in enumerate(cs):attr.data[i].color=(*linear('ffffff' if c in colors else c),1)
    groups={}
    for i,d in enumerate(ws):
        for k,w in d.items():
            if w<=0:continue
            if k not in groups:groups[k]=o.vertex_groups.new(name=k)
            groups[k].add([i],w,'REPLACE')
    o.modifiers.new('Atlas joints','ARMATURE').object=rig
sys.path.insert(0,str(Path(__file__).resolve().parent))
from pack_crew import compact
f=out/'atlas-party.glb'
bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True,export_vertex_color='ACTIVE')
compact(f)
for o in sc.objects:
    if o.get('part'):
        hidden=o['part'] not in ['base','hands','sport','human','fringe','short','patch','goggles','humanEyes']
        o.hide_set(hidden);o.hide_render=hidden
sc['collectionVersion']='7.6'
bpy.ops.wm.save_as_mainfile(filepath=str(out/'atlas-party.blend'),compress=True)
meta=json.loads(src.with_suffix('.json').read_text(encoding='utf8'))
meta.update(parts=sorted([o['part'] for o in sc.objects if o.get('part')]),sha256=hashlib.sha256(f.read_bytes()).hexdigest(),version='7.6',presets=['giraffe','boy','girl','sheep'])
(out/'atlas-party.json').write_text(json.dumps(meta,indent=2)+'\n')
