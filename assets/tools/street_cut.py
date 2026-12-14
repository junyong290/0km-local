"""Street 2.3 • sculpt in sheet coordinates. Positive depth faces the viewer.
Bodies, wardrobe and motion share the metre-space Atlas rig in figure.py.
"""
import bpy, math, random
import numpy as np
from math import pi,tau,cos,sin,exp,sqrt,atan2
from mathutils import Vector


def init(context):
    global g, u, reptile, uv
    g=context
    u=g.unit
    reptile=g.kind=='croc'
    uv={}


def pos(x,y,d):
    return x*u,(g.sole-y)*u,-d*u


def bulb(x,y,d,a,b,c,m,t=0,e=1,n=24,k=14):
    g.oval(*pos(x,y,d),a*u,b*u,c*u,m,t,e,n,k)


def line(points,m,n=9):
    g.sweep([(*pos(x,y,d),r*u) for x,y,d,r in points],m,n)


def eye(s,x,y,d,w,h,r):
    # Layered sclera, cornea and cut eyelid share a curved orbital boundary.
    g.part='open'
    bulb(s*x,y,d,w,h,35,'fff1da',n=36,k=22)
    bulb(s*(x-4),y-1,d+27,r+2,r+2,10,'422b1c')
    bulb(s*(x-4),y,d+29,r,r,11,'Iris',n=32)
    bulb(s*(x-4),y-1,d+38,r*.57,r*.56,7,'201716',n=28)
    bulb(s*(x-4)-4,y-9,d+45,3.4,2,1.2,'f5e6cd')
    shade=[]
    for j in range(15):
        a=j/14*pi*.498
        ring=[]
        for i in range(44):
            b=i*tau/44
            xx=w*1.088*cos(b)*cos(a)
            ring.append(pos(s*(x+xx),y-12-xx*.119-h*1.24*sin(a),d+46*sin(b)*cos(a)))
        shade.append(ring)
    g.mesh(shade,'Skin')
    edge=[(s*(x+w*1.1*cos(a)),y-12-w*.131*cos(a),d+46*sin(a),2.4 if reptile else 3.6)
          for a in [i*pi/14 for i in range(15)]]
    line(edge,'564122' if reptile else '241813')
    g.part='closed'
    line([(s*(x-32),y-1,d+31,2),(s*x,y+6,d+39,4),(s*(x+32),y-4,d+25,2)],'3b271a')
    g.part='face'


def crocodile():
    # Bridge, cheek and long tip in one longitudinal surface. The jaw line
    # rises towards the cheek and the underside narrows into the throat.
    profile=g.smooth([(-151,2,215,226,235),(-137,90,160,263,280),
        (-98,146,137,243,310),(-48,178,131,226,323),(3,191,139,226,332),
        (54,175,158,250,331),(91,147,176,266,323),(122,122,195,273,314),
        (183,99,210,276,307),(245,94,212,276,306),(302,103,198,276,312),
        (332,97,205,276,308),(352,69,221,276,300),(362,34,242,275,289),
        (365,2,261,274,276)],6)
    # A single closed shell. A continuous lip loop separates pigments, so
    # there is no interior cap peeking through the nape at grazing angles.
    rows=[]
    for d,w,top,seam,bottom in profile:
        ring=[]
        for i in range(96):
            a=i*tau/96
            x=w*g.sp(cos(a),.89);v=abs(sin(a))**.79
            cut=seam+(276-seam)*v*.62
            y=cut+(bottom-cut)*v if i>=48 else cut-(cut-top)*v
            div=exp(-((abs(x)-57)/11)**2-((d-339)/13)**2)
            ring.append(pos(x,y+(16*div if i<48 else 0),d))
        rows.append(ring)
    g.mesh(rows,'Skin')
    colors=g.parts['face'][3]
    for j in range(len(rows)):
        for i in range(48,96):colors[j*96+i]='f4cf89'
    for s in (-1,1):
        line([(s*w,y,d,1.24) for d,w,t,y,b in profile[23::2]],'53381b')
        bulb(s*67,176,66,67,62,56,'Skin',s*.09,n=36,k=22)
        eye(s,67,181,104,44,36,25)
        # Sink a darker funnel into the nostril instead of gluing a disc to it.
        bulb(s*57,230,337,11,10,6,'584b25',n=18)
        for x,d,y in ((92,337,274),(127,115,271)):
            g.loft([(pos(0,y+h,0)[1],r*u,r*u,s*(x+shift)*u,-d*u)
                    for h,r,shift in g.smooth([(-5,6,0),(-1,10,0),(7,9,0),(19,5,-1),(21,1,-2)])],'ffe6b7',n=20)
        for y,d in [(216,-134)]:
            bulb(s*48,y,d,43,31,25,'Skin',s*.08,.56)
    bulb(0,161,-118,56,26,24,'Skin',e=.54)
    line([(-34,275,362,1.25),(0,274,365,1.25),(34,275,362,1.25)],'53381b')
    g.part='tail';g.bone='Flick'
    path=g.smooth([(70,624,57),(122,639,70),(186,655,63),(254,668,49),
                   (320,679,31),(376,680,14),(391,677,1)],5)
    g.mesh([[pos(w*cos(a),y+w*sin(a),-d) for a in [tau*i/36 for i in range(36)]]
            for d,y,w in path],'Skin')
    for j in range(len(path)):
        for i in range(18):g.parts['tail'][3][j*36+i]='f4cf89'
    for j in range(6):
        d,y,w=path[6+4*j]
        r=w*.43
        bulb(0,y-w,-d,r,r*.71,r*.87,'Skin',e=.55)
        for s in (-1,1):bulb(s*w*.78,y-w*.55,-d,r*.64,r*.73,r*.9,'Skin',e=.62)


def pelt(rows):
    # Record longitudinal UV strips before joining the other pieces.
    start=len(g.parts.get(g.part,[[]])[0])
    uv[g.part]=start,len(rows),len(rows[0])
    g.mesh(rows,'Skin')


def leopard():
    rows=[]
    for j in range(53):
        a=(j/52-.5)*3.13
        y=245+146*sin(a)
        w=188*cos(a)**.91*(1+.068*sin(2*a))
        r=155*cos(a)**.91
        rows.append([pos(w*sin(q),y,4+r*cos(q)) for q in [(i/88-.5)*tau for i in range(88)]])
    pelt(rows)
    for s in (-1,1):
        # Rolled black rim around a shallow cream ear well.
        bulb(s*144,141,-4,60,61,40,'312927',n=34,k=22)
        bulb(s*144,142,20,38,40,22,'ffe6bf',n=28)
        bulb(s*144,139,-39,18,18,7,'ffecd2')
        eye(s,58,257,135,50,43,29)
    bulb(0,334,124,113,53,61,'ffe9ca',e=.93,n=42,k=22)
    for s in (-1,1):
        bulb(s*35,325,158,52,32,37,'ffe9ca',n=30,k=16)
        for x,y,d in ((52,310,191),(61,320,189),(48,319,194)):
            bulb(s*x,y,d,2.9,2.9,2,'503225',n=10,k=6)
    g.loft([(pos(0,y,0)[1],w*u,r*u,0,-194*u) for y,w,r in
            g.smooth([(289,8,6),(292,25,13),(300,29,16),(312,17,12),(322,3,5)])],'2b211b',n=28)
    line([(24,355,181,.8),(9,352,184,1.6),(0,346,189,1.7),(-25,356,185,2.3),
          (-49,354,180,2.2),(-66,335,183,2.3)],'41271c')
    line([(-62,332,184,1),(-66,335,184,2.5),(-70,340,184,1)],'41271c')
    g.part='tail';g.bone='Flick'
    path=g.smooth([(0,628,-74,31),(14,653,-134,30),(49,682,-174,30),
           (104,700,-210,31),(145,685,-228,32),(157,646,-238,32),
           (150,597,-235,32),(149,581,-231,27),(149,565,-227,15),(149,561,-226,1)],6)
    rows=[]
    normal=Vector((1,0,0))
    for i,(x,y,d,r) in enumerate(path):
        v=(Vector(path[min(i+1,len(path)-1)][:3])-Vector(path[max(i-1,0)][:3])).normalized()
        side=v.cross(normal).normalized();normal=side.cross(v).normalized()
        rows.append([pos(*(Vector((x,y,d))+r*(normal*cos(q)+side*sin(q)))) for q in [j*tau/32 for j in range(32)]])
    pelt(rows)


def head():
    g.part='face';g.bone='Head'
    if reptile:crocodile()
    else:leopard()

def drape(t,a,x,y,z):
    # Keep armhole and cuff locked. Elbow ridges drift round the arm.
    f=sin(pi*t)
    ripple=.011*cos(t*25+2.1*cos(a)+.7*sin(3*a))*exp(-((t-.77)/.167)**2)
    puff=f*(.041+.05*t+ripple*1.51)
    if not g.street:
        puff*=min(1,g.sleeveR/.114,(g.N-g.C)/.419)
        if g.pet:z-=.027*f
    return x+puff*(.52+.48*cos(a)),y+f*(.021*cos(a)-.006)+.22*ripple*f,z+sin(a)*puff*.89


def piping(s,layer,start,sw):
    if g.part!='racerArm':return
    vs,fs,_,cs=g.parts[g.part]
    # Insert stitched panels flush in the sleeve, inheriting every weight.
    for i in range(len(layer)-1):
        for j in range(-5,6):
            cs[start+i*32+j%32]='9a482b' if j in (-5,5,0) else 'ffe3ba'

    # A piping cord, with identical loop weights, stays crisp at a distance.
    for j in (4,28):
        offset=len(vs)
        run=range(1,len(layer)-4)
        g.cord([(*layer[i][j],.0058) for i in run],'983d22',7)
        for i in run:
            for k in range(7):sw[offset+(i-1)*7+k]=sw[start+i*32+j]


def finish(row,seam):
    w=g.torso
    for racer in (True,False):
        g.part='racer' if racer else 'washed'
        g.loft([(g.H+v,g.A*r,g.B*r) for v,r in
                [(-.042,.943),(-.039,.969),(-.023,.975),(.006,.966),(.062,.904)]],
                'ffe8cf',n=52,e=.9,w=w,fold=.012)
        if racer:
            # Open centre, placket curving into the stand collar.
            front=[]
            for i in range(37):
                t=.945*i/36;y=row(t)
                radius=.016+.028*(1-min(1,t*2))**2+.131*max(0,(t-.48)*2)**1.67
                ring=[]
                for j in range(28):
                    x=radius*cos(tau*j/28)
                    ring.append((x,y,seam(x,y)-.008-.007*sin(tau*j/28)))
                front.append(ring)
            g.mesh(front,'ffead2',w)
            for s in [-1,1]:
                edge=[(s*x,y,z-.013,.008) for x,y,z in [r[0] for r in front]]
                g.cord(edge,'846751',8,w)
                for x,y,z,r in edge[::2]:
                    g.oval(x,y,z-.006,.009,.004,.006,'deb98e',k=5,n=9,w=w)
                g.sweep([(*edge[-1][:3],.024),(s*.205,g.N-.01,-.15,.039),
                    (s*.251,g.N+.009,0,.049),(s*.18,g.N-.004,.196,.047),
                    (0,g.N-.008,.224,.047)],'Top',16,w)
                g.sweep([(s*x,row(t),seam(x,row(t))-.006,.014) for x,t in
                         [(.194,.445),(.239,.34),(.274,.21)]],'f6d7b2',9,w)
            y=row(.426);z=seam(0,y)
            g.oval(0,y,z-.037,.018,.04,.012,'c99764',e=.41,w=w)
            g.oval(0,y-.012,z-.048,.009,.015,.004,'564331',e=.42,w=w)
        else:
            # Deep folded hood, hollow rolled edge and a dropped back point.
            hood=[]
            for i in range(22):
                t=i/21
                ring=[]
                for j in range(44):
                    a=j*tau/44
                    x=.294*cos(a)*(.96-.91*(1-t)**1.9)
                    y=row(.47+.569*t)+.03*abs(cos(a))*(1-t)
                    z=.266+.067*sin(t*pi)+(.026+.058*sin(t*pi*.75))*sin(a)-.071*t*t
                    ring.append((x,y,z))
                hood.append(ring)
            g.mesh(hood,'Top',w)
            g.cord([(*r[11],.005) for r in hood],'Top',7,w)
            for s in (-1,1):
                for dy,dx in [(0,0),(-.056,.008)]:
                    g.sweep([(0,row(.79)+dy*.21,-.267,.012),
                            (s*.128,g.N-.044+dy*.73,-.207,.041),
                            (s*(.254+dx),g.N-.009+dy,-.084,.057),
                            (s*.281,g.N+.005+dy,.036,.06),
                            (s*.215,g.N+.014+dy,.185,.07),(-s*.04,g.N+.022+dy,.24,.083)],'Top',16,w)
            pouch=[]
            for i in range(21):
                t=i/20
                r=.226-.091*g.ease(t)
                ring=[]
                for j in range(40):
                    a=j*tau/40
                    x=r*g.sp(cos(a),.56);y=row(.128+.37*t)
                    ring.append((x,y,seam(x,y)-.009-(.011+.012*sin(t*pi))*sin(a)))
                pouch.append(ring)
            g.mesh(pouch,'Top',w)
            for edge in [pouch[-1][:21],pouch[0][:21],*[ [r[j] for r in pouch] for j in (1,19)]]:
                g.cord([(x,y,z-.002,.004) for x,y,z in edge],'716766',7,w)
            star=[]
            for i in range(11):
                a=i*pi/5;r=.033 if i%2==0 else .012
                x=-.145+r*sin(a);y=row(.662)+r*cos(a)
                star.append((x,y,seam(x,y)-.009,.0024))
            g.cord(star,'ddcbb7',7,w)
        # Bound rib trim.
        for i in range(76):
            a=tau*i/76
            x=(g.A+.008)*g.sp(cos(a),.896);z=(g.B+.008)*g.sp(sin(a),.896)
            if abs(x)>.036 or z>0:g.cord([(x,row(t),z,.0026) for t in (.025,.104)],'Top',5,w)
    g.part='shell'


def trousers(s,l,cargo):
    g.part='wideCargo' if cargo else 'wideDenim'
    knee=g.joint('Thigh'+l,'Shin'+l,g.knee,.255)
    def weight(p):
        t=g.ease((p[1]-g.hip+.147)/.125)
        return {'Hip':t,**{k:v*(1-t) for k,v in knee(p).items()}}
    rows=[]
    # Cloth breaks against the instep, then pools at the heel.
    for i in range(44):
        t=i/43;ring=[]
        for j in range(40):
            q=j*tau/40
            ridge=t+.049*cos(q*2+s)+.036*sin(3*q+t*6)+.016*s*sin(3*q)
            pinch=.016*cos(ridge*28)*exp(-((t-.24)/.177)**2)+.009*cos(6*q+7*t)*sin(pi*t)
            r=.946+.103*sin(pi*t)+.057*exp(-((t-.19)/.18)**2)-.132*t
            x=s*(g.legX*(1-.232*t*t)+(.007 if cargo else .004))
            x+=g.sp(cos(q),.846)*(g.fwidth*r+pinch)
            y0=.083+.018*(cos(q)*s)**2+.151*max(0,-sin(q))**2
            y=y0+(g.H+.003-y0)*t+.014*sin(q*3+s)*sin(pi*t)
            z=g.sp(sin(q),.85)*(.201*r+pinch+.026*t+.039*max(0,sin(q))*(1-t)**2)-.008*(1-t)
            ring.append((x,y,z))
        rows.append(ring)
    g.mesh(rows,'Pants',weight)
    thread='98633e' if cargo else 'c49361'
    j=0 if s>0 else 20
    g.cord([(*r[j],.004) for r in rows],thread,6,weight)
    for i in (0,2):
        g.cord([(*p,.005 if i==0 else .002) for p in rows[i]+rows[i][:1]],'Pants' if i==0 else thread,7,weight)
    # Work pockets on the outside, jeans patch pockets at the seat.
    for side in ([True,False] if cargo else [False]):
        y=g.H-(.196 if side else .131)
        x=s*(g.legX+g.fwidth*.87 if side else g.legX*.98)
        z=.013 if side else .195
        a,b=(.039,.096) if side else (.091,.043)
        g.oval(x,y,z,a,.091,b,'Pants',e=.34,n=24,k=14,w=weight)
        for i in [-1,1]:
            g.cord([(x+(s*a if side else i*a*.81),y+dy,z+(i*b*.8 if side else b),.002)
                    for dy in (-.072,0,.066)],thread,6,weight)
        if side:g.oval(x+s*.014,y+.055,z,a,.032,b+.008,'Pants',e=.32,w=weight)
    if not cargo:
        g.oval(s*.088,g.H-.048,.214,.022,.059,.021,'Pants',e=.42,w=weight)
        g.cord([(s*.088,g.H-.075,.236,.002),(s*.088,g.H,.236,.002)],thread,7,weight)
    g.cord([(s*.02,g.H-.095,-.171,.002),(s*.027,g.H-.04,-.211,.002),(s*.03,g.H,-.214,.002)],thread,6,weight)


def sneaker(s,l):
    g.part='court';g.bone='Foot'+l
    a=g.fwidth*.985;b=a*1.42;x=s*g.legX
    for profile,shade in [
        ([(.002,.899,0),(.008,.98,0),(.028,1,0),(.044,.995,0)],'ad632b'),
        ([(.043,.994,0),(.049,1,0),(.075,.999,0),(.084,.957,0)],'ffe8c9'),
        ([(.075,.951,0),(.113,.946,0),(.145,.868,0),(.178,.771,.028),(.203,.681,.054),(.227,.63,.062)],'Shoes')]:
        g.loft([(y,a*r,b*r-(.014 if y>.08 else 0),x,d-.062) for y,r,d in profile],shade,n=36,e=.738)
    g.oval(x,.139,-b*.772,.119,.031,.098,'ffecd3',e=.7,n=28)
    for side in (-1,1):
        g.sweep([(x+side*a*t,y,z,.021) for t,y,z in
                 [(.52,.091,-b*1.035),(.715,.125,-b*.752),(.55,.186,-b*.371),(.43,.201,-.045)]],'Shoes')
        g.oval(x+side*a*.862,.118,-.029,.016,.055,.091,'f6e2c5',side*.3,.62)
    for i in range(4):
        y=.17+.015*i;z=-b*1.04+.041*i
        g.sweep([(x+t*.09,y+.016*(1-t*t),z,.01) for t in (-1,0,1)],'fff0d9',9)
    for i in range(11):
        q=i*pi/10
        g.oval(x+a*.983*cos(q),.021,-.064-b*.988*sin(q),.004,.011,.004,'834322',n=6,k=4)
    for i in range(7):
        g.oval(x+.025*(i-3),.179,-b*.944,.003,.002,.004,'a28362',n=7,k=5)


def outfit():
    for s,l in [(-1,'L'),(1,'R')]:
        for cargo in [True,False]:trousers(s,l,cargo)
        sneaker(s,l)
        if reptile:
            g.part='core';g.bone='Hand'+l
            for i in range(3):
                g.oval(s*(g.wrist+.041*(i-1)),g.C-.133+.012*(i-1)**2,g.pawZ-.061,
                       .018,.025,.023,'f9dba7',s*.34)

def texture(name,rgb,noncolor=False):
    h,w=rgb.shape[:2]
    image=bpy.data.images.new(name,w,h,alpha=False)
    if noncolor:image.colorspace_settings.name='Non-Color'
    rgba=np.ones((h,w,4),np.float32);rgba[:,:,:3]=rgb
    image.pixels.foreach_set(rgba.ravel());image.update();image.pack()
    return image


def markings():
    # Head above tail in a single packed atlas. Broken, undulating rosettes
    # painted by angular distance; the pole and centre back have no cut line.
    rng=random.Random(51)
    mask=np.ones((1024,1024),np.float32)
    def stamp(cx,cy,rx,ry,speck=False):
        l,h=int(cy-ry*1.5),int(cy+ry*1.5)+1
        if h<0 or l>1023:return
        y,x=np.mgrid[max(0,l):min(1024,h),int(cx-rx*1.6):int(cx+rx*1.6)+1]
        dx=(x-cx)/rx;dy=(y-cy)/ry
        a=np.arctan2(dy,dx)+rng.random()*tau
        r=np.hypot(dx,dy)+.048*np.cos(3*a)+.037*np.sin(6*a)
        d=r-.75 if speck else np.maximum(abs(r-.719)-.261-.062*np.sin(a*5),
                            np.maximum(np.cos(a)-.97,np.cos(2*a+1.7)-.987)*4)
        old=mask[y,x%1024]
        mark=np.clip(.5+d*min(rx,ry),0,1)
        mask[y,x%1024]=np.minimum(old,mark)
    for j,num in enumerate([4,7,11,13,13,13,10,6,4]):
        for k in range(num):
            cx=(512+(k+.5*(j%2)+rng.uniform(-.12,.12))*1024/num)%1024
            cy=1023-(.072+.106*j+rng.uniform(-.012,.012))*684
            if abs(cx-512)<(121 if j in [4,5,6] else 92 if j>=3 else 0):continue
            stamp(cx,cy,1024/num*rng.uniform(.315,.434),rng.uniform(29,39))
            if rng.random()<.54:stamp(cx+441/num,cy+32,10,9,True)
    for j in range(4):
        for i in range(4):stamp((i+.5*(j%2))*256+50,26+j*36,rng.uniform(80,115),18)
    mask[152:166]=0
    mask[179:312]=0
    rgb=mask[:,:,None]+(1-mask[:,:,None])*np.array([.192,.249,.426])
    image=texture('Bengal ink',rgb)
    m=g.mats['Skin'];tree=m.node_tree
    tex=tree.nodes.new('ShaderNodeTexImage');tex.image=image
    bs=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
    mul=tree.nodes.new('ShaderNodeMixRGB');mul.blend_type='MULTIPLY'
    mul.inputs[0].default_value=1;mul.inputs[2].default_value=(*g.linear('f6ac49'),1)
    tree.links.new(tex.outputs[0],mul.inputs[1]);tree.links.new(mul.outputs[0],bs.inputs[0])
    for ob in g.group.objects:
        if ob.type!='MESH':continue
        me=ob.data
        start,h,w=uv.get(ob['part'],(0,0,0))
        for f in me.polygons:
            if me.materials[f.material_index]!=m:continue
            wrap=w and {0,w-1}.issubset({(v-start)%w for v in f.vertices})
            for i in f.loop_indices:
                v=me.loops[i].vertex_index-start
                xy=(.5,.314)
                if 0<=v<w*h:
                    y,x=divmod(v,w)
                    xy=(1 if wrap and not x else x/w,1-y/(h-1)*.668 if ob['part']=='face' else .01+.286*y/(h-1))
                me.uv_layers.active.data[i].uv=xy


def fabric(*, garments_only=False):
    tones={'Top':'493e38' if reptile else '373438','Pants':'66432c' if reptile else '536379',
           'Iris':'d28a20' if reptile else '92843f','Skin':'887c42' if reptile else 'f6ac49','Shoes':'352d29'}
    for name,rgb in tones.items():
        bs=next(n for n in g.mats[name].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        bs.inputs['Base Color'].default_value=(*g.linear(rgb),1)
    if not reptile and not garments_only:markings()
    y,x=np.mgrid[0:128,0:128];grain=np.random.default_rng(7).normal(0,.065,(128,128))
    weave=np.cos((x*3+y)*pi/4)*.076+grain
    normal=texture('Brushed twill',np.stack([.5+weave,.5+weave.T,.99-weave**2],axis=-1),True)
    for name in ['Top','Pants']:
        tree=g.mats[name].node_tree
        tex=tree.nodes.new('ShaderNodeTexImage');tex.image=normal
        node=tree.nodes.new('ShaderNodeNormalMap');node.inputs['Strength'].default_value=.45
        bs=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
        tree.links.new(tex.outputs[0],node.inputs['Color']);tree.links.new(node.outputs[0],bs.inputs['Normal'])
    for ob in g.group.objects:
        if ob.type!='MESH':continue
        me=ob.data
        # Bias the underarm and folded hem towards soft contact shadow.
        for poly in me.polygons:
            if me.materials[poly.material_index] not in [g.mats['Top'],g.mats['Pants']]:continue
            for i in poly.loop_indices:
                v=me.loops[i].vertex_index
                x,d,y=me.vertices[v].co
                me.uv_layers.active.data[i].uv=(x*3.74+d*3.32,y*4.23+d*1.58)
                ao=1-.19*exp(-((y-g.H)/.055)**2)-.18*exp(-((abs(x)-g.shoulder)/.065)**2-((y-g.elbow)/.192)**2)
                if ob['part']=='wideDenim':
                    ao*=.78+.22*exp(-((y-.36)/.142)**2)*(.5+.5*cos(58*y+12*abs(x)))
                if ob['part'] in ('shell','washedArm','racerArm','washed','racer'):
                    ao*=.96+.036*cos(118*x+51*y)*sin(67*y+43*d)
                me.color_attributes['Pigment'].data[v].color=(ao,ao,ao,1)
