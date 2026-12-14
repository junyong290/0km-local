"""Re-fit the original Atlas armature to the measured turnarounds. Blender 5.2.
Run from the repository with -- <kind>. Write to the review directory first.
All lengths are metres, +Y up and -Z forward in glTF. Blender axes are X,-Z,Y.
"""
import bpy,bmesh,math,json,sys,hashlib,random
from pathlib import Path
from math import pi,sin,cos,sqrt,tau,exp
from mathutils import Vector,Matrix
root=Path(__file__).resolve().parents[2]
out=root/'work/figure22/build'
out.mkdir(exist_ok=True,parents=True)
sys.path.insert(0,str(Path(__file__).resolve().parent))
from pack_crew import compact
from cinematic_avatar import make_pose
kind=sys.argv[sys.argv.index('--')+1]
street=kind in ('croc','leopard')
import street_cut as streetFit
if street:
    out=root/'work/street/build'
    out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.open_mainfile(filepath=str(root/'assets/blender/atelier-20.blend'))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
sc=bpy.context.scene
rig=bpy.data.objects['Study_rig']
rig.hide_set(False)
rig.animation_data_clear()
for a in list(bpy.data.actions):bpy.data.actions.remove(a)
for ob in list(sc.objects):
    if ob!=rig:bpy.data.objects.remove(ob,do_unlink=True)
for col in list(bpy.data.collections):bpy.data.collections.remove(col)
group=bpy.data.collections.new('Silhouette '+kind);sc.collection.children.link(group)
group.objects.link(rig);sc.collection.objects.unlink(rig)
bpy.ops.outliner.orphans_purge(do_recursive=True)
parts={}
cream='fff0d7';ink='42281f';cobalt='29498e';gold='e6a649';milk='fff9ec'
def sp(n,e):return math.copysign(abs(n)**e,n)
def mesh(rows,m,w=None):
    vs,fs,weights,cols=parts.setdefault(part,([],[],[],[]))
    base=len(vs);n=len(rows[0])
    for row in rows:
        for p in row:
            x,y,z=p;vs.append((x,-z,y));weights.append(w(p) if w else {bone:1});cols.append(m(p) if callable(m) else m)
    for j in range(len(rows)-1):
        for i in range(n):
            a=base+j*n+i;b=base+j*n+(i+1)%n
            fs.append((a,b,b+n,a+n))
    fs.extend([tuple(reversed(range(base,base+n))),tuple(range(len(vs)-n,len(vs)))])
def oval(x,y,z,a,b,c,m,tilt=0,e=1,n=16,k=10,w=None,bend=0):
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
    if part=='tail' and callable(m):
        mesh(rows,ink,w)
        parts[part][3][-len(rows)*n:]=[m(p[:3]) for p in path for _ in range(n)]
    else:mesh(rows,m,w)
def joint(a,b,h,span):
    def weights(p):
        t=max(0,min(1,(p[1]-h)/span+.5));t=t*t*(3-2*t)
        return {a:t,b:1-t}
    return weights
def arc(x,y,z,r,h,m,t):
    cord([(x+r*u,y+h*u*u,z+.005*u*u,t*(1-.27*abs(u))) for u in [i/5 for i in range(-5,6)]],m)

# Custom eased lofts and continuous tubular sweeps, including tapered seams.
def loft(profile,m,x=0,z=0,n=32,e=.94,w=None,fold=0):
    rows=[]
    for j,q in enumerate(profile):
        y,a,b,*shift=q;dx,dz=(shift+[0,0])[:2];row=[]
        for i in range(n):
            t=tau*i/n
            ripple=1+fold*sin(pi*j/(len(profile)-1))*cos(7*t+y*8)
            row.append((x+dx+a*sp(cos(t),e)*ripple,y,z+dz+b*sp(sin(t),e)*ripple))
        rows.append(row)
    mesh(rows,m,w)
def sweep(points,m,n=10,w=None,steps=4):
    v=[Vector(x) for x in points];p=[]
    for i in range(len(v)-1):
        a,b,c,d=v[max(0,i-1)],v[i],v[i+1],v[min(len(v)-1,i+2)]
        for j in range(steps):
            t=j/steps
            p.append(.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t*t*t))
    cord(p+[v[-1]],m,n,w)
def mix(a,b,t):
    t=max(0,min(1,t))
    return ''.join('%02x'%round(x*(1-t)+y*t) for x,y in zip(bytes.fromhex(a),bytes.fromhex(b)))
# eye half-spacing, height, front plane, lens radius, ear X/Y/Z, crown, cap radius, cheek width
def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)
def smooth(profile,steps=3):
    # Clamped cubic interpolation of radial sections, including centre offsets.
    v=profile;p=[]
    for i in range(len(v)-1):
        a,b,c,d=v[max(0,i-1)],v[i],v[i+1],v[min(len(v)-1,i+2)]
        for j in range(steps):
            t=j/steps
            p.append(tuple(.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t*t*t) for a,b,c,d in zip(a,b,c,d)))
    return p+[profile[-1]]
sheet=json.loads(Path(__file__).with_name('figure-sheet.json').read_text())['rows'][kind]
height,top,sole=sheet[:3]
unit=height/(sole-top)
def Y(i):return (sole-sheet[i])*unit
def W(i):return sheet[i]*unit*.5
chin,ey,nose,mouth,N,C,H,L,shoe=map(Y,[3,5,7,8,11,13,14,15,16])
ex,ear,reach,fwidth,A,depth=map(W,[6,10,12,17,18,19])
earY=Y(9)
roundbody=kind=='hamster'
wool=kind=='sheep'
human=kind in ('boy','girl')
pet=roundbody or wool
ink='43281c';dark='393334'
skin={'snow':'Skin','gecko':'Skin','siam':'693b28','beagle':'fff1dc','hamster':'ffdfb7','sheep':'fff0d8'}.get(kind,'Skin')
# Width and depth are independent, even at similar standing heights.
B={'croc':.308,'leopard':.286,'hamster':.383,'sheep':.339,'snow':.271,'beagle':.239,'siam':.227,'gecko':.235,'giraffe':.164,'boy':.176,'girl':.168}[kind]
# Optical centre, crown, allowed millinery radius and temple width.
front,r,earZ,crown,cap,cheek={
'croc':(-.382,.101,.012,1.731,.313,.454),'leopard':(-.449,.121,.047,1.726,.251,.454),
'hamster':(-.43,.098,.04,1.488,.132,.456),'sheep':(-.445,.115,-.08,1.638,.354,.507),
'snow':(-.428,.122,.043,1.761,.176,.522),'gecko':(-.467,.146,.02,1.72,.407,.496),
'beagle':(-.435,.119,-.052,1.788,.341,.498),'siam':(-.39,.129,.044,1.646,.162,.423),
'boy':(-.384,.107,-.026,1.76,.377,.36),'girl':(-.39,.116,-.02,1.779,.393,.395),
'giraffe':(-.275,.088,.018,1.913,.199,.227)}[kind]
D=A-.24
sleeveR={'croc':.129,'leopard':.119,'hamster':.132,'sheep':.128,'snow':.12,'gecko':.112,'siam':.109,'beagle':.115,'boy':.099,'girl':.1,'giraffe':.088}[kind]
wrist=reach-sleeveR*(.922 if pet else 1.011)
pawZ=-.092 if street else -.243 if roundbody else -.157 if wool else -.079 if kind in ("snow","beagle","gecko","siam") else -.04
shoulder=min(wrist-.053,A*.868)
legX=fwidth*1.018
hip=.424 if roundbody else .451 if wool else H-.012
knee=(hip+.102)*.476
armY=N-.069
elbow=(C+armY)*.49
gait={'croc':.884,'leopard':.812,'hamster':.53,'sheep':.605,'giraffe':1.045,'boy':1.01,'girl':1.056,'snow':.91,'siam':.798,'beagle':.846,'gecko':.862}[kind]
torso=joint('Spine','Hip',H+.104,.214)
handH=.076 if pet else .105 if kind in ('beagle','snow','giraffe') else .096
def anchors():
    table={'head':('Head',0,ey,0),'crown':('Head',0,crown,0),'bridge':('Head',0,ey+.017,front),
           'neck':('Spine',0,N-.016,0),'chest':('Spine',0,(H+N)/2,-B),
           'back':('Spine',0,(H+N)/2,B),'waist':('Hip',0,H,0),'tail':('Flick',0,hip-.03,B*.81)}
    for s,l in [(-1,'L'),(1,'R')]:
        table['eye'+l]=('Head',s*ex,ey,front)
        table['ear'+l]=('Head',s*ear,earY,earZ)
        table['shoulder'+l]=('Arm'+l,s*shoulder,armY,0)
        table['hand'+l]=('Hand'+l,s*wrist,C-handH,pawZ)
        table['foot'+l]=('Foot'+l,s*legX,.092,-.046)
    if street:
        table['nose']=('Head',0,nose,-.865 if kind=='croc' else -.513)
    result={}
    for name,(bone,x,y,z) in table.items():
        size=r if name.startswith('eye') else cap if name=='crown' else B if name in ['back','chest','waist'] else 1
        result[name]=dict(bone=bone,position=[x,y,z],rotation=[0,0,0],scale=size)
        ob=bpy.data.objects.new(kind+'.socket.'+name,None);group.objects.link(ob)
        ob.empty_display_type='ARROWS';ob.empty_display_size=.028;ob.parent=rig;ob.parent_type='BONE';ob.parent_bone=bone
        ob.matrix_world=Matrix.Translation((x,-z,y));ob['restRadius']=size;ob.hide_set(True)
    return result
def glasses():
    global part,bone
    bone='Head'
    for part,e,rad,h,thick,tone in [('glasses',1,1,.91,.008,'423332'),('square',.55,1.035,.765,.013,'292733'),
        ('reader',.7,1,.76,.007,'95603e'),('shade',.65,1.04,.85,.011,'362a29'),('visor',.55,1.045,.91,.016,'30455d')]:
        x=ex;rx=min(x-.014,r*rad);ry=r*h;lift=.004 if kind=="giraffe" else .007
        # Curved temples rest above ears, bridge goes over the muzzle.
        for s in [-1,1]:
            path=[]
            for i in range(41):
                u=i*tau/40;t=sp(cos(u),e)
                path.append((s*(x+rx*t),ey+lift+ry*sp(sin(u),e),front+.017*t-(.106*max(0,-sin(u))**.64 if kind=='giraffe' else .066*max(0,-sin(u)) if kind=='croc' else 0),thick if part!='reader' or sin(u)>0 else .002))
            cord(path,tone,8)
            if part in ['shade','visor']:
                oval(s*x,ey+lift,front+.003,rx,ry,.009,'283042' if part=='shade' else '556f89',e=e,n=26,k=12)
            end=cheek-.03 if street else ear+.016 if kind not in ('gecko','siam') else cheek-.036
            sweep([(s*(x+rx),ey+lift+.005,front+.017,thick),(s*(cheek*.95),ey+.025,front*.58,.008),
                (s*end,min(ey+.072,earY+.052),earZ,.009),(s*end,min(ey+.068,earY+.019),earZ+.078,.006)],tone,8)
            oval(s*(x+rx),ey+.018,front+.009,.014,.012,.009,gold,n=8,k=5)
        d=x-rx
        sweep([(-d,ey+lift+.012,front-.017,thick),(0,ey+lift+.026,front-.034,thick),(d,ey+lift+.012,front-.017,thick)],tone)


def clothes():
    global part,bone
    bone='Hip';part='core'
    if not pet:
        oval(0,H-.033,0,min(A*.892,fwidth*1.91),.082,B*.765,'Pants',e=.73,n=36,k=14)
    if kind!='giraffe':
        oval(0,N-.028,0,A*.51,.129,B*.71,cream if kind in ['snow','siam'] else skin,n=28,w=torso)
    if roundbody:
        # A single haunch, with no thigh seam. Its load stays on the pelvis.
        part='puff'
        def belly(p):
            x,y,z=p
            return mix('f3a345','ffe4ba',ease((-z-.135)*6.9)*ease((.44-abs(x))*5.3))
        loft(smooth([(.176,.049,.043),(.19,.176,.147),(.224,.282,.246),(.288,.39,.32),
            (.363,.458,.369),(.443,.476,.38),(.515,.439,.347),(.572,.362,.293)]),belly,n=52,e=.97)
    if wool:
        part='fleece'
        for i in range(10):
            t=tau*i/10
            oval(.279*cos(t),.345+.015*sin(i*1.73),.22*sin(t),.163,.123,.155,'ffe4c4',n=20,k=12)
        oval(0,.359,0,.385,.14,.32,cream,n=26,k=12)
    for s,l in [(-1,'L'),(1,'R')]:
        bone='Hand'+l;part='core'
        x=s*wrist
        paw=ink if kind in ('giraffe','sheep') else skin
        a=sleeveR*(.706 if pet else .77)
        # Tapered palm, inset finger furrows and tucked thumb.
        loft([(C+y*handH,a*u,a*v,0,pawZ+.011-max(-y,0)*.017) for y,u,v in smooth([(-1.63,.19,.23),(-1.57,.59,.58),(-1.34,.872,.774),(-.9,1,.928),(-.296,.855,.85),(.07,.736,.756),(.48,.62,.684)])],paw,x=x,n=24,e=.91,w=joint('Forearm'+l,bone,C+.003,.079))
        oval(x-s*a*.76,C-handH*.854,pawZ-.05,a*.398,handH*.563,a*.46,paw,-s*.36)
        for j in [-1,1]:
            sweep([(x+j*a*.29,C-handH*t,pawZ-.017-a*q,z) for t,q,z in [(1.62,.24,.001),(1.53,.568,.0026),(1.32,.726,.0006)]],mix(paw if paw!='Skin' else 'f2c09a',ink,.34),6)
        if kind=='snow':
            for j in range(2):arc(x,C-.047-j*.036,pawZ-.089,.056,-.012,dark,.007)
        if kind=='gecko':
            for j in range(3):oval(x+s*(j-1)*.033,C-.042-j%2*.043,pawZ-.084,.014,.012,.007,ink,n=9,k=5)
        bone='Shin'+l
        x=s*legX
        leg=cream if kind=='siam' else skin
        z0=.085 if pet else shoe*.5
        rad=fwidth*.579
        loft([(z0,rad*.87,rad*.82),((z0+L)*.5,rad,rad),(L,rad*1.05,rad*1.05),(L+.072,rad,rad)],leg,x,n=24,w=joint('Thigh'+l,bone,knee,.11))
        if not pet:
            oval(x,shoe-.03,0,rad*1.072,.06,rad*1.075,cream,e=.64,n=22)
            if kind=='snow':arc(x,L-.037,-rad,.051,-.008,dark,.009)
            if kind in ('gecko','giraffe'):
                for j in range(3):oval(x+(j-1)*.043,L-.015-.032*(j%2),-rad+.009,.022,.021,.012,'a25519' if kind=='giraffe' else ink,n=10)
    for part in ['cargo','shorts','jeans','jogger','slacks']:
        if pet:
            bone='Hip'
            oval(0,H-.02,0,A*.935,.125,B*.93,'Pants',e=.77,n=32)
        for s,l in [(-1,'L'),(1,'R')]:
            long=part in ('jeans','jogger','slacks')
            bone='Thigh'+l;p='Pants';x=s*legX;w=joint(bone,'Shin'+l,knee,.134)
            a=fwidth*.987
            base=shoe*.703 if long else max(L,shoe+.003)
            if pet:base=min(base,H-.081)
            d=B*.808
            # The inseam rises into a shaped seat. The hem follows the leg, not the pelvis.
            profile=[(0,.9 if not long else .67,.81 if not long else .55),(.054,.97 if not long else .714,.88 if not long else .63),
                (.199,.96 if not long else .721,.9 if not long else .643),(.52,1,.952),(.79,.997,.98),(1,.785,.683)]
            loft([(base+(H+.029-base)*y,u*a,v*d) for y,u,v in smooth(profile,2)],p,x,n=24,e=.734,w=w,fold=.011)
            oval(x,base+.024,0,a*(.75 if long else .976),.031,d*(.662 if long else .921),p,e=.46,n=26,w=w)
            if part=='cargo':
                y=L+(H-L)*.61
                oval(x+s*a*.528,y,-d*.853,a*.415,.058,.03,p,e=.39,w=w)
                oval(x+s*a*.528,y+.032,-d*.987,a*.426,.023,.011,p,e=.44,w=w)
                oval(x+s*a*.528,y+.031,-d*1.04,.012,.012,.007,cream,n=12,k=6,w=w)
            if long:
                cord([(x+s*sw*a,y,-.042,.0032) for sw,y in [(.681,base+.032),(.972,(base+H)/2),(1,H)]],'a68b70' if part=='jeans' else p,w=w)
    for part in ['classic','high','trainer','loafer','slides']:
        for s,l in [(-1,'L'),(1,'R')]:
            bone='Foot'+l;x=s*legX;d='Shoes';a=fwidth*.98;b=a*1.343
            gum='c87a32' if kind not in ('sheep','girl','snow') else 'eed3af'
            sole=ink if part=='loafer' else gum
            oval(x,.053,-.051,a,.041,b,cream,n=30,e=.528)
            oval(x,.032,-.051,a*1.008,.03,b*1.004,sole,n=32,e=.438)
            oval(x,.068,-.051,a*1.006,.009,b,cream if part!='loafer' else ink,n=32,e=.47,k=6)
            if part=='slides':
                oval(x,.112,-.06,a*.79,.066,b*.844,skin)
                oval(x,.122,-.127,a*.96,.071,b*.42,d,e=.61)
                continue
            h=max(.192,shoe) if part!='high' else max(.26,shoe)
            profile=[(.065,.94,.966,-.055),(.114,.93,.927,-.065),(.15,.888,.843,-.044),(.179,.819,.676,-.02),(h,.717,.54,.013)]
            loft([(y,a*u,b*v,0,z) for y,u,v,z in smooth(profile,3)],d,x,n=28,e=.79)
            if part=='loafer':
                oval(x,.169,-.134,a*.804,.021,.033,ink,e=.61)
                oval(x,.188,-.132,.036,.008,.014,gold,e=.46)
                continue
            if kind in ('hamster','siam','beagle','boy'):
                oval(x,.106,-b*.91,.87*a,.049,b*.383,cream,e=.77,n=26)
            for j in range(3):
                z=-.052-b*(.748-j*.173)
                sweep([(x+t*a*.51,.167+j*(h-.145)*.306-.024*t*t,z+.019*t*t,.0126) for t in [-1,-.5,0,.5,1]],cream,9,steps=3)
            oval(x,h-.013,.008,a*.73,.017,b*.612,'f3d8b9' if part!='high' else d,n=24,e=.8)
            oval(x,.112,b*.623,a*.69,.047,.022,'a54728' if kind=='snow' else cream,e=.66,n=18)
            if kind=='beagle':
                oval(x,.086,-.054,a*.973,.05,b*.918,'303447',n=32,e=.78)
            if kind in ('beagle','hamster','siam'):oval(x,h-.018,b*.531,.024,.04,.015,gum,e=.67)
            for j in range(2 if part=='trainer' else 1):
                sweep([(x+s*a*.933,.082,-.073+j*.042,.011),(x+s*a*.891,.135,-.051+j*.042,.011),(x+s*a*.782,.166,-.025+j*.042,.01)],cream)
    coat()
    if street:streetFit.outfit()

# Set-in sleeve blocks. A changing top never changes the armhole. The 32
# boundary points (and all influences) are identical on each side of the cut.
seams={}
def tailoring(section):
    global part,bone
    gap=N-H
    pit=(C-H)/gap+(N-C)/gap*(.37 if not pet else .29)
    capY=.962
    cols=48
    ring=[pit*j/12 for j in range(12)]+[pit+(capY-pit)*j/8 for j in range(8)]+[capY+(.999-capY)*j/3 for j in range(4)]
    def cut(t,q):
        i=next((i for i,s in enumerate(section[1:]) if s[0]>=t),len(section)-2)
        (a,b,c),(d,e,f)=section[i:i+2]
        v=(t-a)/(d-a)
        radius=(b+(e-b)*v)*A;depth=(c+(f-c)*v)*B
        ripple=sin(t*pi)*(.006*cos(7*q+t*4)+.008*sin(13*q-5*t))
        # Compression creases break near the side seams and die at the placket.
        ripple+=.013*sin((t-.2)*70+3*cos(q*4))*exp(-((t-.19)/.105)**2)*cos(q)**2
        return (radius*(1+ripple)*sp(cos(q),.9),H+t*gap,depth*(1+ripple)*sp(sin(q),.9))
    def drape(p):
        x,y,z=p
        shoulderLoad=.32*ease((abs(x)-A*.455)/(A*.47))*ease((y-H-gap*(pit-.19))/.093)
        d={k:(1-shoulderLoad)*v for k,v in torso(p).items()}
        d['Arm'+('R' if x>0 else 'L')]=shoulderLoad
        return d
    part='shell';bone='Spine'
    rings=[]
    for j,t in enumerate(ring):
        r=[]
        for i in range(cols):
            u=(i+12)%24-12;v=j-16
            d=max(abs(u),abs(v))
            q=i*tau/cols;h=t
            if 0<d<=7:
                # square-to-disc map preserves edge order; blend into the side panel
                a=(1-sqrt(1-.5*(v/d)**2))*ease((8-d)/4)
                b=(1-sqrt(1-.5*(u/d)**2))*ease((8-d)/4)
                q-=a*u*tau/cols
                h+=(ring[16]-t)*b
            r.append(cut(h,q))
        rings.append(r)
    vs,fs,ws,cs=parts.setdefault(part,([],[],[],[]))
    ix={}
    for j,r in enumerate(rings):
        for i,p in enumerate(r):
            if abs((i+12)%24-12)<4 and 12<j<20:continue
            x,y,z=p;ix[i,j]=len(vs)
            vs.append((x,-z,y));ws.append(drape(p));cs.append('Top')
    for i in range(cols):
        k=(i+1)%cols
        for j in range(len(rings)-1):
            if -4<=(i+12)%24-12<4 and 12<=j<20:continue
            fs.append((ix[i,j],ix[k,j],ix[k,j+1],ix[i,j+1]))
    for j in [0,len(rings)-1]:fs.append(tuple(ix[i,j] for i in range(cols)))
    for s,l in [(-1,'L'),(1,'R')]:
        rim=[]
        for j in range(32):
            # Uniformly step around the perimeter rather than duplicating corner indices.
            u,v=[(0,4),(4,4),(4,0),(4,-4),(0,-4),(-4,-4),(-4,0),(-4,4)][j//4]
            du,dv=[(1,0),(0,-1),(-1,0),(0,1)][((j+4)//8)%4]
            rim.append(ix[((0 if s>0 else 24)+s*(u+du*(j%4)))%cols,16+v+dv*(j%4)])
        assert len(set(rim))==32
        for part in ['sleeve','contrast','teeSleeve','trimSleeve','puffSleeve','woolArm']+(['racerArm','washedArm'] if street or '--street-kit' in sys.argv else []):
            if (part=='woolArm' and not wool) or (part=='trimSleeve' and not human) or (part=='puffSleeve' and not roundbody):continue
            bone='Arm'+l
            short=part=='teeSleeve'
            end=elbow-.042 if short else C
            r0=sleeveR*(1.037 if part=='woolArm' else 1)
            paint=cream if part in ('contrast','woolArm') else 'Top'
            # Collar to cuff, with the top arc tangent to the torso. The short
            # underarm edge has less slack than the outside of the sleeve.
            ang=.318 if not pet else .215
            wx=wrist-(.03 if short else 0)+(.015 if kind=='boy' else 0)
            wz=pawZ*(.61 if short else 1)
            def blend(p):
                a=ease((elbow+.095-p[1])/.19)
                b=ease((C+.021-p[1])/.061)*.36
                return {bone:1-a,'Forearm'+l:a*(1-b),'Hand'+l:a*b}
            def pattern(j,t):
                x,z,y=vs[rim[j]];x*=s;z=-z
                a=j*tau/32;c=cos(a);h=sin(a);outer=.5+.5*c
                r=r0*(.795+.174*sin(pi*t)+.051*exp(-((t-.59)/.21)**2))
                r*=1+(.014*sin(5*a+3*t)+.021*sin(34*t+2*c)*exp(-((t-.72)/.17)**2))*sin(pi*t)
                if part=='woolArm':r*=1+.129*sin(14*t+1.25)*sin(pi*t)+.134*sin(pi*t)-.074*t**5
                ex=wx+r*c;ey=end+r*c*ang;ez=wz+r*h
                dx=ex-x;dy=y-ey
                k=.48*outer
                v=1-t
                px=x+dx*(3*v*v*t*k+3*v*t*t*.891+t**3)
                py=y-dy*(3*v*v*t*(.55-.31*outer)+3*v*t*t*.62+t**3)
                pz=z+(ez-z)*(.42*t+.58*ease(t))+.014*h*sin(pi*t)
                if pet:pz-=.026*sin(t*pi)
                # A fleece yoke and a striped tracksuit fall differently. Keep
                # t=0 fixed, lifting only the fabric beyond the armhole.
                if part=='woolArm':
                    fullness=sin(pi*t**.75)
                    px+=outer*(.026*t+.067*fullness*(1-t))
                    py+=.027*outer*fullness
                elif kind=='boy':
                    px+=outer*.018*sin(pi*t)
                    py+=.007*outer*sin(pi*t)
                if part in ('racerArm','washedArm'):
                    px,py,pz=streetFit.drape(t,a,px,py,pz)
                return (s*px,py,pz)
            loops=35 if part in ('washedArm','racerArm') else 21
            layer=[[pattern(j,i/loops) for j in range(32)] for i in range(loops+1)]
            start=len(parts[part][0]) if part in parts else 0
            for j,q in enumerate(rim):
                x,z,y=vs[q];layer[0][j]=(x,y,-z)
            mesh(layer,paint,blend)
            sv,sf,sw,sc=parts[part]
            # Omit the hidden end cap at the join. Smoothly transfer the seam's
            # weights to the arm over the upper third. No independent shoulder ball.
            sf.pop(-2)
            seams[part,l]=(rim,start)
            for j,q in enumerate(rim):
                for i in range(12):
                    t=ease(i/12)
                    idx=start+i*32+j
                    a,b=ws[q],sw[idx]
                    sw[idx]={k:v for k in sorted(set(a)|set(b)) if (v:=(1-t)*a.get(k,0)+t*b.get(k,0))>1e-6}
            if part in ('racerArm','washedArm'):
                streetFit.piping(s,layer,start,sw)
            if short:
                forearm=[(C-.046,.53,.54,wrist,pawZ),(C+.009,.728,.695,wrist,pawZ),(end-.018,.77,.806,wx,wz),(end+.061,.627,.675,wx,wz)]
                if kind=='gecko':
                    forearm[:3]=[(C-.061,.644,.677,wrist,pawZ),(C+.009,.775,.768,wrist,pawZ),(end-.018,.813,.834,wx,wz)]
                loft([(y,r0*u,r0*v,s*x,z) for y,u,v,x,z in smooth(forearm)],skin,n=24,w=blend)
            # Ribbed cuff aligned with the sleeve's local axis.
            h=min((N-end)*.113,.033)
            def cuff(scale,u):
                return [(s*(wx+r0*scale*cos(a)-ang*h*u),end+h*u+ang*r0*scale*cos(a),wz+r0*scale*sin(a)) for a in [i*tau/32 for i in range(32)]]
            if part!='woolArm':
                tone='252d43' if part=='contrast' and kind=='beagle' else 'Top'
                mesh([cuff(k,u) for u,k in [(-.68,.69),(-.64,.801),(-.41,.876),(.14,.894),(.94,.958),(1.16,.951),(1.29,.848)]],tone,blend)
                if part=='contrast':mesh([cuff(.915,-.026),cuff(.939,.15),cuff(.954,.46),cuff(.951,.58)],cream,blend)
                if part=='sleeve' and kind=='siam':oval(s*wx,end,wz-r0*.892,.016,.015,.008,'ffdda6',n=12,k=8,w=blend)
            if part=='trimSleeve':
                for j in [26,29]:
                    fromIndex=len(sv)
                    cord([(*layer[i][j],.008) for i in range(2,loops)],cream,7)
                    for i in range(2,loops):
                        for k in range(7):sw[fromIndex+(i-2)*7+k]=sw[start+i*32+j]
    part='shell';bone='Spine'

def coat():
    global part,bone
    bone='Spine';part='shell'
    # Raglan slopes flow from the collar to the outside of the cuff.
    profile=[(0,.88,.883),(.021,.966,.936),(.073,1,.986),(.128,.991,.974),(.196,1,.993),
        (.343,1 if pet else .987,1),(.542,.933,.945),(.726,.822 if pet else .897,.887),
        (.883,.706,.775),(.96,.532,.619),(.999,.34,.496)]
    section=smooth(profile,3)
    def row(t):return H+(N-H)*t
    def seam(x,y):
        i=next((j for j,q in enumerate(section[1:]) if row(q[0])>=y),len(section)-2)
        (t,a,b),(u,c,d)=section[i:i+2];f=min(1,max(0,(y-row(t))/(row(u)-row(t))))
        return -B*(b+(d-b)*f)*max(.005,1-(abs(x)/max(.012,A*(a+(c-a)*f)))**2.22)**.45-.005
    def stripe(t,h,paint,ext=.004):
        y=row(t)
        _,a,b=min(section,key=lambda q:abs(q[0]-t))
        loft([(y+u*h,A*a+ext+.006*v,B*b+ext+.006*v) for u,v in [(-1,-1),(-.88,.3),(-.54,1),(.54,1),(.88,.3),(1,-1)]],paint,n=42,e=.896,w=torso)
    tailoring(section)
    if '--street-kit' in sys.argv:
        street_kit.trim(sys.modules[__name__],row,seam)
    elif street:streetFit.finish(row,seam)
    stripe(.069,min(.027,(N-H)*.053),'Top',.001)
    bone='Spine'
    for part in ['basic','hood','coat','zip','varsity','leather','shirt','knit','denim','pilot','tee','star']:
        w=torso
        if part not in ('tee','knit','hood'):
            isZip=part in ('zip','basic') and not wool
            def tab(x,y):return (x,y,seam(x,y)-.008,.009)
            sweep([tab(0,row(i*(.072 if part=='varsity' else .086)+(.128 if part=='varsity' else .021))) for i in range(11)],cream if isZip else 'Top',8,w,2)
            for s in [-1,1]:
                x=.019*s
                sweep([(x,row(i*.059+.139),seam(x,row(i*.073+.03)),.0022) for i in range(13)],'Top',6,w,2)
            if isZip:
                y=row(.826);z=seam(0,y)
                for j in range(24):
                    u=row(.032+j*.033)
                    oval(0,u,seam(0,u)-.017,.014,.0038,.0038,'efc98e',k=4,n=6,w=w)
                oval(0,y,z-.026,.022,.036,.01,'f2ce92',e=.48,w=w)
                oval(0,y-.013,z-.035,.011,.009,.004,'825632',e=.42,w=w)
            else:
                for j in range(4):
                    y=row((.164 if part=='varsity' else .109)+j*(.192 if part=='varsity' else .221))
                    for i in ([-1,1] if part=='pilot' else ([.62] if part=='leather' else [0])):
                        x=i*.056
                        oval(x,y,seam(x,y)-.013,.019,.019,.009,'efcc99' if part not in ('leather','star') else 'ddd1c6',n=16,k=8,w=w)
        if part=='zip' and wool:
            for s in (-1,1):
                sweep([(s*.055,row(t),seam(.055,row(t))-.014,.017) for t in (.04,.42,.7,.83)],'Top',9,w)
            loft([(row(t),.067,.033,0,seam(0,row(t))) for t in (.03,.25,.53,.76,.889)],cream,n=18,w=w)
            for s in (-1,1):oval(s*.11,row(.65),seam(.11,row(.65))-.024,.026,.026,.012,gold,n=16,w=w)
        elif part in ('hood','zip','coat'):
            # Drape behind the collar follows the back, with a raised centre seam.
            oval(0,row(.797),B*.663,A*.786,(N-H)*.326,B*.643,'Top',e=.85,n=32,k=18)
            for s in [-1,1]:
                sweep([(0,row(.821),-B*.872,.023),(s*A*.361,row(.93),-B*.694,.046),(s*A*.72,N-.029,-B*.33,.061),(s*A*.78,N-.018,.074,.065),(s*A*.55,N-.025,B*.85,.07),(0,N-.031,B*1.119,.07)],'Top',15,w,5)
                if part=='hood':cord([(s*.053,N-.087,-B-.01,.006),(s*.073,row(.589),-B-.007,.005)],cream,w=w)
            sweep([(0,row(u),B*v,.005) for u,v in [(1,1.218),(.868,1.299),(.734,1.295),(.59,1.194),(.486,.976)]],'Top')
        elif part in ('basic','varsity','tee','knit'):
            c=(.168 if human else .204) if not pet else .185
            base='252d43' if kind=='beagle' and part=='varsity' else 'Top'
            oval(0,N-.04,0,c,.076 if part!='tee' else .031,c*1.02,base,e=.625,n=30)
            if part=='varsity':
                for y in [N-.022,N-.057]:oval(0,y,0,c+.003,.008,c*1.038,cream,e=.54,n=26)
                stripe(.073,.035,base);stripe(.073,.009,cream,.008)
            if part=='knit':
                for i in range(-6,7):
                    x=i*A*.114
                    sweep([(x+.004*cos(j*pi*.5),y,seam(x,y),.003) for j,y in enumerate(row(.149+t*.052) for t in range(14))],'Top',6,w,2)
        else:
            for s in [-1,1]:
                # Turn the collar down over the open front. Follow the breast
                # instead of placing a round roll across the collarbones.
                panel=[]
                for i in range(15):
                    v=i/14;ring=[]
                    for j in range(24):
                        q=j*tau/24;u=.5+.5*sp(cos(q),.44)
                        x=A*s*((.062+.196*v)*(1-u)+(.475+.191*v)*u)
                        t=(.815+.142*v)*(1-u)+(.666+.203*v)*u+.063*sin(u*pi)*(1-v)
                        y=row(t)
                        ring.append((x,y,seam(x,y)-.024-.012*sin(q)-.018*sin(pi*v)))
                    panel.append(ring)
                mesh(panel,'Top',w)
                cord([(x,y,z-.011,.0028) for x,y,z in panel[1][:13]],'Top',7,w)
                if part in ('pilot','leather'):
                    x,y,z=panel[3][3]
                    oval(x,y,z-.014,.014,.014,.011,'ddd2c2',n=13,k=8,w=w)
                if part in ('shirt','leather','denim'):
                    cord([(s*x,row(t),-seam(x,row(t))+.002,.004) for i in range(15) for x,t in [(i*A*.046,.725-.012*(i/14)**2)]],'Top',6,w)
        if part in ('shirt','denim','pilot','zip'):
            for s in ([1] if part=='shirt' else [-1,1]):
                x=s*A*.459;y=row(.343 if part=='zip' else .534);z=seam(x,y)
                # Tangential rounded welt pocket with a curved flap.
                for dy,dz,wid,h in [(0,.01,.222,.062),(.035,.029,.225,.025)]:
                    oval(x,y+dy,z-dz,A*wid,h,.017,'Top',e=.474,w=w)
                oval(x,y+.035,z-.051,.014,.014,.007,cream,n=13,k=7,w=w)
        if part in ('leather','basic','coat','varsity','hood','star'):
            for s in [-1,1]:
                sweep([(s*A*t,row(y),seam(A*t,row(y))-.004,.013) for t,y in [(.694,.26),(.612,.37),(.51,.493)]],cream if part=='varsity' else 'Top',w=w)
        if part=='tee':arc(0,row(.729),seam(0,row(.729))-.006,.04,.01,cream,.008)
        if part=='star':
            for j in range(5):cord([(.123,row(.58),-B,.011),(.123+.045*cos(j*tau/5),row(.58)+.045*sin(j*tau/5),-B,.004)],gold)
        if part=='pilot':
            for s in [-1,1]:
                for j in range(3):oval(s*wrist,C+.054+j*.022,-.021,sleeveR*1.02,.008,sleeveR*1.02,gold,s*.18,n=20,w=joint('Arm'+('L' if s<0 else 'R'),'Forearm'+('L' if s<0 else 'R'),elbow,.155))

def face():
    global part,bone
    part='face';bone='Head'
    orange='f6a23f'
    if roundbody:
        # Broad chin and local cheek lobes. Centre line remains continuous.
        layers=[(.821,.066,.108),(.839,.216,.228),(.872,.356,.298),(.929,.431,.357),(1.011,.467,.392),(1.083,.465,.393),(1.18,.423,.399),(1.292,.382,.377),(1.406,.298,.311),(1.471,.177,.207),(1.488,.036,.06)]
        rows=[]
        for y,a,b in smooth(layers,5):
            row=[]
            for j in range(80):
                t=j*tau/80;x=a*cos(t);z=b*sin(t)
                swell=exp(-((abs(x)-.219)/.15)**2-((y-1.044)/.109)**2)
                if z<0:z-=.053*swell+.026*exp(-(x/.13)**2-((y-1.12)/.096)**2)
                z+=.025*(y-1.194)
                row.append((x,y,z))
            rows.append(row)
        def gradient(p):
            x,y,z=p
            line=1.143- .031*exp(-(x/.139)**2)-.044*(abs(x)/.46)**6
            return mix(orange,'ffe4ba',ease((line+.023-y)/.052)*ease((.076-z)/.239))
        mesh(rows,gradient)
        for s in [-1,1]:
            # Cup the ear, leaving the salmon inset within a rolled outer lip.
            rows=[]
            for z,u in smooth([(-.018,.06),(-.032,.5),(-.071,.783),(-.081,.853),(-.068,.952),(-.011,1),(.048,.92),(.087,.59),(.102,.05)],3):
                rows.append([(s*ear+.133*u*cos(t),earY+.137*u*sin(t),z+.041+s*.019*u*cos(t)) for t in [i*tau/30 for i in range(30)]])
            mesh(rows,lambda p:orange if p[2]>.028 else mix('f58c56',orange,ease((math.hypot(p[0]-s*ear,p[1]-earY)-.098)*64)))
            part='open'
            oval(s*ex,ey,-.382,.058,.061,.038,'361f0d',n=30,k=18)
            oval(s*ex-.016,ey+.023,-.417,.014,.014,.006,'fffae9',n=14)
            oval(s*ex+.018,ey-.023,-.414,.005,.005,.003,'ae7243',n=8)
            part='closed';arc(s*ex,ey,-.391,.045,-.016,ink,.006);part='face'
        loft(smooth([(nose-.032,.007,.01),(nose-.018,.033,.021),(nose+.01,.054,.029),(nose+.031,.047,.021),(nose+.039,.007,.008)]),'e88959',z=-.425,n=22)
        cord([(0,nose-.024,-.446,.0036),(0,mouth+.014,-.424,.0034)],ink)
        for s in [-1,1]:
            oval(s*.024,nose-.004,-.45,.007,.004,.003,'965133')
            sweep([(0,mouth+.014,-.424,.004),(s*.033,mouth-.002,-.425,.004),(s*.064,mouth+.001,-.427,.004),(s*.083,mouth+.021,-.43,.003)],ink)
        part='tail';bone='Flick'
        oval(0,.295,B*.867,.058,.054,.06,'ffd592',n=20,k=12)
    else:otherFace()

def otherFace():
    global part,bone
    bone='Head';part='face'
    white='fff0db';choco='623821';black='38231a'
    # Width, crown line, depth, exponent and cheek spread. The bounding
    # width of a beagle includes the ears, the width of a tiger the ruff.
    w,high,rz,power,cheeks={
    'snow':(.448,1.767,.38,.94,.107),'gecko':(.523,1.722,.395,.948,.178),
    'beagle':(.387,1.792,.362,.95,.113),'siam':(.427,1.648,.353,.957,.218),
    'sheep':(.313,1.371,.248,.899,.07),'giraffe':(.219,1.907,.223,.976,.085),
    'boy':(.326,1.722,.321,.813,.066),'girl':(.333,1.721,.329,.808,.061)}[kind]
    bottom=.864 if wool else chin
    cy=(high+bottom)*.5;ry=(high-bottom)*.5
    dz=-.157 if wool else 0
    # Sculpt in section space. The same analytic surface positions the whiskers,
    # pigment bands, brows and eyelids, including when viewed from the side.
    def width(v):
        a=w*(1-cheeks*v)
        if kind=='snow':
            a+=.079*exp(-((v+.343)/.72)**4)
            a+=sum(.047*exp(-((v-u)/.149)**2) for u in [-.04,-.336,-.635])
        return a
    def sculpt(x,y):
        def hill(x0,y0,dx,dy):
            return exp(-((abs(x)-x0)/dx)**2-((y-y0)/dy)**2)
        if kind=='beagle':
            return .023*hill(.204,ey-.071,.104,.124)
        if kind=='snow':
            return .182*hill(.089,nose-.089,.118,.117)+.035*hill(.173,mouth+.01,.074,.088)+.057*hill(.394,1.32,.126,.139)
        if kind=='siam':return .091*hill(.048,nose-.048,.079,.072)+.016*hill(.221,ey-.072,.111,.08)
        if kind=='gecko':return .071*hill(0,nose-.037,.263,.075)+.02*hill(.275,nose-.002,.131,.096)
        if human:return .017*hill(.193,ey-.058,.093,.074)
        return 0
    def surface(x,y,side=-1):
        v=min(1,max(-1,(y-cy)/ry));u=abs(x)/width(v)
        d=rz*(1-.113*v)*max(0,1-abs(v)**(2/power)-u**(2/power))**(power/2)
        if kind=='snow':
            d+=.051*ease((u-.49)*3)*ease(d*9)
            d+=.009*sin((y-1.23)*49)*ease((u-.55)*3)*ease(d*7)
        if side<0:
            d+=sculpt(x,y)*ease(d*8)
            if kind=='beagle':
                # The bridge and lower jaw need different curvature. Blend
                # a broad round muzzle into the original cheek cross-section.
                arch=max(0,1-(x/.224)**2-((y-1.193)/.148)**2)
                lip=.177+.284*sqrt(arch)+.011*exp(-((abs(x)-.082)/.047)**2)
                lip*=ease(arch*8)
                if arch:d=max(d,lip)+max(.054-abs(d-lip),0)**2/.216
        return dz+side*d
    def pos(t,a,inflate=0):
        v=sp(sin(t),power);u=abs(cos(t))**power
        x=width(v)*u*sp(cos(a),power)
        y=cy+ry*v
        side=1 if sin(a)>0 else -1
        z=surface(x,y,side)
        return (x+inflate*u*cos(a),y+inflate*v,z+inflate*u*sin(a))
    def colour(p):
        x,y,z=p
        if kind=='siam':
            d=sqrt((x/.313)**2+((y-1.321)/.247)**2)
            return mix('f5c99c','6a3925',ease((1.245-d)*1.63)*min(1,max(0,-z*9)))
        if kind=='gecko':return mix('ffbe53','ffe1b5',ease((1.386-y)*8.2))
        if kind=='beagle':
            line=.053+.038*ease((y-1.461)*3.1)+.107*ease((1.379-y)*7.6)
            arc=1.141+.185*exp(-(x/.161)**2)+.059*(x/.32)**2
            return mix('e69544',white,max(ease((line+.012-abs(x))*44),ease((arc+.022-y)*23)*ease(-z*6)))
        return 'Skin'
    n,k=(112,68) if kind in ('snow','beagle','siam') else (88,48)
    mesh([[pos((j/k-.5)*3.132,tau*i/n) for i in range(n)] for j in range(k+1)],colour)
    def stripe(coords,side=-1):
        rows=[]
        for x,y,b in coords:
            row=[]
            for i in range(8):
                a=tau*i/8;v=y+b*cos(a)
                row.append((x,v,surface(x,v,side)+side*(.005+.0048*sin(a))))
            rows.append(row)
        mesh(rows,dark)
    if kind=='giraffe':
        bone='Spine'
        profile=smooth([(.991,.119,.115),(1.109,.116,.109),(1.378,.092,.092),(1.552,.094,.098),(1.604,.116,.119)])
        loft(profile,'Skin',w=joint('Head','Spine',1.505,.189))
        for i in range(11):
            a=-pi/2+i*2.408;y=1.084+i*.041;u=.084+.046*(1.59-y)
            rows=[]
            for j in range(12):
                h=j/11*1.996-.998;b=y+.065*h;rad=.094+.053*max(0,1.412-b)
                rows.append([((rad+.002+.006*sin(t))*cos(a+.53*sqrt(1-h*h)*cos(t)),b,(rad+.002+.006*sin(t))*sin(a+.53*sqrt(1-h*h)*cos(t))) for t in [q*tau/10 for q in range(10)]])
            mesh(rows,'b8601b',joint('Head','Spine',1.505,.18))
        bone='Head'
        loft([(y,a,b,0,d) for y,a,b,d in smooth([(1.505,.047,.032,-.199),(1.524,.107,.089,-.22),(1.573,.136,.124,-.23),(1.637,.126,.12,-.23),(1.684,.086,.085,-.211),(1.696,.016,.034,-.201)],4)],'ffdfaf',n=36)
        sweep([(x,1.544+.017*(x/.069)**2,-.339+.011*(x/.069)**2,.0027) for x in [-.069,-.037,0,.037,.069]],'ae6734')
        oval(0,1.869,-.143,.071,.041,.033,'bf681e',n=20)
        for i in range(7):
            a=.08+i*.491;y=1.724+.059*sin(3*i)
            oval(.171*cos(a),y,.171*sin(a),.052,.057,.051,'b56119',n=18)
    if wool:
        # Polar cut for the face opening, then sweep over the temples to the
        # back. Travelling lobes share their valleys and the same normals.
        rings=[]
        profile=[(-.16,.235,.156,1.102,.00),(-.246,.266,.179,1.101,.009),(-.238,.312,.241,1.125,.012),
                 (-.343,.397,.306,1.142,.042),(-.166,.408,.314,1.169,.031),(-.034,.411,.327,1.196,.038),
                 (.137,.412,.356,1.218,.043),(.276,.386,.316,1.213,.042),(.369,.316,.257,1.207,.035),
                 (.398,.217,.169,1.2,.034),(.409,.006,.006,1.201,0)]
        for j,(z,rx,span,mid,amp) in enumerate(smooth(profile,6)):
            row=[]
            for i in range(112):
                a=i*tau/112
                phase=.53*sin(3*a+z*5)+.16*cos(a*4+1)
                lobes=.52*cos(8*a+phase-1.5)*cos(j*.164)+.36*cos(j*.35+sin(3*a))+.13*sin(5*a-j*.19)
                r=amp*(lobes-.57)
                x=(rx+r)*cos(a)
                y=mid+(span+r)*sin(a)
                row.append((x,y,z+(.022 if j>41 else -.016)*lobes*min(1,amp/.03)))
            rings.append(row)
        mesh(rings,'ffebd0')
        # Fringe curls tuck into the continuous fleece behind the cheek.
        for j in range(10):
            a=(j+.49)*tau/10
            if sin(a)>.48:continue
            x=.373*cos(a);y=1.128+.309*sin(a)
            oval(x,y,-.273+.057*cos(a)**2,.143,.139,.144,cream,n=23,k=15)
        for z,rx,ryLock,count,phase in [(-.061,.354,.265,9,.28),(.152,.341,.253,9,.73),(.304,.225,.174,6,.21)]:
            for j in range(count):
                a=tau*(j+phase)/count
                radius=.168+.009*sin(3.17*j+phase)
                oval(rx*cos(a),1.199+ryLock*sin(a),z,radius,radius*.978,radius*.971,cream,n=19,k=13)
        oval(0,1.215,.341,.173,.168,.166,cream,n=22,k=14)
        for x,y,z,r0 in [(-.264,1.303,-.242,.163),(-.086,1.353,-.289,.167),(.101,1.389,-.265,.171),(.247,1.282,-.249,.154),(.021,1.507,-.101,.131)]:
            oval(x,y,z,r0,.923*r0,.894*r0,cream,n=25,k=16)
    if human:hair()
    for s,l in [(-1,'L'),(1,'R')]:
        part='face';bone='Head'
        if kind=='snow':
            for j in range(3):
                y0=1.411-j*.112;left=.292-.010*j;right=[.466,.49,.426][j]
                for side in (-1,1):
                    stripe([(s*(left+(right-left)*u),y0+.074*(u-.412)**2+.029*u*(2*u-1),.028*sin(pi*u)**.703+.001) for u in [i/24 for i in range(25)]],side)
            oval(s*.325,1.666,.038,.129,.16,.115,dark,-s*.28,n=28,k=18)
            oval(s*.325,1.666,-.011,.088,.107,.089,white,n=24,k=14)
            for j in range(3):
                y=1.516+j*.073
                stripe([(s*.218*i/14*(1-.242*j),y+.062*sin(i*.165),.003+.028*(1-i/14)) for i in range(15)])
            for j in range(4):
                y=1.235+j*.136
                stripe([(s*.288*i/12*(1-.065*j),y-.079*sin(i*.15),.002+.052*(1-i/12)) for i in range(13)],1)
            for i,j in [(0,0),(.024,-.026),(-.007,-.046)]:
                x=s*(.167+i);y=1.251+j
                oval(x,y,surface(x,y)-.003,.007,.007,.008,dark,n=9,k=6)
        if kind=='siam':
            loft(smooth([(1.358,.084,.071,0,0),(1.425,.156,.122,0,0),(1.568,.153,.134,s*.026,0),(1.724,.091,.083,s*.085,0),(1.811,.043,.047,s*.128,0),(1.833,.006,.014,s*.139,0)]),choco,s*.263,.035)
            loft(smooth([(1.449,.077,.024,0,0),(1.552,.093,.043,s*.012,0),(1.697,.059,.031,s*.069,.038),(1.78,.006,.01,s*.109,.069)]),'c78371',s*.279,-.082)
            for j in range(3):
                x=s*(.084+.019*(j%2));y=nose-.028-.017*j
                oval(x,y,surface(x,y)-.004,.006,.006,.006,ink,n=10,k=6)
        if kind=='beagle':
            bone='Flop'+l
            # Taper the root towards the temple, cupping the long lower lobe.
            profile=[(.932,.005,.011,.034,-.037),(.95,.061,.067,.031,-.04),(1.002,.101,.119,.039,-.043),
                (1.089,.119,.171,.048,-.043),(1.21,.124,.202,.043,-.044),(1.35,.109,.192,.013,-.033),
                (1.519,.088,.155,-.039,0),(1.613,.068,.113,-.077,.029),(1.667,.04,.075,-.124,.035),(1.688,.005,.008,-.167,.023)]
            loft([(y,a,b,s*dx,d) for y,a,b,dx,d in smooth(profile,4)],'a8582d',s*.384,-.058,n=34,e=.961)
            bone='Head'
        if kind in ('beagle','siam'):
            def brow(t):
                x=ex+.077*t
                y=ey+(.211 if kind=='beagle' else .193)-.047*t*t-.009*t
                return (s*x,y,surface(x,y)-.003,.006+.012*(1-t*t))
            cord([brow(j/12) for j in range(-12,13)],'61341c',12)
        if kind=='giraffe':
            sweep([(s*.079,1.845,0,.041),(s*.095,1.94,0,.034),(s*.111,2.001,0,.031)],'Skin',16)
            oval(s*.111,2.002,0,.056,.057,.052,'9b4813',n=20,k=13)
            rows=[]
            for u in [i/22 for i in range(23)]:
                a=.147+.321*u;b=.052*(1-u)+.071*sin(pi*u)**.71
                rows.append([(s*a,1.757+.03*u+b*cos(t),.02+(.049+.021*cos(t*2))*sin(t)*(.5+sin(pi*u))*(1-u**4)) for t in [i*tau/24 for i in range(24)]])
            mesh(rows,lambda p:'ffdb98' if p[2]<-.001 and abs(p[1]-1.77)<.066 else 'ffb53e')
            oval(s*.035,1.615,-.353,.011,.022,.007,ink,n=12)
            oval(s*.166,1.625,-.089,.025,.033,.017,'b05a1e',n=18)
            sweep([(s*.074,1.81,-.187,.011),(s*.11,1.821,-.16,.015),(s*.145,1.806,-.137,.007)],'a45218')
        if wool:
            oval(.449*s,1.054,-.16,.149,.088,.089,'c08760',-s*.443,n=24,k=14)
            for j in range(3):oval(s*(.201+.024*(j%2)),.99-.017*j,surface(.201+.024*(j%2),.99-.017*j)-.005,.008,.008,.006,'82421e',n=8,k=5)
        if human:
            oval(s*.333,earY,-.029,.106,.112,.098,'Skin',n=26,k=16)
            oval(s*.35,earY,-.109,.06,.055,.027,'eaab7d',n=20)
            oval(s*.349,earY-.013,-.127,.043,.033,.016,'Skin')
            if s<0:
                if kind=='boy':
                    # Fit the dressing to the cheek instead of a tangent plane.
                    rows=[]
                    for i in range(17):
                        t=(i-8)/8;x=-.166+t*.054;row=[]
                        for j in range(16):
                            a=j*tau/16;y=1.194-.026*t+cos(a)*.019*(1-.847*abs(t)**8)
                            row.append((x,y,surface(x,y)-.004-.007*sin(a)))
                        rows.append(row)
                    mesh(rows,white)
                else:
                    for j in range(3):
                        x=-.18-.022*(j%2);y=1.228-.017*j
                        oval(x,y,surface(x,y)-.002,.008,.008,.006,'ac4a1b',n=12,k=8)
        eyes(s,surface)
    if kind=='gecko':
        rng=random.Random(771);points=[]
        for _ in range(550):
            u=rng.uniform(-.48,1.49);a=rng.uniform(0,tau);v=Vector(pos(u,a));size=rng.uniform(.018,.052)
            if v.z<-.11 and (abs(v.x)<.357 and v.y<1.521 or abs(v.x)<.164 and v.y<1.582):continue
            if any((v-q).length<t+size+.023 for q,t in points):continue
            points.append((v,size))
            rows=[]
            for i in range(9):
                q=i/8*1.994-.997
                rows.append([pos(u+size*q/ry,a+size*sqrt(1-q*q)*cos(t)/max(.143,w*cos(u)),.003+.004*sin(t)) for t in [j*tau/10 for j in range(10)]])
            mesh(rows,'563529')
        for s in [-1,1]:oval(s*.052,nose,surface(.052,nose)-.004,.013,.016,.006,choco,-s*.3)
        sweep([(x,mouth+.042*(x/.213)**4,surface(x,mouth+.042*(x/.213)**4)-.006,.004) for x in [i*.0213 for i in range(-10,11)]],choco,steps=2)
    elif kind!='giraffe':
        z={'snow':-.455,'beagle':-.448,'siam':-.382}.get(kind,surface(0,nose)-.004)
        if wool or human:
            oval(0,nose,z,.024,.016,.018,'Skin')
            sweep([(u*.041,mouth+.021*u*u,surface(u*.041,mouth+.021*u*u)-.009,.004) for u in [-1,-.5,0,.5,1]],ink)
        else:
            scale={'siam':.758,'beagle':1.09,'snow':1.026}[kind]
            z=surface(0,nose)-(.029 if kind=='beagle' else .041 if kind=='snow' else .02)
            profile=[(-.049,.006,.011),(-.03,.035,.031),(-.009,.061,.037),(.017,.066,.036),(.035,.045,.024),(.04,.012,.009)]
            loft([(nose+y*scale,a*scale,b*scale,0,-y*.37) for y,a,b in smooth(profile)],'4b3024',z=z,n=32)
            def line(x,y,r):return (x,y,surface(x,y)-.0045-max(0,z*-1+surface(x,y))*ease((y-nose+.045)/.032),r)
            cord([line(0,nose+(.022+mouth-nose)*i/12,.0031) for i in range(13)],ink)
            for s in [-1,1]:
                oval(s*.034*scale,nose-.008,z-.033*scale,.009,.006,.006,'281a15',n=12,k=7)
                def smile(t):
                    u=1 if kind=='beagle' else .712 if kind=='snow' else .89
                    return line(s*t*scale*.134,mouth+.022*(1-t)**3+u*.047*t**4-.004*sin(pi*t),.0035-.0027*t**4)
                cord([smile(i/24) for i in range(25)],ink,8)
    if not (human or wool):
        part='tail';bone='Flick'
        def band(p):
            x,y,z=p
            if kind=='beagle':return white if y>.483 else 'ae602d'
            if kind in ('gecko','snow'):
                phase=(z-B+.42*abs(x)+.68*max(0,y-hip+.145))
                return (ink if kind=='gecko' else dark) if (phase+.048)%.245 <.127 else white
            return choco
        if kind=='giraffe':
            sweep([(0,.632,.139,.028),(.013,.554,.216,.023),(.062,.466,.222,.021),(.067,.429,.228,.011)],'Skin',12)
            oval(.064,.443,.228,.036,.057,.037,'ac5219')
        else:
            radius={'gecko':.142,'snow':.078,'siam':.035,'beagle':.045}[kind]
            sign=-1 if kind in ('gecko','snow','beagle') else 1
            tip={'gecko':.519,'snow':.536,'siam':.806,'beagle':.603}[kind]
            reachZ=.217 if kind=='snow' else .282 if kind=='gecko' else .3
            if kind=='beagle':
                sweep([(0,.454,.153,.039),(-.02,.376,.247,.052),(-.049,.344,.369,.056),(-.091,.373,.466,.054),(-.132,.447,.537,.049),(-.148,.533,.559,.039),(-.149,.596,.558,.009)],band,20,steps=8)
                return
            sweep([(0,hip-.017,B*.673,radius*.618),(.044*sign,hip-.105,B+.035,radius*.882),(.152*sign,hip-.184,B+reachZ*.612,radius*1.12),
                (.258*sign,hip-.161,B+reachZ*.92,radius),(.314*sign,tip-.052,B+reachZ*1.067,radius*.774),(.312*sign,tip,B+reachZ*1.08,radius*.483),(.298*sign,tip+.018,B+reachZ*1.073,.004)],band,22,steps=10)


def eyes(s,surface):
    global part
    ew,eh={'snow':(.119,.108),'gecko':(.145,.114),'siam':(.131,.101),'beagle':(.092,.114),
           'boy':(.094,.078),'girl':(.096,.082),'giraffe':(.077,.067),'sheep':(.094,.082)}[kind]
    def lid(t):
        return {'snow':.031+.012*t,'gecko':.038+.045*t-.017*t*t,'siam':.073+.061*t-.019*t*t,
        'beagle':.12,'boy':.031+.036*t,'girl':.028+.034*t,'sheep':.029,'giraffe':.026-.002*t}[kind]
    part='open'
    def depth(u,y):
        return surface(ex+u,y)-.006-(.042 if kind=='beagle' else .034 if kind=='siam' else .024)*max(0,1-(u/ew)**2-((y-ey)/eh)**2)
    def lens(size,h,dx,offset,m):
        rows=[]
        for i in range(25):
            u=.999*(i/12-1);a=dx+u*size;t=a/ew
            lo=-h*sqrt(1-u*u);hi=max(lo+.0001,min(-lo,lid(t)))
            row=[]
            for j in range(14):
                angle=tau*j/14;y=ey+lo+(hi-lo)*(.5+.5*cos(angle))
                row.append((s*(ex+a),y,depth(a,y)+offset+.005*sqrt(1-u*u)*sin(angle)))
            rows.append(row)
        mesh(rows,m)
    lens(ew,eh,0,0,'ffc351' if kind=='gecko' else 'fff7ed')
    dx=ew*(-.252 if kind in ('beagle','siam') else -.134 if human else -.091)
    size,h={'beagle':(.596,.755),'siam':(.581,.92),'snow':(.65,.79),'gecko':(.239,.897),'giraffe':(.621,.82),'sheep':(.542,.803)}.get(kind,(.522,.79))
    lens(ew*size,eh*h,dx,-.008,'Iris')
    pupil=ew*({'gecko':.195,'siam':.318,'beagle':.408,'snow':.339}.get(kind,.423))
    lens(pupil,eh*(.82 if kind=='gecko' else .539),dx,-.015,'271a16')
    if kind in ('siam','beagle','girl','boy','snow'):
        x=dx-.015*s;y=ey+(.032 if kind=='beagle' else .017)
        hi=.014 if kind in ('beagle','siam') else .003
        oval(s*(ex+x),y,depth(x,y)-.021,hi,hi*1.11,.004,'fff6dc',n=10,k=6)
    def line(u):
        y=ey+min(lid(u),eh*sqrt(max(0,1-u*u)))
        return (s*(ex+ew*u),y,depth(ew*u,y)-(.014 if abs(u)<.83 else .005),.003+(.011 if kind=='siam' else .0016 if kind=='beagle' else .002)*(1-u*u))
    sweep([line(i*.1) for i in range(-10,11)],ink,8,steps=2)
    if kind in ('snow','gecko','sheep','giraffe'):
        rows=[]
        for j in range(25):
            t=(j/12-1)*.999;u=t*ew;lo=lid(t);hi=max(lo+.002,(eh+.039)*sqrt(1-t*t))
            row=[]
            for i in range(16):
                a=i*tau/16;y=ey+lo+(hi-lo)*(.5+.5*cos(a))
                row.append((s*(ex+u),y,depth(u,y)-.008+.019*sqrt(1-t*t)*sin(a)))
            rows.append(row)
        mesh(rows,'Skin')
    if human and s<0:
        sweep([(s*(ex-.08),ey+.044,surface(ex-.08,ey+.044)-.013,.004),
               (s*(ex-.059),ey+.041,surface(ex-.059,ey+.041)-.015,.006),
               (s*(ex-.017),ey+.069,surface(ex-.017,ey+.069)-.014,.004)],ink)
    part='closed'
    sweep([(s*(ex+ew*u),ey+.029*(1-u*u),surface(ex+ew*u,ey+.029*(1-u*u))-.009,.009-.004*u*u)
        for u in [-.84,-.52,0,.52,.84]],ink)
    part='face'


def hair():
    global part
    part='fringe'
    loft([(y,a,b,0,z) for y,a,b,z in smooth([(1.269,.203,.159,.145),(1.421,.347,.281,.076),(1.565,.381,.349,.026),(1.697,.318,.302,.03),(1.776,.198,.177,.024),(1.81,.024,.03,.015)],4)],'Hair',n=48)
    for x,y,z,a,b,t in [(-.252,1.552,-.173,.099,.157,.334),(-.161,1.537,-.239,.084,.158,-.884),
       (.019,1.582,-.273,.105,.176,-.985),(.19,1.541,-.222,.105,.164,-.746),(.295,1.516,-.123,.066,.142,-.188)]:
        loft([(y+b*v,a*r,.103*r,x+b*v*sin(t)+.019*v*v,z+.052*v*v-.016*r) for v,r in smooth([(-1,.022),(-.871,.425),(-.511,.82),(.117,1),(.745,.656),(1,.08)])],'Hair',n=22)
    for k in ('short','bob','braid'):
        part=k
        for i in range(9):
            t=pi*(i-.343)/7.31
            x=.262*cos(t);z=.225*sin(t)+.055
            if k=='bob':
                sweep([(x*.914,1.621,z,.121),(x,1.386,z,.14),(x*1.06,1.221,z,.136),
                (x*1.254,1.167,z+.038,.107),(x*1.641,1.227,z+.07,.021)],'Hair',24,steps=6)
            else:oval(x,1.414+.022*cos(3*t),z,.118,.225,.131,'Hair',n=18,k=13)
        if k=='braid':
            for j in range(6):oval(.032*(-1)**j,1.515-j*.092,.392,.106-j*.01,.091,.091,'Hair',(-1)**j*.51)
    part='goggles'
    sign=-1 if kind=='boy' else 1
    sweep([(sign*.135,1.762,.043,.076),(sign*.176,1.846,.053,.073),(sign*.12,height-.016,.047,.016)],'Hair',20)
    if kind=='boy':oval(-.287,1.683,.071,.101,.064,.074,'Hair',.35)
    navy='1c3679'
    # An open strap ends at the two buckles. A full circumference would
    # cut across the fringe between the brow and the blue visor.
    straps=[]
    for i in range(65):
        a=-.52+(pi+1.04)*i/64
        straps.append([((.397+.009*cos(q))*cos(a),1.56+.041*sp(sin(q),.5)+.037*max(0,-sin(a)),(.401+.009*cos(q))*sin(a)) for q in [j*tau/12 for j in range(12)]])
    mesh(straps,navy)
    rows=[];rim1=[];rim2=[]
    for j in range(39):
        t=j/19-1;x=.316*t;z=-.442+.144*t*t
        y=1.609+.058*exp(-53*t*t)-.066*t*t;hi=1.781-.144*t*t
        rows.append([(x,y+(hi-y)*(.5+.5*cos(a)),z+(.048-.038*t*t)*(cos(a)+.95)+.017*sin(a)) for a in [q*tau/16 for q in range(16)]])
        rim1.append((x,y,z,.009));rim2.append((x,hi,z+.094-.071*t*t,.008))
    mesh(rows,'Lens');cord(rim1,cobalt);cord(rim2,cobalt)
    for s in [-1,1]:
        sweep([(s*.318,1.641,-.272,.018),(s*.316,1.547,-.301,.023),(s*.391,1.569,-.087,.021)],navy)
        oval(s*.321,1.589,-.283,.029,.061,.039,cobalt,-s*.1,.55)
        oval(s*.173,1.672,-.386,.011,.044,.009,'f6e9dc',-.43)

def accessories():
    global part,bone
    bone='Head'
    for part,m in [('beanie','964534'),('beret','934d43'),('cap','405273'),('pilotHat','263046'),('bucket','c19b71'),('roll',cream)]:
        if kind=='giraffe':
            # A narrow pillbox and visor sit between the ossicones.
            if part not in ['cap','pilotHat']:continue
            a=.055;d=.155
        else:a=cap;d=max(.21,cap*.97)
        if kind=='siam' and part in ('beanie','bucket','beret'):continue
        base=crown-min(.137,a*.43)
        if human:a=.411;d=.423;base=crown-.137
        if kind=='giraffe':base=crown-.022
        if street:base=crown-.046 if kind=='leopard' else crown-.073
        if part=='roll':a=min(a,.133);d=.131;base=crown-.035
        loft([(base,a,d),(base+.024,a*1.036,d*1.034),(crown,a*(1.09 if part in ('pilotHat','beret') else .96),d),
            (crown+.058,a*.91,d*.91,.041 if part=='beret' else 0,0),
            (crown+(.138 if part=='beanie' else .081),a*.52,d*.49),(crown+(.155 if part=='beanie' else .087),.015,.03)],m,z=.036 if kind in ['boy','girl'] else 0,n=32)
        if part=='beanie':oval(0,base+.039,.024,a*1.081,.057,d*1.09,m,e=.53,n=30)
        if part=='bucket':oval(0,base,0,a*1.25,.033,d*1.3,m,e=.89,n=32)
        if part in ('pilotHat','cap'):
            oval(0,base+.015,-d*.85,a*.93,.021,d*.68,'232334' if part=='pilotHat' else m,n=26)
            if part=='pilotHat':
                oval(0,base+.048,0,a*1.049,.009,d*1.06,gold,n=30)
                oval(0,base+.088,-d,.027,.028,.013,gold)
        if part=='beret':oval(.017,crown+.091,0,.016,.028,.016,m)
        if part=='roll':cord([(a*.78,crown,0,.025),(a+.049,crown-.112,-.012,.031)],cream)
    for part,m in [('headset','79503d'),('aviator','293541')]:
        if kind in ('giraffe','siam','snow','hamster','sheep'):continue
        x=cheek+.063 if kind!='beagle' else .587
        y=ey if street else earY
        sweep([(x*cos(t),y+(crown-y+.044)*sin(t),earZ,.027) for t in [i*pi/16 for i in range(17)]],m)
        for s in [-1,1]:
            oval(s*x,y,earZ,.069,.133,.112,'383133',e=.71)
            oval(s*(x+.045),y,earZ,.039,.114,.095,m,e=.67)
            oval(s*(x+.074),y,earZ,.011,.045,.036,gold)
        if part=='aviator':
            sweep([(x,y,-.056,.012),(x-.028,y-.08,-.229,.009),(.16,y-.138,front-.04,.009)],m)
            oval(.151,y-.14,front-.04,.043,.025,.022,'242125')
    before=set(parts)
    bone='Spine'
    for part,m in [('scarf','963e36'),('silk','f0b06d'),('tie','354063'),('bow','91413b')]:
        y=1.139 if kind=='giraffe' else 1.028
        if part in ('scarf','silk'):
            a=.145 if kind=='giraffe' else .189
            oval(0,y,0,a,.063 if part=='scarf' else .035,a,m,e=.68,n=26)
            sweep([(.04,y,-a,.038),(.087,1.002,-B-.032,.034),(.123,.826 if part=='scarf' else .932,-B-.018,.029)],m)
        if part=='tie':
            sweep([(0,1.014,-B-.018,.022),(0,.961,-B-.02,.012),(0,.816,-B-.022,.033),(0,.781,-B-.019,.004)],m)
        if part=='bow':
            for s in [-1,1]:oval(s*.042,.981,-B-.021,.043,.032,.018,m,e=.78)
            oval(0,.981,-B-.031,.023,.024,.016,gold)
    part='badge';oval(-A*.49,.884,-B-.017,.033,.034,.012,gold)
    for part,m in [('pack','955031'),('college','2c544c'),('case','3e475b'),('satchel','7d4831'),('weekend','b47133')]:
        small=part in ('case','satchel')
        z=B+(.137 if roundbody else .084)
        if small:
            sweep([(-A*.83,1.011,.016,.018),(-.117,.984,-B-.028,.017),(.095,.839,-B-.026,.017),(A*.76,.793,-B,.017),
            (A,.761,-.018,.017),(A*.71,.826,B,.019),(-.124,.982,B,.018),(-A*.83,1.011,.016,.018)],m)
        else:
            for s in [-1,1]:
                sweep([(s*.11,.762,z,.021),(s*A*.81,.81,-.005,.019),(s*A*.688,.921,-B*.836,.022),(s*A*.63,1.033,-.069,.022),(s*.131,1.043,.058,.024),(s*.12,.958,z,.022)],m)
        x=A*.44 if small else 0;y=.842 if small else .866
        a=.14 if small else .176;b=.103 if small else .154
        oval(x,y,z,a,b,.093,m,e=.52,n=20)
        oval(x,y+.038,z+.081,a*.95,b*.53,.024,m,e=.48)
        oval(x,y-.063,z+.089,a*.78,.044,.023,m,e=.48)
        for s in [-1,1]:
            oval(x+s*a*.55,y+.018,z+.109,.015,.068,.009,'64412e',e=.47)
            oval(x+s*a*.55,y,z+.12,.016,.016,.005,gold,e=.55)
        if part in ('case','weekend'):
            sweep([(x-.049,y+b,z,.011),(x-.041,y+b+.026,z,.01),(x+.041,y+b+.026,z,.01),(x+.049,y+b,z,.011)],ink)
    for name in set(parts)-before:
        vs=parts[name][0]
        for i,(x,z,y) in enumerate(vs):
            # Map the harness to the actual collar, preserving pocket thickness.
            q=(y-.688)/.36
            newH=H+(N-H)*q
            if name in ('scarf','silk','tie','bow'):newH+=.018
            if z<0 and y<.84:newH=max(H+.058,newH)
            if name in ('pack','college','weekend') and z<0:newH+=.012
            vs[i]=(x,z,newH)

def rebind():
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    def place(name,head,tail):
        b=rig.data.edit_bones[name]
        b.use_connect=False
        b.head=(head[0],-head[2],head[1]);b.tail=(tail[0],-tail[2],tail[1])
    place('Hip',(0,hip,0),(0,hip+.08,0))
    place('Spine',(0,hip+.08,0),(0,N-.02,0))
    headY=1.41 if kind=='giraffe' else N-.02
    place('Head',(0,headY,0),(0,headY+.116,0))
    place('Flick',(0,hip-.03,B*.81),(0,hip+.039,B*.81))
    for s,l in [(-1,'L'),(1,'R')]:
        place('Arm'+l,(s*shoulder,armY,0),(s*(wrist-.03),elbow,pawZ*.647))
        place('Forearm'+l,(s*(wrist-.03),elbow,pawZ*.647),(s*wrist,C,pawZ))
        place('Hand'+l,(s*wrist,C,pawZ),(s*wrist,C-.077,pawZ-.029))
        place('Thigh'+l,(s*legX,hip,0),(s*legX,knee,-.013))
        place('Shin'+l,(s*legX,knee,-.013),(s*legX,.09,.012))
        place('Foot'+l,(s*legX,.09,.012),(s*legX,.056,-.157))
        place('Flop'+l,(s*ear,earY+.09,earZ),(s*ear,earY+.144,earZ))
    bpy.ops.object.mode_set(mode='OBJECT')
    rig['character']=kind;rig['stride']=gait;rig['height']=height
    rig['seatBase']=.424
    rig.animation_data_create()
    clips=[('Idle',None,'idle',48),('Walk',None,'walk',20 if pet else 24),('CabinWalk',None,'walk',22),('Turn',None,'walk',28),('Align',None,'align',8),('CabinSitDown','CHAIR','in',26)]
    for typ,names,steps in [('CHAIR',('SitDown','Study','StandUp'),22),('TOILET_SEATED',('ToiletSitDown','ToiletStudy','ToiletStandUp'),24),('SQUAT',('SquatDown','SquatStudy','SquatUp'),30)]:
        clips.extend([(names[0],typ,'in',steps),(names[1],typ,'rest',48),(names[2],typ,'out',steps)])
    clips.extend([(a,'CHAIR','rest',48) for a in ['Type','Read','Write']])
    sc.render.fps=24;sc.frame_start=0
    sit=.424+(hip-.176 if roundbody else hip-.213 if wool else B*.734)
    options={'stride':gait,'short':pet,'sit':sit}
    for name,typ,mode,count in clips:
        action=bpy.data.actions.new(name);rig.animation_data.action=action
        prev={}
        for idx in sorted(set(range(0,count,2 if mode not in ('idle','rest') else 6))|{count}):
            t=idx/count;phase=t*tau;f=ease(t)
            v=f if mode=='in' else 1-f if mode=='out' else 1 if mode=='rest' else 0
            mats=make_pose(rig,typ,v,phase if mode in ('idle','rest','walk') else 0,mode=='walk',sin(pi*t) if mode=='align' else 0,name,options)
            for pb in rig.pose.bones:
                k=pb.name
                if k not in mats:continue
                bind=pb.bone.matrix_local
                local=mats[pb.parent.name]@pb.parent.bone.matrix_local.inverted()@bind if pb.parent else bind
                loc,q,_=(local.inverted()@mats[k]).decompose()
                if k in prev:q.make_compatible(prev[k])
                prev[k]=q.copy();pb.location=loc;pb.rotation_mode='QUATERNION';pb.rotation_quaternion=q
                for field in ('location','rotation_quaternion'):pb.keyframe_insert(data_path=field,frame=idx,group=k)
        action.use_fake_user=True
    rig.animation_data.action=bpy.data.actions['Idle'];sc.frame_set(0)

colors=dict(Skin='ffcb98',Top='3155ab',Hair='854326',Iris='49291c',Pants='b55727',Shoes='ffe4bf',Lens='65689c',Detail='ffffff')
def linear(h):return tuple(((c/255+.055)/1.055)**2.4 for c in bytes.fromhex(h))
mats={}
for key,h in colors.items():
    m=bpy.data.materials.new('Fit'+key);m.use_nodes=True
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value=(*linear(h),1)
    bs.inputs['Roughness'].default_value=.19 if key=='Lens' else (.43 if kind=='snow' else .74) if key=='Top' else .77 if key=='Pants' else .25 if key=='Iris' else .51
    if key=='Detail':
        node=m.node_tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Pigment'
        m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
    mats[key]=m

# Cylindrical UVs on every fitted piece. Vertex pigments carry markings without textures.
def bake():
    for name,(vs,fs,ws,cs) in parts.items():
        me=bpy.data.meshes.new(name);me.from_pydata(vs,[],fs);me.update()
        o=bpy.data.objects.new(kind+'_'+name,me);group.objects.link(o);o.parent=rig;o['part']=name
        bm=bmesh.new();bm.from_mesh(me)
        if street:bmesh.ops.triangulate(bm,faces=[face for face in bm.faces if len(face.verts)>4])
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(me);bm.free()
        roles=[c if c in colors else 'Detail' for c in cs]
        keys=sorted(set(roles))
        for k in keys:me.materials.append(mats[k])
        for f in me.polygons:f.use_smooth=True;f.material_index=keys.index(roles[f.vertices[0]])
        attr=me.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
        for i,c in enumerate(cs):attr.data[i].color=(*linear('ffffff' if c in colors else c),1)
        if street or name in ('face','shell','tail','sleeve','cap','pilotHat','shirt','varsity','zip','contrast','woolArm','trimSleeve','puffSleeve'):
            uv=me.uv_layers.new(name='Cut')
            for loop in me.loops:
                x,y,z=vs[loop.vertex_index];uv.data[loop.index].uv=(.5+math.atan2(x,y)/tau,z/2.22)
        groups={}
        for i,d in enumerate(ws):
            for k,w in d.items():
                if w<=0:continue
                if k not in groups:groups[k]=o.vertex_groups.new(name=k)
                groups[k].add([i],w,'REPLACE')
        o.modifiers.new('Atlas joints','ARMATURE').object=rig
    # Reconcile split normals across switchable garments. One shared tangent
    # field for all fabrics, just like the welded surface in the pattern.
    shell=bpy.data.objects[kind+'_shell'].data
    def normals(me):return [p.normal.copy() for p in me.vertices]
    mid=normals(shell);saved={}
    for (name,l),(rim,start) in seams.items():
        me=bpy.data.objects[kind+'_'+name].data
        if name not in saved:saved[name]=normals(me)
        for j,k in enumerate(rim):
            if name=='sleeve':
                mid[k]=(mid[k]+saved[name][start+j]).normalized()
            saved[name][start+j]=mid[k]
            assert (me.vertices[start+j].co-shell.vertices[k].co).length<1e-6
    shell.normals_split_custom_set_from_vertices(mid)
    for name,ns in saved.items():bpy.data.objects[kind+'_'+name].data.normals_split_custom_set_from_vertices(ns)
if street:streetFit.init(sys.modules[__name__])
rebind()
if '--street-kit' in sys.argv:
    import street_kit
    street_kit.export(sys.modules[__name__])
elif '--fashion' in sys.argv:
    import fashion
    fashion.build(sys.modules[__name__])
else:
    manifest={'sockets':anchors(),'face':[ex,ey,front,r,ear,earY,earZ,crown,cap,cheek],'body':[A,B,H,D,C,L],'height':height,'stride':gait,'version':'2.2.0'}
    if street:
        manifest['version']='2.3.0'
        streetFit.head()
    else:face()
    clothes();glasses();accessories();bake()
    if street:streetFit.fabric()
    f=out/(kind+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_tangents=street,export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True,export_vertex_color='ACTIVE')
    compact(f)
    manifest.update(parts=sorted(parts),sha256=hashlib.sha256(f.read_bytes()).hexdigest())
    (out/(kind+'.json')).write_text(json.dumps(manifest,indent=2)+'\n')
    print('Silhouette',kind,f.stat().st_size,flush=True)
    look={'croc':('493e38','66432c','352d29','racer','wideCargo','court','racerArm'),
          'leopard':('373438','536379','352d29','washed','wideDenim','court','washedArm'),
          'hamster':('858459','ffc271','c6602a','zip','puff','classic','puffSleeve'),
          'snow':('ac4835','423c39','3a3634','leather','cargo','classic','sleeve'),
          'gecko':('25474a','654633','355754','shirt','shorts','trainer','teeSleeve'),
          'siam':('ae849b','85715f','f9debb','shirt','shorts','classic','sleeve'),
          'beagle':('e5a426','313348','f9debb','varsity','shorts','trainer','contrast'),
          'girl':('3155ab','b55727','29498e','varsity','cargo','high','contrast'),
          'boy':('3155ab','b55727','ffe4bf','basic','cargo','classic','trimSleeve'),
          'sheep':('225847','fff0d7','573b2d','zip','shorts','classic','woolArm'),
          'giraffe':('344e88','ed9027','ffe4bf','shirt','cargo','classic','sleeve')}[kind]
    for k,h in {'Top':look[0],'Pants':look[1],'Shoes':look[2],'Iris':{'croc':'d28a20','leopard':'92843f','siam':'2665a1','snow':'85b6c8','gecko':'301c14'}.get(kind,'49291c'),'Skin':{'croc':'887c42','leopard':'f6ac49','snow':'fff0df','gecko':'ffc252','giraffe':'ffb536','sheep':'c68f67'}.get(kind,'ffcc9e')}.items():
        next(n for n in mats[k].node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'].default_value=(*linear(h),1)
    for ob in group.objects:
        if ob.type!='MESH':continue
        active=ob['part'] in {'core','face','open','tail','shell','fleece','short' if kind=='boy' else 'bob','goggles','fringe',*look[3:]}
        if wool and ob['part']=='shorts':active=False
        ob.hide_render=not active;ob.hide_set(not active)
    bpy.ops.wm.save_as_mainfile(filepath=str(out/(kind+'.blend')),compress=True)
