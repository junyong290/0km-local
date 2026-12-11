"""Blender authoring and real glTF export. Run with -b -P ... -- [slug ...]."""
from pathlib import Path
import sys,math,random,json,hashlib,struct
from datetime import datetime,timezone
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from studio_geometry import Mesh,empty,camera,web,bco,material

ROOT=Path(__file__).resolve().parents[2]
BLEND=ROOT/'assets/blender'
GLB=ROOT/'client/public/models'
TEX=ROOT/'assets/textures'
for folder in [BLEND,GLB]:
    folder.mkdir(parents=True,exist_ok=True)
SCENES=['hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']

def initialise(theme):
    global wood,stone,brass,iron,cream,light,accent,leaf,leaf2,paper
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    random.seed(75)
    wood=material('Quarter-sawn timber','ad8963',texture=TEX/('oak.jpg' if theme==1 else 'teak.jpg'))
    stone=material('Honed limestone','e2d5ca',texture=TEX/('ivory-marble.jpg' if theme==3 else 'travertine.jpg'))
    brass=material('Satin brass','ad8555',.34,.62)
    iron=material('Patinated graphite','403b3a',.47,.3)
    cream=material('Limewash','e9d6bc')
    light=material('Warm opal glass','ffdfa5',.38,0,.9)
    accent=material('Seat upholstery',['a16443','6c8c91','788676','4a5b55'][theme])
    leaf=material('Olive leaf','64724b')
    leaf2=material('Young olive leaf','899769')
    paper=material('Ivory paper','eddfbf')
    s=bpy.context.scene
    s.world=bpy.data.worlds.new('Soft daylight')
    s.world.use_nodes=True
    s.world.node_tree.nodes['Background'].inputs[0].default_value=(.67,.71,.8,1)
    s.world.node_tree.nodes['Background'].inputs[1].default_value=.75
    s.render.engine='CYCLES'
    s.cycles.samples=8
    s.cycles.use_denoising=True
    s.cycles.max_bounces=3
    s.unit_settings.system='METRIC'

def area(name,p,target,power,size,color):
    l=bpy.data.lights.new(name,'AREA')
    l.energy=power
    l.shape='DISK'
    l.size=size
    l.color=color
    o=bpy.data.objects.new(name,l)
    bpy.context.collection.objects.link(o)
    o.location=bco(p)
    o.rotation_euler=(Vector(bco(target))-o.location).to_track_quat('-Z','Y').to_euler()

def tag_collider(doc,x,z,w,d):
    lo,hi=x-w/2,x+w/2
    back,front=z-d/2,z+d/2
    name='Collider_'+str(len(doc['colliders'])+1).zfill(3)
    ob=empty(name,(x,0,z),dict(width=w,depth=d))
    doc['colliders'].append(dict(node=name,minX=round(lo,4),maxX=round(hi,4),minZ=round(back,4),maxZ=round(front,4)))

def navigation_surface(doc):
    """Tessellate the exact axis-aligned walkable set, preserving obstacle holes."""
    nav=bpy.data.objects.get('NavMesh')
    if nav:bpy.data.objects.remove(nav,do_unlink=True)
    w=doc['walkBounds']
    xs={w['minX'],w['maxX']};zs={w['minZ'],w['maxZ']}
    obstacles=[]
    for c in doc['colliders']:
        # Read dimensions and centers from the editable collider objects.
        ob=bpy.data.objects[c['node']]
        x,_,z=web(ob.location)
        a=x-ob['width']/2;b=x+ob['width']/2
        c0=z-ob['depth']/2;d=z+ob['depth']/2
        c.update(minX=round(a,4),maxX=round(b,4),minZ=round(c0,4),maxZ=round(d,4))
        clipped=(max(w['minX'],a-.18),min(w['maxX'],b+.18),max(w['minZ'],c0-.18),min(w['maxZ'],d+.18))
        if clipped[0]<clipped[1] and clipped[2]<clipped[3]:
            obstacles.append(clipped);xs.update(clipped[:2]);zs.update(clipped[2:])
    xs=sorted(xs);zs=sorted(zs)
    vs=[];faces=[];lookup={}
    def idx(x,z):
        key=(x,z)
        if key not in lookup:lookup[key]=len(vs);vs.append(bco((x,0,z)))
        return lookup[key]
    for a,b in zip(xs,xs[1:]):
        for c,d in zip(zs,zs[1:]):
            if b-a<.00001 or d-c<.00001:continue
            mx=(a+b)/2;mz=(c+d)/2
            if any(x0<mx<x1 and z0<mz<z1 for x0,x1,z0,z1 in obstacles):continue
            corners=[idx(a,c),idx(a,d),idx(b,d),idx(b,c)]
            faces.extend([(corners[0],corners[1],corners[2]),(corners[0],corners[2],corners[3])])
    mesh=bpy.data.meshes.new('Walkable_surface');mesh.from_pydata(vs,[],faces);mesh.update()
    ob=bpy.data.objects.new('NavMesh',mesh);bpy.context.collection.objects.link(ob)
    ob.hide_render=True;ob.display_type='WIRE';ob['role']='NAVIGATION_ONLY';ob['margin']=.18
    doc['navMeshNode']='NavMesh';doc['navMeshTriangles']=len(faces);doc['navigationClearance']=.18

def plant(m,x,z,h):
    m.rod((x,.03,z),(x,.55,z),.22,stone,.32,18)
    m.rod((x,.51,z),(x,h*.82,z),.039,wood,.024)
    for j in range(24):
        a=j*2.4
        k=j/24
        r=(.26+.43*math.sin(k*math.pi))*h/2
        ep=(x+r*math.cos(a),h*(.47+.51*k),z+r*math.sin(a))
        m.rod((x,ep[1]-.28,z),ep,.016,wood,.008,5)
        for i in range(5):
            t=i*.92+a
            m.orb((ep[0]+.12*math.cos(t),ep[1]+i*.035,ep[2]+.12*math.sin(t)),(.13,.045,.088),leaf2 if i%3==0 else leaf,7,3)

def chair(i,x,z,d,doc,booth=False):
    idx=f'{i:02}'; sid=f'seat_{i:03}'
    props={'seatId':sid}
    m=Mesh()
    if booth:
        m.orb((0,.22,0),(.25,.24,.29),cream)
        m.orb((0,.4,0),(.34,.19,.39),cream,18)
        m.rod((0,.51,0),(0,.55,0),.3,accent,.3,24)
        m.box((0,.63,-d*.36),(.46,.46,.2),cream)
    else:
        m.orb((0,.475,0),(.325,.075,.31),accent,18,7)
        for a in [-1,1]:
            for b in [-1,1]:
                m.rod((a*.27,.025,b*.25),(a*.19,.46,b*.17),.024,wood,.035)
        for a in [-1,1]:
            m.rod((a*.23,.44,-d*.17),(a*.255,.9,-d*.26),.028,wood)
        m.orb((0,.835,-d*.24),(.31,.12,.046),wood,16,6)
    ob=m.finish('CafeSeat_'+idx,(x,0,z),props)
    target=(x,1.04,z+4.6*d) if not booth else (x,1.04,z+1.1*d)
    inter=(x,0,z-(.89 if not booth else 1.7)*d)
    sit=(x,.52,z)
    eye=(x,1.21,z-.015*d)
    if not booth:
        tag_collider(doc,x,z,.58,.56)
    for prefix,p in [('SitAnchor_',sit),('InteractAnchor_',inter),('LookTarget_',target)]:
        empty(prefix+idx,p,props)
    cam=camera('StudyCamera_'+idx,eye,target,29)
    cam['seatId']=sid
    spawn=doc['spawn']; aisle=-10.6 if not booth else -10.9
    path=[spawn,[aisle,0,spawn[2]],[aisle,0,inter[2]],list(inter)]
    rec=dict(seatId=sid,seatNode=ob.name,sitAnchor='SitAnchor_'+idx,interactAnchor='InteractAnchor_'+idx,
             studyCamera=cam.name,lookTarget='LookTarget_'+idx,exitAnchor='InteractAnchor_'+idx,
             yaw=0 if d==-1 else math.pi,approachPath=path,enabled=True)
    doc['seats'].append(rec)
    return rec

def table(m,doc,x,z,width,depth,round_top=False):
    if round_top:
        m.rod((x,.74,z),(x,.8,z),width/2,wood,n=32)
        m.rod((x,.06,z),(x,.74,z),.075,brass)
        m.rod((x,.015,z),(x,.06,z),.3,iron,.24,18)
    else:
        m.box((x,.765,z),(width,.09,depth),wood)
        for lx in [x-width*.38,x+width*.38]:
            for lz in [z-depth*.32,z+depth*.32]:
                m.rod((lx,.04,lz),(lx,.72,lz),.035,iron)
    tag_collider(doc,x,z,width,depth)
    # A study lamp with a weighted base, slim neck and warm shade.
    lx=x+.14
    m.rod((lx,.813,z),(lx,.84,z),.12,brass)
    m.rod((lx,.84,z),(lx,1.21,z),.013,brass)
    m.rod((lx,1.16,z),(lx,1.3,z),.14,cream,.068,18)
    m.rod((lx,1.15,z),(lx,1.16,z),.13,light)
    m.box((x-.31,.825,z+.028),(.26,.028,.19),paper)

def horizon(m,theme):
    name=['hangang-horizon','gwangalli-horizon','paris-horizon'][theme]
    mat=material('Painted horizon','ffffff',glow=.72,texture=TEX/(name+'.jpg'))
    # Front panorama extends past side windows. Its horizon sits at seated eye height.
    m.poly([(-85,-17,-41),(85,-17,-41),(85,36,-41),(-85,36,-41)],[(0,1,2,3)],mat,uv=[[(0,0),(1,0),(1,1),(0,1)]])
    if theme==2:
        tx,tz=4.8,-24
        steel=material('Tower bronze','665347',.72)
        levels=[(-1.4,2.1),(2.3,1.03),(4.2,.79),(6.5,.41),(9.6,.1)]
        for (bottom,a),(top,b) in zip(levels,levels[1:]):
            for sx in [-1,1]:
                for sz in [-1,1]:
                    p=(tx+sx*a,bottom,tz+sz*a)
                    q=(tx+sx*b,top,tz+sz*b)
                    m.rod(p,q,max(.044,a*.056),steel,max(.023,b*.055),8)
                    if a>.14:
                        for axis in (0,2):
                            end=list(q); end[axis]=(2*tx if axis==0 else 2*tz)-end[axis]
                            m.rod(p,end,.027,steel,n=5)
            if bottom>0:
                m.box((tx,bottom,tz),(a*2.42,.13,a*2.42),steel)
        m.rod((tx,9.6,tz),(tx,10.5,tz),.055,steel,.009,8)

def cafe(theme,doc):
    m=Mesh()
    m.box((0,-.11,0),(23,.22,15.2),stone)
    for n in range(-10,12,2):
        m.box((n,.002,0),(.011,.003,15),wood)
    m.box((0,4.2,0),(23,.2,15.2),cream)
    m.box((0,.19,-7.52),(23,.38,.22),stone)
    m.box((0,3.99,-7.55),(23,.25,.2),wood)
    if theme==2:
        # Five tall French arches, with a separate wrought-iron terrace beyond.
        for bay in range(5):
            center=-9.18+bay*4.59
            for j in range(21):
                a=math.pi*j/21;b=math.pi*(j+1)/21
                va=(center+2.16*math.cos(a),2.37+1.5*math.sin(a),-7.51)
                vb=(center+2.16*math.cos(b),2.37+1.5*math.sin(b),-7.51)
                m.poly([va,vb,(vb[0],4.07,-7.51),(va[0],4.07,-7.51)],[(0,1,2,3)],cream)
                m.rod(va,vb,.036,wood,n=8)
            for sign in [-1,1]:
                px=center+sign*2.22
                m.box((px,1.34,-7.48),(.135,2.65,.2),stone)
                m.box((px,2.35,-7.44),(.21,.1,.25),cream)
            m.box((center,2.1,-7.55),(.042,3.6,.09),wood)
        m.box((0,.07,-8.58),(23,.14,1.94),stone)
        for y in [.45,.98]:
            m.rod((-11.35,y,-9.39),(11.35,y,-9.39),.025,iron)
        for j in range(61):
            x=-11.28+j*.376
            m.rod((x,.12,-9.39),(x,.98,-9.39),.014,iron)
            if j%3==0:
                m.orb((x,.72,-9.39),(.04,.07,.035),iron,8,5)
    else:
        for x in ([-11,-6,-1,4,9,11.4] if theme==1 else [-11,-8,-5,-2,1,4,7,10,11.4]):
            m.box((x,2.1,-7.55),(.075,3.76,.11),iron)
        if theme==1:
            m.box((0,3.42,-7.55),(22.8,.048,.1),brass)
    m.box((0,2.08,7.55),(23,4.16,.16),cream)
    for xside in [-11.48,11.48]:
        m.box((xside,2.07,0),(.16,4.14,15),cream)
        m.box((xside+(.12 if xside<0 else -.12),.58,0),(.15,1.1,15),wood)
    # Millwork, display shelving and individual book spines at the back.
    for x in [-7,-3,1,5,8.7]:
        m.box((x,.48,7.14),(2.6,.91,.59),wood)
        for y in [1.28,1.92,2.55]:
            m.box((x,y,7.21),(2.62,.06,.42),wood)
            for j in range(11):
                bh=random.uniform(.17,.36)
                m.box((x-1+j*.10,y+.03+bh/2,7.16),(.065,bh,.19),random.choice([paper,accent,cream,wood]))
    for x in [-8,-4,0,4,8]:
        m.box((x,4.03,0),(.095,.17,15),cream if theme==1 else wood)
        for z in [-4.7,1.6]:
            m.rod((x,2.91,z),(x,4.03,z),.009,iron,n=6)
            if theme==1:
                m.orb((x,2.81,z),(.34,.18,.34),paper,24,8)
                for j in range(16):
                    a=j*math.tau/16
                    for lo,hi in [(.06,.155),(.155,.06)]:
                        top=2.99 if lo==.06 else 2.81
                        m.rod((x+lo*2.15*math.cos(a),top,z+lo*2.15*math.sin(a)),
                              (x+hi*2.15*math.cos(a),top-.18,z+hi*2.15*math.sin(a)),.008,wood,n=5)
            else:
                m.rod((x,2.71,z),(x,2.94,z),.3,brass,.095,24)
                m.rod((x,2.69,z),(x,2.71,z),.28,light,n=24)
    horizon(m,theme)
    plant(m,10.5,-5.9,2.15)
    plant(m,10.4,5.2,2.65)
    for x,z,sz in [(9.7,-3.8,1.16),(-9.8,6.5,1.45)]:
        plant(m,x,z,sz)
    n=0
    N=[12,10,8][theme]
    for i in range(N):
        x=-8.9+i*17.5/(N-1)
        n+=1;chair(n,x,-5.51,-1,doc)
    for x in [-4.8,4.4]:
        table(m,doc,x,-6.46,9.08,.85)
    if theme==0:
        for tabx in [-4.8,4.2]:
            table(m,doc,tabx,-1.42,6.2,1.3)
            for d in [-1,1]:
                for dx in [-2,0,2]:
                    n+=1;chair(n,tabx+dx,-1.42-d*1.03,d,doc)
        for x in [-6.5,0,6.4]:
            table(m,doc,x,4.0,1.08,1.08,True)
            for d in [-1,1]:
                n+=1;chair(n,x,4-d*.91,d,doc)
    else:
        tables=[(-6,-1.7),(0,-1.7),(6,-1.7),(-4,3.8),(4,3.8)] if theme==1 else [(-5.5,-1.7),(4.5,-1.7),(-5.5,2.55),(4.5,2.55)]
        for x,z in tables:
            table(m,doc,x,z,2.45,1.14)
            for d in [-1,1]:
                for off in [-.65,.65]:
                    n+=1;chair(n,x+off,z-d*.98,d,doc)
        if theme==2:
            for x in [-8,-4.8,-1.6,1.6,4.8,8]:
                table(m,doc,x,6.7,1.38,.64)
                n+=1;chair(n,x,5.98,1,doc)
    m.finish('Interior_and_landscape')
    return camera('Editorial_camera',(-7.65,1.47,-.1) if theme!=2 else (-7.8,1.43,.45),
                  (.4,1.38,-8.5) if theme!=2 else (1.6,1.61,-12),27)

def booths(doc):
    m=Mesh()
    m.box((0,-.11,0),(23,.22,23),stone)
    for z in range(-10,12):
        m.box((0,.003,z),(22.8,.006,.014),brass)
    for x in range(-10,12,2):
        m.box((x,.004,0),(.015,.008,22.8),brass)
    m.box((0,4.08,0),(23,.2,23),cream)
    m.box((0,2,-11.48),(23,4,.15),stone)
    m.box((0,2,11.48),(23,4,.15),stone)
    for x in [-11.47,11.47]:
        m.box((x,2,0),(.14,4,23),stone)
    for row in range(3):
        zcenter=-7+row*6.1
        for side in [0,1]:
            cluster=row*2+side
            for j in range(5):
                i=cluster*5+j+1; idx=f'{i:02}'
                x=(-8.7 if side==0 else 1.6)+1.76*j
                group=Mesh()
                for sx in [-.86,.86]:
                    group.box((sx,1.14,0),(.085,2.28,2.46),stone)
                    group.box((sx,2.29,0),(.1,.033,2.46),brass)
                group.box((0,1.14,-1.19),(1.71,2.28,.095),stone)
                group.box((0,1.65,-1.12),(.57,.59,.035),cream)
                group.box((0,1.99,-1.08),(.47,.038,.042),light)
                group.box((.62,1.14,1.18),(.43,2.28,.105),stone)
                group.box((0,2.32,1.18),(1.76,.09,.12),brass)
                group.finish('Booth_'+idx,(x,0,zcenter),{'seatId':f'seat_{i:03}'})
                rec=chair(i,x,zcenter+.34,-1,doc,True)
                # Outside anchor must be clear of neighbours and the door swing.
                door=Mesh()
                door.box((.58,0,0),(1.16,1.93,.064),accent)
                for h in [-.67,.69]:
                    door.box((.58,h,.038),(.95,.023,.019),brass)
                door.box((.99,-.04,.069),(.11,.033,.072),brass)
                door.box((.58,.41,.038),(.32,.18,.016),brass)
                # Two small enamel numerals remain attached to the swinging door.
                seg=[((-.026,.048),(.026,.048)),((.026,.048),(.026,0)),((.026,0),(.026,-.048)),
                     ((-.026,-.048),(.026,-.048)),((-.026,0),(-.026,-.048)),((-.026,.048),(-.026,0)),((-.026,0),(.026,0))]
                mask=['012345','12','01643','01623','5612','05623','056423','012','0123456','012356']
                for di,char in enumerate(idx):
                    for st in mask[int(char)]:
                        p,q=seg[int(st)];origin=.535+di*.087
                        door.rod((origin+p[0],.41+p[1],.052),(origin+q[0],.41+q[1],.052),.007,iron,n=6)
                door.finish('Door_'+idx,(x-.79,1.15,zcenter+1.18),{'seatId':rec['seatId']})
                desk=Mesh()
                desk.box((0,0,.266),(1.08,.055,.53),wood)
                desk.finish('Desk_'+idx,(x,.77,zcenter-.73),{'seatId':rec['seatId']})
                rec.update(boothNode='Booth_'+idx,doorNode='Door_'+idx,deskNode='Desk_'+idx,
                           doorClosedY=0,doorOpenY=1.36,deskFoldedX=-1.5,deskDeployedX=0,cluster='ABCDEF'[cluster])
                tag_collider(doc,x,zcenter,1.73,2.45)
    for x in [-9.8,9.8]:
        plant(m,x,9.25,2.28)
    for z in [-8,-2,4,9]:
        m.rod((0,3.2,z),(0,4,z),.018,brass)
        m.orb((0,3.15,z),(.24,.24,.24),light)
    m.finish('Gallery_stone_and_lighting')
    return camera('Editorial_camera',(-.61,1.55,9.1),(-3.1,1.23,3.6),24)

def export(name,doc=None,preview=False):
    scene=bpy.context.scene
    bpy.context.view_layer.update()
    if doc:
        navigation_surface(doc)
        for s in doc['seats']:
            for key,node in [('sit','sitAnchor'),('camera','studyCamera'),('interact','interactAnchor'),('exit','exitAnchor'),('look','lookTarget')]:
                s[key]=web(bpy.data.objects[s[node]].matrix_world.translation)
        doc['spawn']=web(bpy.data.objects['Spawn_Entry'].matrix_world.translation)
    gltf=GLB/(name+'.glb')
    temporary=GLB/(name+'.writing.glb')
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND/(name+'.blend')),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(temporary),export_format='GLB',export_extras=True,
                              export_cameras=True,export_lights=False,export_yup=True,
                              export_animations=True,export_animation_mode='ACTIONS')
    temporary.replace(gltf)
    raw=gltf.read_bytes()
    obj=json.loads(raw[20:20+struct.unpack('<I',raw[12:16])[0]])
    tris=sum(obj['accessors'][prim['indices']]['count']//3 for mesh in obj.get('meshes',[]) for prim in mesh['primitives'] if 'indices' in prim)
    bpy.context.view_layer.update()
    points=[web(o.matrix_world@Vector(v)) for o in bpy.context.scene.objects if o.type=='MESH' for v in o.bound_box]
    record=dict(assetId=name,version='1.0.0',sourceBlend='assets/blender/'+name+'.blend',
                exportGlb='/models/'+name+'.glb',authoringTool='Blender '+bpy.app.version_string,
                exportedAt=datetime.now(timezone.utc).isoformat(),license='Original geometry, artwork and materials authored for 0km.',
                sha256=hashlib.sha256(raw).hexdigest(),bytes=len(raw),triangleCount=tris,
                textureBytes=sum(obj['bufferViews'][im['bufferView']]['byteLength'] for im in obj.get('images',[]) if 'bufferView'in im),
                bounds=dict(min=[min(p[i] for p in points) for i in range(3)],max=[max(p[i] for p in points) for i in range(3)]),
                requiredNodes=[n['name'] for n in obj['nodes'] if 'name' in n],
                animations=[a['name'] for a in obj.get('animations',[])],
                materials=[m.get('name') for m in obj.get('materials',[])])
    if doc:record.update(doc)
    (GLB/(name+'.json')).write_text(json.dumps(record,indent=2,ensure_ascii=False),encoding='utf8')
    print('0KM_EXPORTED',name,len(raw),tris,flush=True)
    if preview:
        scene.render.resolution_x=880
        scene.render.resolution_y=550
        scene.render.resolution_percentage=100
        scene.render.image_settings.file_format='JPEG'
        scene.render.image_settings.quality=90
        scene.render.filepath=str(GLB/(name+'.jpg'))
        bpy.ops.render.render(write_still=True)

def create_scene(name):
    theme=3 if name=='booth-suite' else 0 if name=='cafe-shell' else SCENES.index(name)
    initialise(theme)
    is_booth=theme==3
    spawn=[-10.6,0,10.25 if is_booth else 6.28]
    doc=dict(slug=name,assetVersion='1.0.0',layoutVersion='1.0.0',templateVersion='1.0.0',
             template='booth-suite' if is_booth else 'cafe-shell',coordinateSystem='gltf-Y-up-metres',
             spawn=spawn,walkBounds=dict(minX=-11.18,maxX=11.18,minZ=-11.18 if is_booth else -7.23,maxZ=11.18 if is_booth else 7.23),
             colliders=[],seats=[],sourceLink='StudySpace.primaryLandmarkId resolved by catalog API')
    empty('Spawn_Entry',spawn)
    empty('NavMesh',(0,0,0),{'shape':'walkBounds minus Collider rectangles','units':'metres'})
    cam=booths(doc) if is_booth else cafe(theme,doc)
    for x in [-7,0,7]:
        area('Window_softbox',(x,3.4,-5.8),(x+1,0,1.8),470,5.5,(1,.79,.62))
        area('Ceiling_bounce',(x,3.95,4),(x,0,3),350,5.0,(1,.88,.71))
    bpy.context.scene.camera=cam
    assert len(doc['seats'])==30
    export(name,doc,name in SCENES)

if __name__=='__main__':
    names=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else SCENES
    if names==['refresh-navigation']:
        # Refresh exported meshes without re-rendering the unchanged visible scene.
        for name in [*SCENES,'cafe-shell','booth-suite']:
            doc=json.loads((GLB/(name+'.json')).read_text(encoding='utf8'))
            for key in ['assetId','version','sourceBlend','exportGlb','authoringTool','exportedAt','license','sha256','bytes','triangleCount','textureBytes','bounds','requiredNodes','animations','materials']:
                doc.pop(key,None)
            bpy.ops.wm.open_mainfile(filepath=str(BLEND/(name+'.blend')))
            bpy.context.preferences.filepaths.save_version=0
            export(name,doc)
    else:
        for name in names:
            create_scene(name)
