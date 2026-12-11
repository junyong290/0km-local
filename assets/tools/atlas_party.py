"""Run Blender in background with avatar-base.blend open. Writes a separate editable rig."""
import bpy,bmesh,sys,math,json,hashlib
from pathlib import Path
from mathutils import Vector,Matrix
from math import pi,sin,cos
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(Path(__file__).parent))
from cinematic_avatar import make_pose,bv,ease
rig=bpy.data.objects['Study_rig']
rig.animation_data_clear()
for a in list(bpy.data.actions):bpy.data.actions.remove(a)
bpy.data.objects.remove(bpy.data.objects['Avatar_body'],do_unlink=True)
bpy.context.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for b in rig.data.edit_bones:
    b.use_connect=False
    for attr in ['head','tail']:
        v=getattr(b,attr).copy()
        v.z=v.z*.76 if v.z<1 else .69+(v.z-.906)*.54
        setattr(b,attr,v)
# Use the actual sleeve seam and cuff as pivots. Scaling the inherited
# adult arm twice puts the shoulder near the hip and inverts seated sleeves.
for suffix,s in [('L',-1),('R',1)]:
    chain=[(s*.222,.994,0),(s*.267,.774,0),(s*.274,.674,-.022),(s*.274,.588,-.038)]
    for i,label in enumerate(('Arm','Forearm','Hand')):
        b=rig.data.edit_bones[label+suffix]
        b.head=bv(Vector(chain[i]));b.tail=bv(Vector(chain[i+1]))
bpy.ops.object.mode_set(mode='OBJECT')
rig.animation_data_create()
sc=bpy.context.scene;sc.render.fps=24;sc.frame_start=0
clips=[('Idle',None,'rest',48),('Walk',None,'walk',18),('Turn',None,'walk',20),('Align',None,'align',10)]
for typ,prefix in [('CHAIR',''),('TOILET_SEATED','Toilet'),('SQUAT','Squat')]:
    clips.extend([(prefix+('Down' if prefix=='Squat' else 'SitDown'),typ,'in',26),(prefix+'Study',typ,'rest',48),(prefix+('Up' if prefix=='Squat' else 'StandUp'),typ,'out',25)])
clips.extend([(n,'CHAIR','rest',48) for n in ['Read','Write','Type']])
for name,kind,mode,count in clips:
    action=bpy.data.actions.new(name);action.use_fake_user=True;rig.animation_data.action=action;prev={}
    for i in range(count+1):
        t=i/count;phase=2*pi*t
        v=ease(t) if mode=='in' else 1-ease(t) if mode=='out' else float(bool(kind))
        mats=make_pose(rig,kind,v,phase,mode=='walk',sin(pi*t)*.32 if mode=='align' else 0,name)
        for p in rig.pose.bones:
            local=mats[p.parent.name]@p.parent.bone.matrix_local.inverted()@p.bone.matrix_local if p.parent else p.bone.matrix_local
            loc,q,_=(local.inverted()@mats[p.name]).decompose()
            if p.name in prev:q.make_compatible(prev[p.name])
            prev[p.name]=q.copy();p.location=loc;p.rotation_mode='QUATERNION';p.rotation_quaternion=q
            for prop in ['location','rotation_quaternion']:p.keyframe_insert(data_path=prop,frame=i,group=p.name)
rig.animation_data.action=bpy.data.actions['Idle'];sc.frame_set(0)
palette=dict(Skin='ffcfaa',Hair='513238',Iris='42948d',Top='286b68',Pants='344457',Shoes='914f3c',Ink='282032',Milk='fff1ce',Gold='efac46',Pink='ef8b81',Snow='ffffff',Brick='b44039',Stripe='392731',Mane='9c4825',Light='ffd076',Leaf='80b49a',Bag='a76034',Glass='455c73')
mats={}
for key,h in palette.items():
    mat=bpy.data.materials.new('Atlas'+key);mat.diffuse_color=tuple((c/255)**2.2 for c in bytes.fromhex(h))+(1,);mat.roughness=.65;mats[key]=mat
    mat.use_nodes=True
    shader=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value=mat.diffuse_color
    shader.inputs['Roughness'].default_value=.64
parts={}
part='base';bone='Head'
def shape(rows,mat,weights=None):
    vs,fs,ws,ms=parts.setdefault(part,([],[],[],[]));start=len(vs);n=len(rows[0])
    for row in rows:
        for pt in row:
            vs.append(bv(Vector(pt)));ws.append(weights(pt) if weights else {bone:1})
    for j in range(len(rows)-1):
        for i in range(n):
            a=start+j*n+i;b=start+j*n+(i+1)%n
            fs.append((a,b,b+n,a+n));ms.append(mat)
    fs.extend([tuple(reversed(range(start,start+n))),tuple(range(len(vs)-n,len(vs)))]);ms.extend([mat,mat])
def ball(x,y,z,a,b,c,m,tilt=0,n=16,k=10,w=None):
    rows=[]
    for j in range(k+1):
        lat=(j/k-.5)*3.12;row=[]
        for i in range(n):
            u=a*cos(lat)*cos(i*2*pi/n);v=b*sin(lat)
            row.append((x+u*cos(tilt)-v*sin(tilt),y+u*sin(tilt)+v*cos(tilt),z+c*cos(lat)*sin(i*2*pi/n)))
        rows.append(row)
    shape(rows,m,w)
def tube(path,m,n=10,w=None):
    rows=[];side=None
    for i,(*pt,r) in enumerate(path):
        t=(Vector(path[min(i+1,len(path)-1)][:3])-Vector(path[max(0,i-1)][:3])).normalized()
        if side is None:side=t.orthogonal().normalized()
        side=(side-t*side.dot(t)).normalized();other=t.cross(side)
        rows.append([Vector(pt)+r*(cos(j*2*pi/n)*side+sin(j*2*pi/n)*other) for j in range(n)])
    shape(rows,m,w)
def ring(x,y,z,r,th,m,flat=False):
    pts=[]
    for i in range(33):
        a=i*pi/16;pts.append((x+r*cos(a),y+(0 if flat else r*sin(a)),z+(r*sin(a) if flat else 0),th))
    tube(pts,m,8)
def joint(up,down,h,span):
    def weights(pt):
        t=ease(max(0,min(1,(pt[1]-h)/span+.5)))
        return {up:t,down:1-t}
    return weights
# Common soft silhouette, continuous sleeve and trouser meshes weighted across joints.
bone='Hip';ball(0,.68,0,.212,.133,.148,'Pants')
bone='Spine';ball(0,.87,0,.247,.242,.164,'Top',w=joint('Spine','Hip',.8,.18))
ball(0,1.05,0,.122,.108,.117,'Skin')
for side in [-1,1]:
    ball(side*.069,1.001,-.128,.079,.036,.028,'Milk',side*.51)
    tube([(side*.162,.796,-.119,.007),(side*.109,.781,-.144,.007)],'Gold')
    ball(side*.14,.75,-.118,.053,.031,.012,'Top')
for y in [.79,.86,.93]:ball(0,y,-.164,.015,.015,.008,'Gold',n=8,k=6)
for s,suffix in [(-1,'L'),(1,'R')]:
    bone='Thigh'+suffix
    tube([(s*.127,.738,0,.092),(s*.137,.63,0,.117),(s*.137,.4,0,.096),(s*.137,.32,0,.088),(s*.137,.16,0,.078)],'Pants',16,joint(bone,'Shin'+suffix,.385,.16))
    bone='Foot'+suffix
    ball(s*.137,.107,-.056,.107,.099,.153,'Shoes')
    ball(s*.137,.044,-.067,.11,.035,.155,'Milk')
    ball(s*.137,.157,-.107,.085,.02,.021,'Gold')
    bone='Arm'+suffix
    tube([(s*.2,1.04,0,.055),(s*.224,.99,0,.095),(s*.253,.9,0,.091),(s*.267,.774,0,.075),(s*.274,.674,-.022,.072)],'Top',16,joint(bone,'Forearm'+suffix,.774,.12))
    bone='Forearm'+suffix;ball(s*.274,.684,-.022,.077,.036,.078,'Milk')
    bone='Hand'+suffix;ball(s*.274,.602,-.037,.066,.079,.063,'Skin')
    ball(s*.242,.619,-.083,.034,.044,.028,'Skin')
bone='Head'
ball(0,1.395,0,.388,.353,.333,'Skin',n=32,k=20)
for s in [-1,1]:
    ball(s*.226,1.32,-.267,.047,.022,.012,'Pink',s*.1)
    part='eyes'
    x=s*.146
    ball(x,1.395,-.309,.066,.093,.028,'Ink',-s*.07)
    ball(x,1.379,-.331,.049,.068,.015,'Iris')
    ball(x,1.401,-.343,.032,.049,.008,'Ink')
    ball(x-.018,1.429,-.352,.016,.018,.004,'Snow',n=10,k=7)
    ball(x+.021,1.354,-.345,.008,.008,.004,'Milk',n=8,k=5)
    ball(x,1.503,-.299,.066,.012,.013,'Stripe',s*.14)
    part='smileEyes';tube([(x-.05,1.37,-.322,.01),(x,1.4,-.34,.012),(x+.05,1.37,-.31,.01)],'Ink')
    part='human';ball(s*.368,1.353,0,.064,.079,.046,'Skin')
    ball(s*.39,1.35,-.034,.026,.041,.016,'Pink')
    part='cat';ball(s*.28,1.687,0,.118,.13,.074,'Skin')
    ball(s*.286,1.697,-.062,.072,.081,.023,'Pink')
    ball(s*.077,1.291,-.306,.115,.086,.052,'Milk')
    part='stripes'
    for j in range(3):
        tube([(s*.371,1.47-j*.073,-.07,.032),(s*.32,1.45-j*.066,-.188,.023),(s*.253,1.43-j*.056,-.26,.002)],'Stripe')
        ball(s*.19,1.48-j*.099,.272,.104,.028,.017,'Stripe',s*.34)
    part='lion'
    for i in range(7):
        a=(i+.25)*pi/7
        ball(s*.368*sin(a),1.405+.355*cos(a),.093,.157,.187,.16,'Mane',-s*a)
    part='base'
part='human';ball(0,1.32,-.332,.025,.021,.018,'Skin')
part='mouth';tube([(-.043,1.258,-.314,.006),(0,1.244,-.316,.008),(.043,1.258,-.314,.006)],'Ink')
part='cat';ball(0,1.328,-.36,.048,.034,.019,'Stripe')
for s in [-1,1]:tube([(0,1.309,-.36,.006),(s*.034,1.277,-.36,.007),(s*.069,1.285,-.362,.005)],'Ink')
part='stripes'
for x in [-.107,0,.107]:
    tube([(x,1.712,-.118,.036),(x*.9,1.648,-.223,.029),(x*.72,1.545+abs(x)*.26,-.303,.002)],'Stripe')
bone='Hip';part='cat';tube([(0,.7,.118,.043),(.18,.68,.324,.05),(.34,.78,.36,.046),(.39,.94,.3,.04)],'Skin')
ball(.39,.945,.3,.052,.073,.05,'Stripe')
bone='Head'
for style in ['crop','bob','braid']:
    part=style
    ball(0,1.5,.071,.414,.367,.355,'Hair',n=24,k=16)
    for s in [-1,1]:
        ball(s*.336,1.503,.006,.095,.224,.199,'Hair',s*.16)
        if style!='crop':ball(s*.317,1.359,.157,.121,.33,.202,'Hair',s*.13)
        if style=='braid':
            for j in range(4):ball(s*(.365+.017*(-1)**j),1.23-.081*j,-.03,.084-.008*j,.082,.074,'Hair',s*.42*(-1)**j)
            ball(s*.374,.936,-.028,.055,.033,.051,'Gold')
    for i in range(-3,4):
        x=i*.103;d=(.11 if style=='crop' else -.07) if i!=0 else .042
        tube([(x*.65,1.755,-.12,.081),(x*.8,1.701,-.234,.105),(x,1.616,-.293+.75*x*x,.09),(x+d*.52,1.55,-.333+.7*x*x,.052),(x+d,1.47+.05*(i%2),-.337+.75*x*x,.003)],'Hair',14)
    if style=='crop':
        part='tuft';tube([(0,1.788,0,.056),(.02,1.894,0,.033),(.112,1.914,0,.002)],'Hair')
    else:
        for i in range(5):ball(.307+.046*cos(i*2*pi/5),1.565+.046*sin(i*2*pi/5),-.284,.034,.034,.011,'Milk')
        ball(.307,1.565,-.299,.025,.025,.01,'Gold')

part='beret';ball(0,1.807,0,.414,.141,.365,'Brick',-.15);ball(-.037,1.953,0,.032,.045,.028,'Brick')
part='beanie';ball(0,1.78,.025,.41,.209,.38,'Top');ring(0,1.738,0,.375,.054,'Milk',True);ball(0,1.99,0,.083,.079,.083,'Milk')
part='roll';ball(0,1.885,0,.162,.153,.153,'Milk');ring(0,2.015,0,.054,.02,'Bag',True);tube([(.13,1.92,0,.041),(.21,1.87,0,.041),(.24,1.74,0,.041)],'Milk')
part='glasses'
for s in [-1,1]:ring(s*.156,1.393,-.368,.115,.011,'Ink')
tube([(-.042,1.404,-.37,.011),(.042,1.404,-.37,.011)],'Ink')
part='headset'
tube([(.434*cos(i*pi/20),1.4+.5*sin(i*pi/20),0,.031) for i in range(21)],'Glass')
for s in [-1,1]:
    ball(s*.424,1.406,0,.069,.143,.122,'Ink');ball(s*.47,1.406,0,.04,.11,.089,'Gold')
bone='Spine';part='scarf';ball(0,1.047,0,.29,.071,.223,'Brick');ball(.144,.926,-.152,.054,.159,.039,'Brick',.19)
part='pack';ball(0,.841,.191,.18,.204,.108,'Bag');ball(0,.9,.264,.17,.093,.054,'Light');ball(0,.844,.313,.019,.019,.009,'Gold')
part='badge';ball(-.122,.915,-.149,.035,.035,.009,'Gold')
part='coat';ball(0,.806,0,.263,.25,.18,'Top',w=joint('Spine','Hip',.8,.18))
for s in [-1,1]:ball(s*.093,.936,-.152,.04,.134,.026,'Milk',-s*.48)
part='hood';ball(0,1.012,.087,.264,.101,.162,'Top')
for s in [-1,1]:ball(s*.05,.945,-.152,.009,.068,.011,'Milk')
# A single skinned object per interchangeable part. Materials carry palette roles.
for name,(verts,faces,weights,colors) in parts.items():
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    obj=bpy.data.objects.new('Wear_'+name,mesh);sc.collection.objects.link(obj);obj.parent=rig;obj['part']=name
    keys=list(dict.fromkeys(colors))
    for k in keys:mesh.materials.append(mats[k])
    for f,m in zip(mesh.polygons,colors):f.material_index=keys.index(m);f.use_smooth=True
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(mesh);bm.free()
    groups={}
    for i,d in enumerate(weights):
        for k,w in d.items():
            if not w:continue
            if k not in groups:groups[k]=obj.vertex_groups.new(name=k)
            groups[k].add([i],w,'REPLACE')
    obj.modifiers.new('Study skeleton','ARMATURE').object=rig
# Editable capsule guide in a non-rendering collection.
bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=12,radius=.26,location=(0,0,.92))
guide=bpy.context.object;guide.name='Collision capsule · radius 0.26 m'
for v in guide.data.vertices:v.co.z+=.66 if v.co.z>0 else -.66
guide.display_type='WIRE';guide.hide_render=True;guide.hide_set(True)
out=root/'client/public/models';file=out/'atlas-party.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True)
for obj in sc.objects:
    if obj.get('part') and obj['part'] not in ['base','human','eyes','mouth','crop','badge']:obj.hide_set(True);obj.hide_render=True
sc.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/atlas-party.blend'),compress=True)
(out/'atlas-party.json').write_text(json.dumps(dict(license='Original 0km geometry and motion. Adapted from the project Study_rig. No external characters or motion clips.',parts=list(parts),clips=[c[0] for c in clips],strideMetres=1.12,sha256=hashlib.sha256(file.read_bytes()).hexdigest()),indent=2))
