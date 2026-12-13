"""0km / Studio 2.0. Run with Blender 5.2 from the repository root.
Rest coordinates in metres: X left, Y up, -Z forward. One selected rig per GLB.
The master contains the nine interchangeable collections and annotated bone sockets.
"""
import bpy,bmesh,math,json,sys,hashlib,random
from pathlib import Path
from math import pi,sin,cos,sqrt,tau,exp
from mathutils import Vector,Matrix
root=Path(__file__).resolve().parents[2]
out=root/'client/public/models/atelier'
out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(Path(__file__).resolve().parent))
from pack_crew import compact
bpy.ops.wm.open_mainfile(filepath=str(root/'assets/blender/atlas-party.blend'))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
sc=bpy.context.scene
rig=bpy.data.objects['Study_rig']
sc.frame_set(0)
legacy={'human','giraffe','giraffeEyes','giraffeSmile','wool','woolEyes','woolSmile','humanEyes','humanSmile','patch','freckles','goggles','short','bob','fringe','braid'}
for o in list(sc.objects):
    if o.type=='MESH' and o.get('part') not in legacy:bpy.data.objects.remove(o,do_unlink=True)
    elif o.get('part'):
        o.hide_set(True);o.hide_render=True
        if o.get('part')=='wool':
            # Sleeves and legs are replaced by the active garment.
            bm=bmesh.new();bm.from_mesh(o.data)
            bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z<1.095 and abs(v.co.x)>.07],context='VERTS')
            bm.to_mesh(o.data);bm.free()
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
def oval(x,y,z,a,b,c,m,tilt=0,e=1,n=12,k=8,w=None,bend=0):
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
fits={
'giraffe':(.097,1.712,-.279,.078,.25,1.78,0,1.933,.195,.226),
'boy':(.124,1.285,-.391,.109,.366,1.31,-.02,1.816,.401,.36),
'girl':(.124,1.285,-.391,.109,.366,1.31,-.02,1.816,.401,.36),
'sheep':(.114,1.392,-.38,.092,.38,1.37,-.12,1.864,.37,.42),
'snow':(.153,1.434,-.409,.127,.309,1.694,.04,1.786,.202,.455),
'gecko':(.188,1.435,-.403,.153,.423,1.39,-.03,1.682,.397,.49),
'beagle':(.148,1.404,-.39,.127,.423,1.419,0,1.741,.317,.435),
'siam':(.153,1.414,-.389,.126,.306,1.71,.03,1.742,.181,.406),
'hamster':(.151,1.369,-.414,.105,.246,1.61,.012,1.658,.164,.452)}
# Body-specific rest width, depth, hem, shoulder offset, cuff height, inseam and fit.
body={'boy':(.229,.156,.708,0,.695,.414),'girl':(.221,.154,.72,0,.703,.417),'sheep':(.298,.211,.652,.052,.715,.392),
'giraffe':(.231,.157,.701,.005,.704,.401),'snow':(.264,.184,.687,.027,.708,.4),
'gecko':(.237,.167,.692,.009,.685,.411),'siam':(.234,.165,.71,.006,.699,.412),
'beagle':(.245,.172,.69,.016,.69,.407),'hamster':(.344,.245,.647,.098,.75,.354)}
def sockets():
    global ex,ey,front,r,ear,earY,earZ,crown,cap,cheek,A,B,H,D,C,L,roundbody
    ex,ey,front,r,ear,earY,earZ,crown,cap,cheek=fits[kind]
    A,B,H,D,C,L=body[kind];roundbody=kind=='hamster'
    table={'head':('Head',0,ey,0),'crown':('Head',0,crown,0),'bridge':('Head',0,ey+.02,front),
           'neck':('Spine',0,1.144 if kind=='giraffe' else 1.025,0),'chest':('Spine',0,.87,-B),
           'back':('Spine',0,.87,B),'waist':('Hip',0,H,0),'tail':('Hip',0,.613,B-.025)}
    for s,l in [(-1,'L'),(1,'R')]:
        table['eye'+l]=('Head',s*ex,ey,front)
        table['ear'+l]=('Head',s*ear,earY,earZ)
        table['shoulder'+l]=('Arm'+l,s*(.222+D),.98,0)
        table['hand'+l]=('Hand'+l,s*(.274+D),C-.082,-.035)
        table['foot'+l]=('Foot'+l,s*.13,.092,-.046)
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
        x=ex;rx=min(x-.014,r*rad);ry=r*h;lift=.023 if kind in ['snow','giraffe','beagle'] else 0
        # Curved temples rest above ears, bridge goes over the muzzle.
        for s in [-1,1]:
            path=[]
            for i in range(41):
                u=i*tau/40;t=sp(cos(u),e)
                path.append((s*(x+rx*t),ey+lift+ry*sp(sin(u),e),front+.017*t-(.047*max(0,-sin(u)) if kind=='giraffe' else 0),thick if part!='reader' or sin(u)>0 else .002))
            cord(path,tone,8)
            if part in ['shade','visor']:
                oval(s*x,ey+lift,front+.003,rx,ry,.009,'283042' if part=='shade' else '556f89',e=e,n=26,k=12)
            end=max(ear,cheek)+.011
            sweep([(s*(x+rx),ey+lift+.005,front+.017,thick),(s*(cheek+.004),ey+.021,front*.58,.008),
                (s*end,min(ey+.072,earY+.052),earZ,.009),(s*end,earY+.019,earZ+.078,.006)],tone,8)
            oval(s*(x+rx),ey+.018,front+.009,.014,.012,.009,gold,n=8,k=5)
        d=x-rx
        sweep([(-d,ey+lift+.012,front-.017,thick),(0,ey+lift+.026,front-.034,thick),(d,ey+lift+.012,front-.017,thick)],tone)

def face():
    global part,bone
    bone='Head';part='face'
    fur={'snow':'fff0df','gecko':'ffc252','beagle':'d98134','siam':'f2c595','hamster':'f59e42'}[kind]
    dark='433632';choco='5b3525';white='fff1d8'
    cy,ry,rz,w,cheeks={'snow':(1.432,.354,.337,.406,.14),'gecko':(1.387,.295,.345,.469,.12),
    'beagle':(1.397,.344,.324,.365,.13),'siam':(1.423,.319,.325,.385,.18),'hamster':(1.326,.332,.362,.408,.24)}[kind]
    def pos(t,a,inflate=0):
        v=sin(t);u=cos(t)
        return ((w+inflate)*u*cos(a)*(1-cheeks*v),cy+(ry+inflate)*v,(rz+inflate)*u*sin(a)*(1-.1*v))
    def colour(p):
        x,y,z=p
        if kind=='siam':
            d=sqrt((x/.295)**2+((y-1.376)/.232)**2)
            return mix(fur,'774432',min(1,(1.27-d)*3.2)*min(1,max(0,-z*8)))
        if kind=='gecko':return mix(fur,'ffe1b1',(1.39-y)*11)
        if kind=='hamster':return mix(fur,'ffe3b9',(1.32+.1*abs(x)-y)*21)
        if kind=='beagle':return mix(fur,white,max((.052+abs(y-1.47)*.11-abs(x))*65,(1.295-y)*17))
        return 'Skin'
    mesh([[pos((j/40-.5)*3.13,tau*i/72) for i in range(72)] for j in range(41)],colour)
    def surface(x,y,side=-1):
        v=(y-cy)/ry
        return side*rz*(1-.1*v)*sqrt(max(.0001,1-v*v-(x/w/(1-cheeks*v))**2))
    def stripe(coords,side=-1):
        rows=[]
        for x,y,b in coords:
            row=[]
            for i in range(10):
                a=tau*i/10;v=y+b*cos(a)
                row.append((x,v,surface(x,v,side)+side*(.002+.004*sin(a))))
            rows.append(row)
        mesh(rows,'393334')
    # Expressive eyes are a curved, closed sclera with iris and pupil patches
    # clipped along the same lid arc. Eye glints are geometry, not billboards.
    for s,l in [(-1,'L'),(1,'R')]:
        part='face';bone='Head'
        if kind=='snow':
            for j in range(3):
                oval(s*(.324-.01*j),1.448-j*.094,-.021,.155,.123,.228,fur,s*(.27+j*.18),n=24,k=14)
                sweep([(s*.26,1.42-j*.088,-.237,.002),(s*.35,1.403-j*.086,-.248,.023),(s*.42,1.443-j*.092,-.19,.002)],dark)
            oval(s*.29,1.694,.046,.135,.144,.081,dark,-s*.26,n=26,k=16)
            oval(s*.29,1.694,-.001,.102,.105,.052,white,n=22,k=12)
            for j in range(3):
                y=1.552+j*.076
                stripe([(s*.194*i/10*(1-.19*j),y+.082*sin(i*.21),.002+.031*(1-i/10)) for i in range(11)])
            for j in range(4):
                y=1.204+j*.134
                stripe([(s*.27*i/12*(1-.065*j),y-.071*sin(i*.15),.002+.052*(1-i/12)) for i in range(13)],1)
            oval(s*.091,1.283,-.302,.136,.105,.111,fur,n=24,k=14)
            for i,j in [(0,0),(.021,-.02),(0,-.033)]:oval(s*(.14+i),1.312+j,-.405+.45*i,.006,.006,.005,dark,n=8,k=5)
        if kind=='siam':
            loft([(1.52,.125,.092),(1.57,.154,.12),(1.69,.124,.094,s*.038,0),(1.823,.072,.064,s*.084,0),(1.896,.024,.03,s*.119,0),(1.901,.006,.01,s*.12,0)],choco,s*.256,.039)
            loft([(1.594,.088,.026),(1.671,.091,.036,s*.02,0),(1.792,.047,.026,s*.063,.024),(1.859,.006,.009,s*.099,.05)],'bd7365',s*.264,-.056)
            oval(s*.043,1.295,-.324,.074,.057,.039,'70412e',n=22)
        if kind=='beagle':
            bone='Flop'+l
            loft([(1.036,.018,.022),(1.049,.061,.081),(1.091,.105,.124), (1.174,.141,.156),
                (1.265,.14,.156,-s*.014,-.015),(1.428,.11,.131,-s*.04,0),(1.586,.078,.091,-s*.103,0),
                (1.644,.029,.052,-s*.154,0),(1.653,.01,.022,-s*.165,0)],'99512a',s*.392,-.061,n=32)
            bone='Head'
            oval(s*.079,1.277,-.291,.122,.089,.094,white,n=26,k=14)
        if kind in ('beagle','siam'):
            sweep([(s*.081,1.561,-.292,.006),(s*.14,1.589,-.263,.018),(s*.207,1.566,-.227,.005)],choco)
        if kind=='hamster':
            oval(s*.242,1.612,.042,.118,.127,.063,fur,n=22,k=16)
            oval(s*.242,1.616,.003,.089,.095,.046,'f78d51',n=20)
        part='open'
        ew,eh={'snow':(.115,.097),'gecko':(.135,.122),'siam':(.124,.106),'beagle':(.097,.113),'hamster':(.057,.061)}[kind]
        def lid(t):
            return {'snow':.033+.008*t,'gecko':.044+.039*t-.018*t*t,'siam':.076+.041*t-.032*t*t,'beagle':.11,'hamster':.06}[kind]
        depth=front+.051
        def lens(size,h,dx,dy,offset,m):
            rows=[]
            for i in range(25):
                u=.999*(i/12-1);a=dx+u*size;t=a/ew
                lo=dy-h*sqrt(1-u*u);hi=max(lo+.0001,min(dy+h*sqrt(1-u*u),lid(t)))
                row=[]
                for j in range(14):
                    angle=tau*j/14;v=lo+(hi-lo)*(.5+.5*cos(angle))
                    z=depth+.38*a+1.34*a*a+.72*v*v+offset+.009*sqrt(1-u*u)*sin(angle)
                    row.append((s*(ex+a),ey+v,z))
                rows.append(row)
            mesh(rows,m)
        if kind!='hamster':
            lens(ew,eh,0,0,0,'f4ac39' if kind=='gecko' else 'fff7ed')
            lens(ew*(.25 if kind=='gecko' else .625),eh*.795,-.09*ew,0,-.013,'Iris')
        pupil=.022 if kind=='gecko' else .054 if kind=='hamster' else ew*.369
        lens(pupil,eh*(.86 if kind in ('gecko','hamster') else .54),-ew*.095,0,-.026,'2b1914')
        if kind not in ('hamster',):
            sweep([(s*(ex+ew*u),ey+min(lid(u),eh*sqrt(max(0,1-u*u))),depth+.38*ew*u+1.34*(ew*u)**2-.014,.004+.004*(1-u*u)) for u in [i*.1 for i in range(-10,11)]],dark,7,steps=2)
        if kind in ('snow','gecko'):
            rows=[]
            for j in range(25):
                t=(j/12-1)*.999;u=t*ew;lo=lid(t);hi=max(lo+.002,eh*sqrt(1-t*t)+.022)
                rows.append([(s*(ex+u),ey+lo+(hi-lo)*(.5+.5*cos(a)),depth+.38*u+1.34*u*u-.002+.038*sqrt(1-t*t)*sin(a)) for a in [i*tau/16 for i in range(16)]])
            mesh(rows,fur)
        oval(s*(ex-ew*.19),ey+(.011 if kind in ('gecko','snow') else .029),depth-.049,.009,.012,.006,'fff9df')
        part='closed'
        arc(s*ex,ey,depth-.017,ew*.7,-.025,dark,.008)
        part='face'
    if kind=='gecko':
        rng=random.Random(771)
        points=[]
        for _ in range(900):
            u=rng.uniform(-.51,1.53);a=rng.uniform(0,tau);v=Vector(pos(u,a));size=rng.uniform(.016,.047)
            if v.z<-.11 and (abs(v.x)<.315 and v.y<1.542):continue
            if any((v-q).length<t+size+.023 for q,t in points):continue
            points.append((v,size))
            rows=[]
            for i in range(12):
                q=i/11*1.998-.999
                rows.append([pos(u+size*q/ry,a+size*sqrt(1-q*q)*cos(t)/max(.104,w*cos(u)),.002+.003*sin(t)) for t in [j*tau/16 for j in range(16)]])
            mesh(rows,'563529')
        for s in [-1,1]:oval(s*.04,1.325,-.345,.011,.015,.006,choco,-s*.3)
        sweep([(x,1.253+.047*(x/.2)**4,surface(x,1.253+.047*(x/.2)**4)-.005,.004) for x in [i*.02 for i in range(-10,11)]],choco)
    else:
        y,z={'snow':(1.344,-.412),'beagle':(1.33,-.382),'siam':(1.323,-.366),'hamster':(1.291,-.37)}[kind]
        scale=.74 if kind in ('hamster','siam') else 1
        loft([(y-.034*scale,.006,.012),(y-.008,.044*scale,.028),(y+.017,.06*scale,.033),(y+.033,.051*scale,.027),(y+.039,.024,.012)],'e88148' if roundbody else '493023',z=z,n=24)
        cord([(0,y-.013,z,.004),(0,y-.062*scale,z,.003)],ink)
        for s in [-1,1]:
            sweep([(0,y-.062*scale,z,.003),(s*.042*scale,y-.078*scale,z-.003,.004),(s*.082*scale,y-.058*scale,z+.002,.002)],ink)
    part='tail';bone='Flick'
    def band(p):
        x,y,z=p
        if kind=='beagle':return white if x>.173 else 'c97731'
        if kind in ('gecko','snow'):return (ink if kind=='gecko' else dark) if (z+x*.66+y*.35)% .209 <.109 else white
        return choco
    if roundbody:oval(0,.529,.235,.054,.052,.045,'ffce84')
    else:
        radius={'gecko':.105,'snow':.059,'siam':.033,'beagle':.046}[kind]
        sweep([(0,.615,B-.048,radius*.55),(.018,.555,B+.056,radius*.78),(.092,.47,B+.129,radius*1.1),
            (.205,.457,B+.185,radius),(.282,.541,B+.22,radius*.76),(.299,.66 if kind!='siam' else .844,B+.236,radius*.63),(.3,.677 if kind!='siam' else .861,B+.238,.008)],band,18,steps=9)

dark='393334'
def clothes():
    global part,bone
    skin={'snow':'Skin','gecko':'Skin','siam':'673d2b','beagle':'fff0d5','hamster':'ffdaa5','sheep':cream}.get(kind,'Skin')
    # Garments replace occluded volumes. Never draw a second torso behind a jacket.
    bone='Hip';part='core'
    oval(0,.644 if roundbody else .661,0,A*.92,.159 if roundbody else .117,B*.96,'Pants',e=.78,n=24)
    bone='Spine'
    if kind!='giraffe':oval(0,1.064,0,.135,.161,.127,skin)
    for s,l in [(-1,'L'),(1,'R')]:
        bone='Hand'+l;part='core'
        x=s*(.274+D)
        if kind not in ('boy','girl','giraffe','sheep'):
            oval(x,C-.074,-.033,.07,.081,.068,skin,n=18)
            oval(x-s*.052,C-.057,-.077,.032,.042,.033,skin,-s*.29)
            for i in range(3):oval(x+(i-1)*.028,C-.123,-.054,.022,.034,.029,skin)
            if kind=='snow':
                for j in range(2):arc(x,C-.041-j*.036,-.101,.045,-.012,dark,.008)
            if kind=='gecko':
                for j in range(3):oval(x+s*(j-1)*.026,C-.035-j%2*.031,-.096,.012,.011,.006,ink,n=8,k=5)
        else:
            oval(x,C-.079,-.034,.062,.083,.065,ink if kind in ('sheep','giraffe') else skin)
            oval(x-s*.043,C-.061,-.077,.032,.042,.033,ink if kind in ('sheep','giraffe') else skin)
        bone='Shin'+l
        oval(s*.131,.313,0,.086,.175,.087,skin,w=joint('Thigh'+l,bone,.375,.112))
        oval(s*.131,.216,0,.089,.068,.091,cream,e=.62)
    for part in ['cargo','shorts','jeans','jogger','slacks','puff']:
        for s,l in [(-1,'L'),(1,'R')]:
            long=part in ('jeans','jogger','slacks')
            bone='Thigh'+l;p='Pants';x=s*.133;w=joint(bone,'Shin'+l,.375,.135)
            a=.124+D*.24
            low=.171 if long else L-.037
            if part=='puff':
                if not roundbody:continue
                oval(x,.501,0,.174,.161,.224,'Pants',n=22)
                continue
            loft([(low,.093 if long else a*.89,.104 if long else .127),(low+.014,.111 if long else a,.135),
                (low+.045,.106 if long else a,.131),(.509,a,.142+D*.39),(.603,a,.143+D*.42),(.672,a*.93,.111)],p,x,n=20,e=.76,w=w,fold=.015)
            oval(x,low+.024,0,.111 if long else a+.004,.028,.136,p,e=.51,n=18,w=w)
            if part=='cargo':
                oval(x+s*.061,.532,-.123,.063,.061,.024,p,e=.42)
                oval(x+s*.061,.568,-.145,.064,.022,.008,p,e=.5)
                oval(x+s*.061,.567,-.155,.011,.011,.005,cream,n=8,k=4)
            if part in ('jeans','slacks','jogger'):
                cord([(x+s*sw,y,z,.004) for sw,y,z in [(.106,.195,-.032),(.12,.44,-.054),(.123,.579,-.044)]],'93816b' if part=='jeans' else p,w=w)
                if part=='jogger':oval(x,.207,0,.115,.041,.139,p,e=.63,w=w)
    for part in ['classic','high','trainer','loafer','slides']:
        for s,l in [(-1,'L'),(1,'R')]:
            bone='Foot'+l;x=s*.132
            d='Shoes'
            oval(x,.04,-.057,.126,.039,.176,cream if part!='loafer' else ink,n=20,e=.48)
            oval(x,.017,-.057,.124,.015,.174,'c58643' if part!='loafer' else ink,n=20,e=.54)
            if part=='slides':
                oval(x,.108,-.076,.092,.06,.133,skin)
                oval(x,.11,-.115,.126,.075,.056,d,e=.61)
                continue
            loft([(.061,.119,.164,0,-.059),(.092,.122,.169,0,-.06),(.128,.12,.165,0,-.058),(.17,.109,.132,0,-.027),(.193,.101,.112,0,-.013),(.258 if part=='high' else .204,.094,.098)],d,x,n=20,e=.81)
            if part=='loafer':
                oval(x,.168,-.121,.103,.019,.033,ink,e=.61)
                oval(x,.187,-.121,.03,.007,.014,gold,e=.46)
            else:
                for j in range(3):
                    z=-.179+j*.031
                    cord([(x+u*.073,.16+j*.019-.024*u*u,z+.013*u*u,.009) for u in [-1,-.5,0,.5,1]],cream)
                if part=='high':oval(x,.255,0,.104,.024,.104,cream,n=16)
                if part=='trainer':
                    for j in range(2):cord([(x+s*.119,.089,-.058+j*.036,.011),(x+s*.105,.159,-.017+j*.036,.01)],cream)
                oval(x,.095,.093,.082,.036,.018,'b05836',e=.68)
    part='shell';bone='Spine'
    w=joint('Spine','Hip',.77,.135)
    loft([(H,A*.92,B*.91),(H+.018,A*.99,B*.97),(H+.055,A,B),(H+.104,A*1.013,B*1.012),
        (.851,A*.994,B),(.945,A*.946,B*.968),(1.002,A*.872,B*.892),(1.037,A*.65,B*.735),(1.05,A*.48,B*.64)],'Top',e=.78,n=44,w=w,fold=.008)
    oval(0,H+.026,0,A,.034,B,'Top',e=.49,n=26,w=w)
    for part in ['sleeve','contrast','teeSleeve']:
        for s,l in [(-1,'L'),(1,'R')]:
            bone='Arm'+l;x=s*(.274+D);w=joint(bone,'Forearm'+l,.774,.14)
            sleeve=cream if part=='contrast' else 'Top'
            path=[(s*(.168+D),1.003,0,.044),(s*(.22+D),.976,0,.081),(s*(.249+D),.928,0,.094),(s*(.265+D),.836,0,.098)]
            if part=='teeSleeve':
                oval(s*(.266+D),.828,0,.101,.032,.101,sleeve,-s*.26,e=.62,w=w)
                oval(x,(C+.842)/2,-.016,.076,(.86-C)/2+.027,.076,skin,w=w)
            else:
                path.extend([(x,C+.061,-.013,.093),(x,C,-.021,.072)])
                oval(x,C,-.02,.083,.036,.083,'Top',e=.59,w=w)
                if part=='contrast':oval(x,C,-.02,.085,.009,.085,cream,e=.64,w=w)
            sweep(path,sleeve,16,w,3)
    bone='Spine'
    for part in ['basic','hood','coat','zip','varsity','leather','shirt','knit','denim','pilot','tee','star']:
        w=joint('Spine','Hip',.77,.135)
        def seam(x,y):
            return -B*sqrt(max(.02,1-(abs(x)/A)**2.7))*(1-.22*max(0,(y-.93)/.12)**2)-.006
        if part not in ('tee','knit','hood'):
            sweep([(0,y,seam(0,y),.008) for y in [H+.014,.824,.93,1.019]],cream if part in ('zip','basic') else 'Top',8,w)
            if part in ('zip','basic'):
                oval(0,1,-B,.022,.031,.011,gold,e=.56)
                for j in range(9):oval(0,H+.06+j*.022,-B-.013,.014,.003,.003,cream,k=4,n=6,w=w)
            else:
                for j in range(4):
                    y=H+.044+j*(.975-H)/3
                    for i in ([-1,1] if part=='pilot' else [0]):
                        oval(i*.048,y,seam(0,y)-.009,.014,.014,.008,gold if part in ('pilot','star') else 'f5ddbc',n=10,k=6,w=w)
        if part in ('hood','zip','coat'):
            oval(0,.951,B*.78,A*.9,.145,B*.68,'Top',e=.84,n=20)
            for s in [-1,1]:
                sweep([(0,1.003,-B,.019),(s*.124,1.062,-.081,.047),(s*.168,1.069,.069,.054),(0,1.041,B+.032,.052)],cream if part=='coat' else 'Top',14)
                if part=='hood':cord([(s*.053,1.038,-B-.01,.006),(s*.073,.918,-B-.007,.005)],cream)
        elif part in ('basic','varsity','tee','knit'):
            oval(0,1.032,0,.147,.054 if part!='tee' else .027,.136,'Top',e=.61,n=22)
            if part=='varsity':
                for y in [1.021,1.05]:oval(0,y,0,.149,.008,.138,'293447',e=.53,n=22)
                oval(0,H+.026,0,A+.002,.013,B+.002,'30364b',e=.54,w=w,n=30)
            if part=='knit':
                for i in range(-6,7):
                    x=i*A*.12
                    sweep([(x+.004*cos(j*pi*.5),y,seam(x,y),.004) for j,y in enumerate([H+.052+j*(.899-H)/11 for j in range(14)])],'Top',6,w,2)
        else:
            for s in [-1,1]:
                sweep([(s*.036,.974,-B*.98,.012),(s*.099,1.024,-B*.9,.04),(s*.156,.985,-B*.74,.019)],'Top',12)
                if part in ('pilot','leather'):oval(s*.117,.999,-B-.013,.01,.01,.007,gold,n=9,k=5)
        if part in ('shirt','denim','pilot','zip'):
            for s in ([1] if part=='shirt' else [-1,1]):
                x=s*A*.5;y=.846 if part=='zip' else .906;z=seam(x,y)
                oval(x,y,z,.06,.052,.015,'Top',e=.51)
                oval(x,y+.027,z-.013,.061,.021,.01,'Top',e=.53)
                oval(x,y+.022,z-.024,.011,.011,.006,gold,n=9,k=5)
        if part in ('leather','basic','coat','varsity','hood','star'):
            for s in [-1,1]:
                cord([(s*A*t,y,seam(A*t,y),.011) for t,y in [(.72,.783),(.55,.858)]],cream if part=='varsity' else 'Top',w=w)
        if part=='tee':arc(0,.932,-B,.04,.01,cream,.008)
        if part=='star':
            for j in range(5):cord([(.123,.914,-B,.011),(.123+.045*cos(j*tau/5),.914+.045*sin(j*tau/5),-B,.004)],gold)
        if part=='pilot':
            for s in [-1,1]:
                for j in range(3):oval(s*(.274+D),C+.04+j*.023,-.013,.099,.009,.099,gold,n=18,w=joint('Arm'+('R' if s>0 else 'L'),'Forearm'+('R' if s>0 else 'L'),.774,.14))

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
        if kind in ['boy','girl']:base=1.598
        if kind=='giraffe':base=1.902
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
        x=cheek+.063 if kind!='beagle' else .535
        y=earY
        sweep([(x*cos(t),y+(crown-y+.044)*sin(t),earZ,.027) for t in [i*pi/16 for i in range(17)]],m)
        for s in [-1,1]:
            oval(s*x,y,earZ,.069,.133,.112,'383133',e=.71)
            oval(s*(x+.045),y,earZ,.039,.114,.095,m,e=.67)
            oval(s*(x+.074),y,earZ,.011,.045,.036,gold)
        if part=='aviator':
            sweep([(x,y,-.056,.012),(x-.028,y-.08,-.229,.009),(.16,y-.138,front-.04,.009)],m)
            oval(.151,y-.14,front-.04,.043,.025,.022,'242125')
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
# Secondary joints are animated by the same clock as the imported locomotion.
bpy.context.view_layer.objects.active=rig;rig.hide_set(False)
bpy.ops.object.mode_set(mode='EDIT')
for name,parent,(x,y,z) in [('Flick','Hip',(0,.61,.149)),('FlopL','Head',(-.272,1.56,0)),('FlopR','Head',(.272,1.56,0))]:
    b=rig.data.edit_bones.new(name);b.parent=rig.data.edit_bones[parent];b.head=(x,-z,y);b.tail=(x,-z,y+.096)
bpy.ops.object.mode_set(mode='OBJECT')
colors=dict(Skin='ffcb98',Top='3155ab',Hair='854326',Iris='49291c',Pants='b55727',Shoes='ffe4bf',Lens='65689c',Detail='ffffff')
def linear(h):return tuple(((c/255+.055)/1.055)**2.4 for c in bytes.fromhex(h))
mats={}
for key,h in colors.items():
    m=bpy.data.materials.new('Fit'+key);m.use_nodes=True
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value=(*linear(h),1)
    bs.inputs['Roughness'].default_value=.19 if key=='Lens' else .46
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
        if name in ('face','shell','tail','sleeve','cap','pilotHat','shirt','varsity'):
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
manifest={}
for kind in ['giraffe','snow','hamster','beagle','siam','gecko','boy','girl','sheep']:
    group=bpy.data.collections.new('Atelier '+kind);sc.collection.children.link(group)
    parts={};manifest[kind]={'sockets':sockets(),'face':fits[kind],'body':body[kind]}
    glasses();clothes();accessories()
    if kind in ['snow','gecko','beagle','siam','hamster']:face()
    bake()
    targets={'giraffe':['giraffe','giraffeEyes','giraffeSmile'],'sheep':['wool','woolEyes','woolSmile']}.get(kind,[])
    if kind in ('boy','girl'):targets=[p for p in legacy if not p.startswith(('wool','giraffe'))]
    for ob in sc.objects:
        if ob.get('part'):
            ob.hide_set(ob.name not in group.objects and ob.get('part') not in targets)
    f=out/(kind+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_extras=True,use_visible=True,export_cameras=False,export_animations=True,export_animation_mode='ACTIONS',export_optimize_animation_size=True,export_vertex_color='ACTIVE')
    compact(f)
    manifest[kind].update(parts=sorted(list(parts)+targets),sha256=hashlib.sha256(f.read_bytes()).hexdigest())
    print('Fitted',kind,f.stat().st_size,flush=True)
(out/'sockets.json').write_text(json.dumps(manifest,indent=2)+'\n')
for ob in sc.objects:
    if ob.get('part'):
        on=ob.name.startswith('snow_') and ob['part'] in ['core','face','open','tail','cargo','classic','shell','sleeve','leather']
        ob.hide_set(not on);ob.hide_render=not on
sc['collectionVersion']='Atelier 2.0'
for key,h in {'Top':'ac4835','Pants':'423c39','Shoes':'3a3634','Iris':'85b6c8','Skin':'fff0df'}.items():
    next(n for n in mats[key].node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'].default_value=(*linear(h),1)
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/atelier-20.blend'),compress=True)
