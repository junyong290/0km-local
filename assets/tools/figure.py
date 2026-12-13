"""Re-fit the original Atlas armature to the measured turnarounds. Blender 5.2.
Run from the repository with -- <kind>. Write to the review directory first.
All lengths are metres, +Y up and -Z forward in glTF. Blender axes are X,-Z,Y.
"""
import bpy,bmesh,math,json,sys,hashlib,random
from pathlib import Path
from math import pi,sin,cos,sqrt,tau,exp
from mathutils import Vector,Matrix
root=Path(__file__).resolve().parents[2]
out=root/'work/figure/build'
out.mkdir(exist_ok=True,parents=True)
sys.path.insert(0,str(Path(__file__).resolve().parent))
from pack_crew import compact
from cinematic_avatar import make_pose
kind=sys.argv[sys.argv.index('--')+1]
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
B={'hamster':.383,'sheep':.339,'snow':.271,'beagle':.239,'siam':.227,'gecko':.235,'giraffe':.164,'boy':.176,'girl':.168}[kind]
# Optical centre, crown, allowed millinery radius and temple width.
front,r,earZ,crown,cap,cheek={
'hamster':(-.43,.098,.04,1.478,.137,.456),'sheep':(-.413,.115,-.08,1.638,.354,.507),
'snow':(-.401,.117,.043,1.769,.179,.522),'gecko':(-.417,.146,.02,1.72,.407,.496),
'beagle':(-.393,.119,-.05,1.786,.334,.498),'siam':(-.379,.129,.044,1.646,.162,.423),
'boy':(-.384,.107,-.026,1.76,.377,.36),'girl':(-.39,.116,-.02,1.779,.393,.395),
'giraffe':(-.277,.088,.018,1.913,.199,.227)}[kind]
D=A-.24
sleeveR={'hamster':.132,'sheep':.128,'snow':.12,'gecko':.112,'siam':.109,'beagle':.115,'boy':.099,'girl':.1,'giraffe':.088}[kind]
wrist=reach-sleeveR*(.784 if pet else .887)
pawZ=-.278 if roundbody else -.188 if wool else -.079 if kind in ("snow","beagle","gecko","siam") else -.04
shoulder=min(wrist-.053,A*.868)
legX=fwidth*1.018
hip=.424 if roundbody else .451 if wool else H-.012
knee=(hip+.102)*.476
armY=N-.069
elbow=(C+armY)*.49
gait={'hamster':.53,'sheep':.605,'giraffe':1.045,'boy':1.01,'girl':1.056,'snow':.91,'siam':.798,'beagle':.846,'gecko':.862}[kind]
torso=joint('Spine','Hip',H+.104,.214)
handH=.074 if pet else .09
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
        x=ex;rx=min(x-.014,r*rad);ry=r*h;lift=.016 if kind=="giraffe" else .007
        # Curved temples rest above ears, bridge goes over the muzzle.
        for s in [-1,1]:
            path=[]
            for i in range(41):
                u=i*tau/40;t=sp(cos(u),e)
                path.append((s*(x+rx*t),ey+lift+ry*sp(sin(u),e),front+.017*t-(.099*max(0,-sin(u))**.56 if kind=='giraffe' else 0),thick if part!='reader' or sin(u)>0 else .002))
            cord(path,tone,8)
            if part in ['shade','visor']:
                oval(s*x,ey+lift,front+.003,rx,ry,.009,'283042' if part=='shade' else '556f89',e=e,n=26,k=12)
            end=ear+.016 if kind not in ('gecko','siam') else cheek-.036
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
        a=sleeveR*(.657 if pet else .793)
        # Tapered palm, inset finger furrows and tucked thumb.
        loft([(C+y*handH,a*u,a*v,0,pawZ+.011-max(-y,0)*.017) for y,u,v in smooth([(-1.63,.19,.23),(-1.57,.59,.58),(-1.34,.872,.774),(-.9,1,.928),(-.296,.855,.85),(.31,.69,.71)])],paw,x=x,n=20,e=.9)
        oval(x-s*a*.74,C-handH*.854,pawZ-.05,a*.37,handH*.54,a*.46,paw,-s*.36)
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
    loft([(row(t),A*u,B*v) for t,u,v in section],'Top',e=.9,n=48,w=torso,fold=.006)
    stripe(.069,min(.027,(N-H)*.053),'Top',.001)
    for part in ['sleeve','contrast','teeSleeve','trimSleeve','puffSleeve','woolArm']:
        if (part=='woolArm' and not wool) or (part=='trimSleeve' and not human) or (part=='puffSleeve' and not roundbody):continue
        for s,l in [(-1,'L'),(1,'R')]:
            bone='Arm'+l
            w=joint(bone,'Forearm'+l,elbow,.152)
            fabric=cream if part in ['woolArm','contrast'] else 'Top'
            if part=='woolArm':
                for u in range(3):
                    t=(u+.6)/3
                    oval(s*(wrist-(wrist-shoulder)*t),C-.021+(armY-C+.012)*t,-.032,.13,.11,.137,cream,n=21,k=14,w=w)
                continue
            if part=='teeSleeve':
                loft([(y,sleeveR*u,sleeveR*u,s*x,z) for y,u,x,z in smooth([(C-.021,.636,wrist,pawZ),(C+.028,.775,wrist,pawZ*.87),(elbow-.026,.671,wrist-.024,pawZ*.64),(elbow+.056,.438,wrist-.043,pawZ*.56)])],skin,n=20,w=w)
            short=part=='teeSleeve'
            end=elbow-.027 if short else C
            r0=sleeveR
            def panel(t):
                # The silhouette is a single variable cross-section, not a sphere at the shoulder.
                x=wrist-(.023 if short else 0)*(1-t)- (wrist-shoulder)*(.41*t+.70*t*t)-(.128 if pet else .068)*t**4
                return x,end+t*(N-end-.014),pawZ*(.629 if short else 1)*(1-max(t,0)**1.44)
            sections=[(-.01,.59),(.046,.825),(.102,.846),(.134,.812),(.19,.958),(.273,.979),(.338,.956),(.53,1.016),(.713,1.015),(.85,.861),(.932,.641),(.981,.369),(1,.067)]
            layer=[]
            for t,v in smooth(sections,3):
                x,y,z=panel(t)
                matRow=[]
                for j in range(24):
                    q=tau*j/24
                    radius=r0*v*(1+.012*cos(6*q+11*t)*sin(t*pi))
                    # Tilt the cuff, returning to a horizontal shoulder cap.
                    matRow.append((s*(x+cos(q)*radius),y+radius*cos(q)*.267*(1-t)**2,z+radius*sin(q)))
                layer.append(matRow)
            mesh(layer,fabric,w)
            x,y,z=panel(.076)
            oval(s*x,y,z,r0*.941,min(.037,(N-end)*.134),r0*.954,'Top',s*.248,e=.578,n=23,w=w)
            if part=='contrast':oval(s*x,y,z,r0*.961,.009,r0*.973,cream,s*.248,e=.54,n=20,w=w)
            if part=='sleeve' and kind=='siam':
                oval(s*x,y,z-r0*.913,.016,.015,.008,'ffdda6',n=12,k=8,w=w)
            if part=='trimSleeve':
                for a0 in [-.07,.07]:
                    sweep([(s*(x+u*(.56+a0)*r0),y,z-u*r0*(.845-a0*.6),.008) for t,u in sections[3:-1] for x,y,z in [panel(t)]],cream,7,w,2)
    bone='Spine'
    for part in ['basic','hood','coat','zip','varsity','leather','shirt','knit','denim','pilot','tee','star']:
        w=torso
        if part not in ('tee','knit','hood'):
            isZip=part in ('zip','basic') and not wool
            def tab(x,y):return (x,y,seam(x,y)-.008,.009)
            sweep([tab(0,row(i*.092+.016)) for i in range(11)],cream if isZip else 'Top',8,w,2)
            for s in [-1,1]:
                x=.019*s
                sweep([(x,row(i*.073+.03),seam(x,row(i*.073+.03)),.0022) for i in range(13)],'Top',6,w,2)
            if isZip:
                y=row(.826);z=seam(0,y)
                for j in range(24):
                    u=row(.032+j*.033)
                    oval(0,u,seam(0,u)-.017,.014,.0038,.0038,'efc98e',k=4,n=6,w=w)
                oval(0,y,z-.026,.022,.036,.01,'f2ce92',e=.48,w=w)
                oval(0,y-.013,z-.035,.011,.009,.004,'825632',e=.42,w=w)
            else:
                for j in range(4):
                    y=row(.112+j*.221)
                    for i in ([-1,1] if part=='pilot' else [0]):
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
                # Folded collars have a separate lower lapel.
                pts=[(.016,.798,.007),(.157,.878,.04),(.337,.932,.055),(.496,.838,.013)]
                sweep([(s*A*u,row(t),seam(A*u,row(t))-.014,r) for u,t,r in pts],'Top',14,w,5)
                if part in ('pilot','leather'):oval(s*A*.425,row(.885),seam(A*.425,row(.885))-.041,.013,.013,.009,cream,n=12,k=7,w=w)
        if part in ('shirt','denim','pilot','zip'):
            for s in ([1] if part=='shirt' else [-1,1]):
                x=s*A*.459;y=row(.343 if part=='zip' else .576);z=seam(x,y)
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
        layers=[(.821,.066,.108),(.839,.216,.228),(.872,.356,.298),(.929,.431,.357),(1.011,.462,.383),(1.083,.458,.394),(1.18,.423,.399),(1.292,.382,.377),(1.406,.298,.311),(1.471,.177,.207),(1.488,.036,.06)]
        rows=[]
        for y,a,b in smooth(layers,5):
            row=[]
            for j in range(80):
                t=j*tau/80;x=a*cos(t);z=b*sin(t)
                swell=exp(-((abs(x)-.219)/.15)**2-((y-1.044)/.109)**2)
                if z<0:z-=.042*swell+.023*exp(-(x/.13)**2-((y-1.12)/.096)**2)
                z+=.025*(y-1.194)
                row.append((x,y,z))
            rows.append(row)
        def gradient(p):
            x,y,z=p
            line=1.143-.053*exp(-(x/.139)**2)-.044*(abs(x)/.46)**6
            return mix(orange,'ffe4ba',ease((line+.023-y)/.052)*ease((.076-z)/.239))
        mesh(rows,gradient)
        for s in [-1,1]:
            # Cup the ear, leaving the salmon inset within a rolled outer lip.
            rows=[]
            for z,u in smooth([(-.018,.06),(-.032,.5),(-.071,.783),(-.081,.853),(-.068,.952),(-.011,1),(.048,.92),(.087,.59),(.102,.05)],3):
                rows.append([(s*ear+.133*u*cos(t),earY+.137*u*sin(t),z+.041+s*.019*u*cos(t)) for t in [i*tau/30 for i in range(30)]])
            mesh(rows,lambda p:orange if p[2]>.028 else mix('f58c56',orange,ease((math.hypot(p[0]-s*ear,p[1]-earY)-.098)*64)))
            part='open'
            oval(s*ex,ey,-.381,.057,.062,.044,'361f0d',n=30,k=18)
            oval(s*ex-.016,ey+.023,-.423,.014,.014,.006,'fffae9',n=14)
            oval(s*ex+.018,ey-.023,-.42,.005,.005,.003,'ae7243',n=8)
            part='closed';arc(s*ex,ey,-.391,.045,-.016,ink,.006);part='face'
        loft(smooth([(nose-.032,.007,.01),(nose-.018,.033,.021),(nose+.01,.054,.029),(nose+.031,.047,.021),(nose+.039,.007,.008)]),'e88959',z=-.425,n=22)
        cord([(0,nose-.024,-.446,.0036),(0,mouth+.014,-.415,.0034)],ink)
        for s in [-1,1]:
            oval(s*.024,nose-.004,-.45,.007,.004,.003,'965133')
            sweep([(0,mouth+.014,-.419,.004),(s*.033,mouth-.002,-.42,.004),(s*.064,mouth+.001,-.415,.004),(s*.083,mouth+.021,-.44,.003)],ink)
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
    'snow':(.443,1.771,.365,.94,.116),'gecko':(.525,1.722,.409,.936,.094),
    'beagle':(.374,1.79,.36,.884,.165),'siam':(.423,1.659,.344,.918,.197),
    'sheep':(.311,1.354,.245,.895,.036),'giraffe':(.219,1.911,.218,1,.063),
    'boy':(.327,1.713,.31,.771,.064),'girl':(.332,1.728,.322,.803,.038)}[kind]
    bottom=.864 if wool else chin
    cy=(high+bottom)*.5;ry=(high-bottom)*.5
    dz=-.146 if wool else 0
    def pos(t,a,inflate=0):
        v=sp(sin(t),power);u=abs(cos(t))**power
        return ((w+inflate)*u*sp(cos(a),power)*(1-cheeks*v),cy+(ry+inflate)*v,dz+(rz+inflate)*u*sp(sin(a),power)*(1-.113*v))
    def surface(x,y,side=-1):
        v=min(.998,max(-.998,(y-cy)/ry))
        return dz+side*rz*(1-.113*v)*max(0,1-abs(v)**(2/power)-abs(x/w/(1-cheeks*v))**(2/power))**(power/2)
    def colour(p):
        x,y,z=p
        if kind=='siam':
            d=sqrt((x/.313)**2+((y-1.297)/.258)**2)
            return mix('f5c99c','6a3925',ease((1.28-d)*1.92)*min(1,max(0,-z*9)))
        if kind=='gecko':return mix('ffbe53','ffe1b5',ease((1.366-y)*12))
        if kind=='beagle':
            q=abs(y-1.48)
            return mix('e09142',white,max(ease((.063+q*.108-abs(x))*33),ease((1.288-y)*10)*ease(-z*6)))
        return 'Skin'
    mesh([[pos((j/40-.5)*3.129,tau*i/72) for i in range(72)] for j in range(41)],colour)
    def stripe(coords,side=-1):
        rows=[]
        for x,y,b in coords:
            row=[]
            for i in range(8):
                a=tau*i/8;v=y+b*cos(a)
                row.append((x,v,surface(x,v,side)+side*(.002+.004*sin(a))))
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
        oval(0,1.61,-.239,.133,.092,.118,'ffdfac',n=32,k=18)
        oval(0,1.869,-.143,.071,.041,.033,'bf681e',n=20)
        for i in range(7):
            a=.08+i*.491;y=1.724+.059*sin(3*i)
            oval(.171*cos(a),y,.171*sin(a),.052,.057,.051,'b56119',n=18)
    if wool:
        # Interleaved curls leave an oval aperture at the front.
        for row,(y,rad,n,size) in enumerate([(1.014,.362,11,.145),(1.189,.367,11,.156),(1.352,.309,9,.164),(1.467,.167,6,.161)]):
            for j in range(n):
                t=tau*(j+.5*(row%2))/n
                x=rad*cos(t);z=rad*sin(t)
                if z<-.18 and y<1.22:continue
                oval(x,y+.019*sin(j*6.41+row*12),z,size,size*.951,size,'fff0d8',n=18,k=12)
        for j in range(12):
            a=j*tau/12
            oval(.334*cos(a),1.116+.244*sin(a),-.239,.119,.125,.116,cream,n=20,k=12)
        for j in range(5):
            x=(j-2)*.143
            oval(x,1.302-.938*x*x,-.321+.884*x*x,.122,.127,.106,cream,n=22,k=14)
        oval(0,.858,-.244,.142,.122,.115,cream,n=23)
    if human:hair()
    for s,l in [(-1,'L'),(1,'R')]:
        part='face';bone='Head'
        if kind=='snow':
            for j in range(3):
                x=.384+.026*sin(j*1.73);y=1.417-j*.104
                oval(s*x,y,-.021,.162,.126,.249,white,s*(.292+j*.148),n=26,k=15)
                sweep([(s*.307,y-.01,-.225,.003),(s*.407,y-.049,-.278,.021),(s*.492,y-.02,-.24,.024),(s*.526,y+.024,-.179,.002)],dark)
            oval(s*.325,1.666,.038,.134,.16,.096,dark,-s*.28,n=28,k=18)
            oval(s*.325,1.666,-.011,.096,.114,.064,white,n=24,k=14)
            for j in range(3):
                y=1.513+j*.091
                stripe([(s*.227*i/14*(1-.214*j),y+.076*sin(i*.165),.003+.028*(1-i/14)) for i in range(15)])
            for j in range(4):
                y=1.235+j*.136
                stripe([(s*.288*i/12*(1-.065*j),y-.079*sin(i*.15),.002+.052*(1-i/12)) for i in range(13)],1)
            oval(s*.114,1.211,-.316,.134,.126,.144,white,n=30,k=16)
            for i,j in [(0,0),(.024,-.026),(-.007,-.046)]:oval(s*(.165+i),1.251+j,-.448+.58*i,.007,.007,.008,dark,n=8,k=5)
        if kind=='siam':
            loft(smooth([(1.358,.084,.071,0,0),(1.425,.156,.122,0,0),(1.568,.153,.134,s*.026,0),(1.724,.091,.083,s*.085,0),(1.811,.043,.047,s*.128,0),(1.833,.006,.014,s*.139,0)]),choco,s*.263,.035)
            loft(smooth([(1.449,.077,.024,0,0),(1.552,.093,.043,s*.012,0),(1.697,.059,.031,s*.069,.038),(1.78,.006,.01,s*.109,.069)]),'c78371',s*.279,-.082)
            oval(s*.059,1.171,-.317,.079,.067,.061,'75402b',n=22,k=13)
            for j in range(3):oval(s*(.094+j%2*.019),1.193-j*.015,-.37,.006,.006,.006,ink,n=8,k=6)
        if kind=='beagle':
            bone='Flop'+l
            loft(smooth([(.925,.019,.023,0,0),(.944,.074,.081,0,0),(1.016,.14,.143,0,0),(1.144,.17,.171,0,0),
               (1.257,.162,.181,-s*.007,-.013),(1.468,.13,.158,-s*.053,0),(1.651,.083,.104,-s*.126,0),(1.701,.017,.025,-s*.178,0)]),'9e5129',s*.384,-.062,n=30)
            bone='Head'
            oval(s*.073,1.196,-.337,.127,.109,.114,white,n=28,k=16)
        if kind in ('beagle','siam'):
            sweep([(s*.094,ey+.168,surface(.094,ey+.168)-.008,.006),(s*.179,ey+.202,surface(.179,ey+.202)-.007,.018),(s*.266,ey+.161,surface(.266,ey+.161)-.009,.004)],choco,10)
        if kind=='giraffe':
            sweep([(s*.079,1.845,0,.041),(s*.095,1.94,0,.034),(s*.111,2.001,0,.031)],'Skin',16)
            oval(s*.111,2.002,0,.056,.057,.052,'9b4813',n=20,k=13)
            rows=[]
            for u in [i/22 for i in range(23)]:
                a=.147+.321*u;b=.052*(1-u)+.061*sin(pi*u)**.71
                rows.append([(s*a,1.757+.03*u+b*cos(t),.02+(.049+.021*cos(t*2))*sin(t)*(.5+sin(pi*u))*(1-u**4)) for t in [i*tau/24 for i in range(24)]])
            mesh(rows,lambda p:'ffdb98' if p[2]<-.001 and abs(p[1]-1.77)<.066 else 'ffb53e')
            oval(s*.035,1.626,-.357,.011,.023,.007,ink,n=12)
            oval(s*.166,1.625,-.089,.025,.033,.017,'b05a1e',n=18)
            sweep([(s*.074,1.81,-.187,.011),(s*.11,1.821,-.16,.015),(s*.145,1.806,-.137,.007)],'a45218')
        if wool:
            oval(.438*s,1.061,-.113,.147,.081,.081,'c08760',-s*.443,n=24,k=14)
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
            u=rng.uniform(-.48,1.49);a=rng.uniform(0,tau);v=Vector(pos(u,a));size=rng.uniform(.021,.053)
            if v.z<-.11 and (abs(v.x)<.353 and v.y<1.522):continue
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
            scale=.7 if kind=='siam' else 1
            loft(smooth([(nose-.039*scale,.008,.012),(nose-.014,.049*scale,.028),(nose+.011,.066*scale,.037),(nose+.035,.055*scale,.029),(nose+.04,.024,.015)]),'4a3024',z=z,n=24)
            cord([(0,nose-.014,z-.01,.004),(0,mouth+.028,z+.006,.003)],ink)
            for s in [-1,1]:
                oval(s*.031*scale,nose-.006,z-.032,.009,.007,.006,'281a15',n=10,k=6)
                sweep([(0,mouth+.028,z+.006,.004),(s*.048*scale,mouth+.001,z+.013,.004),(s*.11*scale,mouth+.02,z+.014,.003)],ink)
    if not (human or wool):
        part='tail';bone='Flick'
        def band(p):
            x,y,z=p
            if kind=='beagle':return white if y>.512 else 'ae602d'
            if kind in ('gecko','snow'):return (ink if kind=='gecko' else dark) if (z+x*.66+y*.35)%.208 <.11 else white
            return choco
        if kind=='giraffe':
            sweep([(0,.632,.139,.028),(.013,.554,.216,.023),(.062,.466,.222,.021),(.067,.429,.228,.011)],'Skin',12)
            oval(.064,.443,.228,.036,.057,.037,'ac5219')
        else:
            radius={'gecko':.128,'snow':.073,'siam':.035,'beagle':.045}[kind]
            sign=-1 if kind in ('gecko','snow','beagle') else 1
            tip={'gecko':.636,'snow':.675,'siam':.806,'beagle':.581}[kind]
            sweep([(0,hip-.017,B*.673,radius*.618),(.052*sign,hip-.096,B+.032,radius*.861),(.177*sign,hip-.172,B+.135,radius*1.12),
                (.29*sign,hip-.124,B+.24,radius),(.328*sign,tip-.094,B+.306,radius*.733),(.317*sign,tip,B+.325,radius*.562),(.311*sign,tip+.012,B+.33,.004)],band,18,steps=8)

def eyes(s,surface):
    global part
    ew,eh={'snow':(.118,.099),'gecko':(.137,.121),'siam':(.114,.091),'beagle':(.087,.109),
           'boy':(.092,.083),'girl':(.092,.082),'giraffe':(.075,.065),'sheep':(.095,.077)}[kind]
    def lid(t):
        return {'snow':.033+.008*t,'gecko':.043+.041*t-.018*t*t,'siam':.071+.049*t-.024*t*t,
        'beagle':.116,'boy':.031+.036*t,'girl':.028+.034*t,'sheep':.032,'giraffe':.027}[kind]
    part='open'
    def depth(u,y):
        return surface(ex+u,y)-.008-.022*max(0,1-(u/ew)**2-((y-ey)/eh)**2)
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
    lens(ew*(.25 if kind=='gecko' else .625),eh*.795,-.09*ew,-.008,'Iris')
    pupil=.023 if kind=='gecko' else ew*.369
    lens(pupil,eh*(.77 if kind=='gecko' else .54),-ew*.095,-.015,'271a16')
    if kind in ('siam','beagle','girl','boy','snow'):
        x=-ew*.095-.015*s;y=ey+.011
        hi=.011 if kind in ('beagle','siam') else .005
        oval(s*(ex+x),y,depth(x,y)-.021,hi,hi*1.11,.004,'fff6dc',n=10,k=6)
    def line(u):
        y=ey+min(lid(u),eh*sqrt(max(0,1-u*u)))
        return (s*(ex+ew*u),y,depth(ew*u,y)-(.014 if abs(u)<.83 else .005),.003+(.008 if kind=='siam' else .003)*(1-u*u))
    sweep([line(i*.1) for i in range(-10,11)],ink,8,steps=2)
    if kind in ('snow','gecko','sheep','giraffe'):
        rows=[]
        for j in range(25):
            t=(j/12-1)*.999;u=t*ew;lo=lid(t);hi=max(lo+.002,eh*sqrt(1-t*t)+.042)
            row=[]
            for i in range(16):
                a=i*tau/16;y=ey+lo+(hi-lo)*(.5+.5*cos(a))
                row.append((s*(ex+u),y,depth(u,y)-.01+.029*sqrt(1-t*t)*sin(a)))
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
    oval(0,1.543,.043,.376,.267,.335,'Hair',n=40,k=24)
    for x,y,z,a,b,t in [(-.252,1.552,-.173,.099,.157,.334),(-.165,1.549,-.227,.084,.139,-.884),
       (.044,1.574,-.267,.098,.184,-.985),(.19,1.543,-.197,.091,.156,-.746),(.295,1.516,-.123,.066,.142,-.188)]:
        oval(x,y,z,a,b,.092,'Hair',t,n=24,k=16)
    for k in ('short','bob','braid'):
        part=k
        for i in range(9):
            t=pi*(i-.343)/7.31
            x=.262*cos(t);z=.225*sin(t)+.055
            if k=='bob':
                sweep([(x*.914,1.603,z,.105),(x,1.39,z,.137),(x*1.09,1.211,z,.136),
                (x*1.334,1.157,z,.092),(x*1.683,1.199,z,.014)],'Hair',19)
            else:oval(x,1.406,z,.12,.216,.114,'Hair',n=18,k=13)
        if k=='braid':
            for j in range(6):oval(.032*(-1)**j,1.515-j*.092,.392,.106-j*.01,.091,.091,'Hair',(-1)**j*.51)
    part='goggles'
    sign=-1 if kind=='boy' else 1
    sweep([(sign*.135,1.762,.043,.076),(sign*.176,1.846,.053,.073),(sign*.12,height-.016,.047,.016)],'Hair',20)
    if kind=='boy':oval(-.287,1.683,.071,.101,.064,.074,'Hair',.35)
    navy='1c3679'
    loft([(1.534,.39,.389,0,.004),(1.548,.397,.393,0,.004),(1.6,.397,.393,0,.004),(1.609,.39,.386,0,.004)],navy,n=46)
    rows=[];rim1=[];rim2=[]
    for j in range(39):
        t=j/19-1;x=.316*t;z=-.442+.144*t*t
        y=1.609+.058*exp(-53*t*t)-.066*t*t;hi=1.781-.144*t*t
        rows.append([(x,y+(hi-y)*(.5+.5*cos(a)),z+(.056-.042*t*t)*(cos(a)+.95)+.017*sin(a)) for a in [q*tau/16 for q in range(16)]])
        rim1.append((x,y,z,.009));rim2.append((x,hi,z+.108-.082*t*t,.008))
    mesh(rows,'Lens');cord(rim1,cobalt);cord(rim2,cobalt)
    for s in [-1,1]:
        sweep([(s*.318,1.641,-.272,.018),(s*.316,1.547,-.301,.023),(s*.391,1.569,-.087,.021)],navy)
        oval(s*.321,1.589,-.283,.029,.061,.039,cobalt,-s*.1,.55)
        oval(s*.173,1.672,-.37,.011,.044,.009,'f6e9dc',-.43)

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
        if kind=='giraffe':base=crown-.031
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
        x=cheek+.063 if kind!='beagle' else .567
        y=earY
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
        z=B+.076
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
            if z<0 and y<.84:newH=max(H+.03,newH)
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
    bs.inputs['Roughness'].default_value=.19 if key=='Lens' else .69 if key in ('Top','Pants') else .51
    if key=='Detail':
        node=m.node_tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Pigment'
        m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
    mats[key]=m

# Cylindrical UVs on every fitted piece. Vertex pigments carry markings without textures.
def bake():
    for name,(vs,fs,ws,cs) in parts.items():
        me=bpy.data.meshes.new(name);me.from_pydata(vs,[],fs);me.update()
        o=bpy.data.objects.new(kind+'_'+name,me);group.objects.link(o);o.parent=rig;o['part']=name
        bm=bmesh.new();bm.from_mesh(me);bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(me);bm.free()
        roles=[c if c in colors else 'Detail' for c in cs]
        keys=sorted(set(roles))
        for k in keys:me.materials.append(mats[k])
        for f in me.polygons:f.use_smooth=True;f.material_index=keys.index(roles[f.vertices[0]])
        attr=me.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
        for i,c in enumerate(cs):attr.data[i].color=(*linear('ffffff' if c in colors else c),1)
        if name in ('face','shell','tail','sleeve','cap','pilotHat','shirt','varsity','zip','contrast','woolArm','trimSleeve','puffSleeve'):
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
rebind()
manifest={'sockets':anchors(),'face':[ex,ey,front,r,ear,earY,earZ,crown,cap,cheek],'body':[A,B,H,D,C,L],'height':height,'stride':gait,'version':'2.1.0'}
face();clothes();glasses();accessories();bake()
f=out/(kind+'.glb')
bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True,export_vertex_color='ACTIVE')
compact(f)
manifest.update(parts=sorted(parts),sha256=hashlib.sha256(f.read_bytes()).hexdigest())
(out/(kind+'.json')).write_text(json.dumps(manifest,indent=2)+'\n')
print('Silhouette',kind,f.stat().st_size,flush=True)
look={'hamster':('858459','ffc271','c6602a','zip','puff','classic','puffSleeve'),
      'snow':('ac4835','423c39','3a3634','leather','cargo','classic','sleeve'),
      'gecko':('25474a','654633','355754','shirt','shorts','trainer','teeSleeve'),
      'siam':('ae849b','85715f','f9debb','shirt','shorts','classic','sleeve'),
      'beagle':('e5a426','313348','f9debb','varsity','shorts','trainer','contrast'),
      'girl':('3155ab','b55727','29498e','varsity','cargo','high','contrast'),
      'boy':('3155ab','b55727','ffe4bf','basic','cargo','classic','trimSleeve'),
      'sheep':('225847','fff0d7','573b2d','zip','shorts','classic','woolArm'),
      'giraffe':('344e88','ed9027','ffe4bf','shirt','cargo','classic','sleeve')}[kind]
for k,h in {'Top':look[0],'Pants':look[1],'Shoes':look[2],'Iris':{'siam':'2665a1','snow':'85b6c8','gecko':'301c14'}.get(kind,'49291c'),'Skin':{'snow':'fff0df','gecko':'ffc252','giraffe':'ffb536','sheep':'c68f67'}.get(kind,'ffcc9e')}.items():
    next(n for n in mats[k].node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'].default_value=(*linear(h),1)
for ob in group.objects:
    if ob.type!='MESH':continue
    active=ob['part'] in {'core','face','open','tail','shell','fleece','short' if kind=='boy' else 'bob','goggles','fringe',*look[3:]}
    if wool and ob['part']=='shorts':active=False
    ob.hide_render=not active;ob.hide_set(not active)
bpy.ops.wm.save_as_mainfile(filepath=str(out/(kind+'.blend')),compress=True)
