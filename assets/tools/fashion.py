"""Blender pattern library. Run figure.py -- leopard --fashion [cut ...].
The welded block comes from the same raglan pattern as Kai and Leo.
Each library uses the Atlas rest pose. No external images or file links.
"""
from math import cos, sin, exp, pi, tau, sqrt, atan2
import bpy, bmesh, json, sys
from pathlib import Path

metal='Metal'
cream='f7e5cc'
black='29242a'
main='Dye'
skin='Skin'

BASICS={'coat':(.005,.072),'tee':(-.018,-.035),'zip':(.02,.035),
        'varsity':(.025,.021),'shirt':(.063,.019),'leather':(.013,.005),'knit':(.045,.023)}

def jacket(item):
    g.parts.clear()
    flag=set(item['features'])
    accent=item['accent']
    weave=item['fabric']
    loose='loose' in flag
    short=bool(flag & {'short','bare'})
    panel='vest' in flag or 'bib' in flag
    quilt=weave=='quilt'
    dress='trench' in flag or item['id']=='coat'
    band='tuck' in flag
    puff=1.12 if quilt else 1.07 if loose else .97 if band else 1.02
    size=1.19 if 'flare' in flag else 1.1 if dress or 'dart' in flag else .91 if band else 1
    profile=g.smooth([(0,.93*size,.92),(.032,size,.982),(.099,size,1.01),(.206,puff,1.03),(.41,1.01,1.01),(.62,.93,.95),(.78,.856,.86),(.89,.73,.76),(.96,.54,.62),(1,.32,.47)],4)
    if 'overlap' in flag:
        profile=[(t,a*(1+.138*(1-t)**2),d) for t,a,d in profile]
    if quilt or weave=='leather':
        amp=.067 if quilt else .021
        profile=[(t,x*(1+amp*sin(26*t)),z*(1+amp*sin(26*t))) for t,x,z in profile]
    # Preserve the legacy premium blocks, grade only the seven everyday cuts.
    cut=item['cut']
    if cut in BASICS and item['id']==cut:
        width,depth=BASICS[cut]
        profile=[(t,x*(1+width*(1-t)),z*(1+depth*(1-t))) for t,x,z in profile]
    g.parts.clear();g.seams.clear()
    g.tailoring(profile)
    body=g.parts['shell']
    arms=g.parts['teeSleeve' if short else 'washedArm']
    vs,fs,ws,cs=body
    for i,(x,z,y) in enumerate(vs):
        t=(y-H)/gap
        if (weave=='rugby' and int((t+.04)*5)%2) or ('yoke' in flag and .61<t<.85) or ('block' in flag and t>.58):
            cs[i]=accent
        else:cs[i]=main
    av,af,aw,ac=arms
    fit={}
    count=21 if short else 35
    for s,l in [(-1,'L'),(1,'R')]:
        rim,start=g.seams['teeSleeve' if short else 'washedArm',l]
        limit=len(av) if s==1 else g.seams['teeSleeve' if short else 'washedArm','R'][1]
        for idx in range(start,limit):
            j=idx-start;t=(j//32)/count
            fit[idx]=min(1,t)*(.58 if short else 1)
            if ac[idx]!='Top':
                fit[idx]=max(.55,min(1,(N-av[idx][2])/(N-g.C)))
                ac[idx]=skin
                continue
            a=tau*(j%32)/32
            x,z,y=av[idx]
            if t<=1:
                q=sin(pi*t)
                ripple=.012*cos(27*t+2*cos(a)) * exp(-((t-.72)/.19)**2)
                fullness=(.029 if short else .008 if loose else -.019 if dress or band else -.011)
                if quilt:fullness+=.018*cos(26*t)
                d=q*(fullness+ripple)
                av[idx]=(x+s*d*(.6+.4*cos(a)),z-d*sin(a),y+.41*d*cos(a))
            stripe='racing' in flag and cos(a)>.49
            contrast=panel or 'varsity' in flag or stripe or ('block' in flag and t<.68) or ('band' in flag and (.42<t<.51 or .57<t<.64)) or (weave=='rugby' and int((1-t)*5)%2)
            if ('turnback' in flag or 'cuff' in flag) and t>.80:
                av[idx]=(av[idx][0]+s*.014*cos(a),av[idx][1]-.014*sin(a),av[idx][2]+.014)
            if item['id']=='varsity' and t>.79:
                ac[idx]=accent if .844<t<.898 or .93<t<.966 else main
            elif 'bare' in flag and t>.08: ac[idx]=skin
            elif t>.80 and 'cuff' in flag:ac[idx]='faf6f3'
            elif 'racing' in flag and cos(a)>.4 and (cos(a)<.5 or cos(a)>.988):ac[idx]='a75030'
            else:ac[idx]=accent if contrast else main
        # Curved arm seam. Copy vertex weights to keep the piping on the fold.
        for col in ([3,29] if 'pipe' in flag else [0] if 'racing' in flag else []):
            ids=[start+32*k+col for k in range(1,count-3)]
            g.part='shell';offset=len(vs)
            g.cord([(av[i][0],av[i][2],-av[i][1],.005) for i in ids],cream if col else 'a35424',6)
            for k,i in enumerate(ids):
                for a in range(6):
                    ws[offset+k*6+a]=aw[i]
                    g.travel[offset+k*6+a]=fit[i]
    # Use one armhole loop in both surfaces. No independent shoulder caps.
    offset=len(vs);vs.extend(av);ws.extend(aw);cs.extend(ac)
    g.travel.update({offset+i:t for i,t in fit.items()})
    weld={offset+start+j:r for (name,l),(rim,start) in g.seams.items()
          if name==('teeSleeve' if short else 'washedArm') for j,r in enumerate(rim)}
    fs.extend(tuple(weld.get(offset+i,offset+i) for i in f) for f in af)
    g.parts.clear();g.part='top';g.parts['top']=body;g.bone='Spine'
    def size_at(t):
        t=min(.999,max(0,t));i=next(i for i,p in enumerate(profile[1:]) if p[0]>=t)
        (u,a,b),(v,c,d)=profile[i:i+2];q=(t-u)/(v-u)
        return A*(a+(c-a)*q),B*(b+(d-b)*q)
    def point(x,t,h=.012):
        a,b=size_at(t)
        return x,H+gap*t,-b*max(.01,1-abs(x/a)**2.22)**.45-h
    def line(path,shade,r=.004,h=.019):
        g.cord([(*point(x,t,h),r) for x,t in path],shade,7,g.torso)
    def placket(x1,x2,start,end,width,shade,h=.016):
        path=[(x1+(x2-x1)*i/22,start+(end-start)*i/22) for i in range(23)]
        line(path,shade,width,h)
        return path
    def patch(outline,shade,h=.024):
        # Thick folded panel, built outward from the chest, then topstitched.
        cx=sum(p[0] for p in outline)/len(outline);cy=sum(p[1] for p in outline)/len(outline)
        path=[]
        for i,(x,y) in enumerate(outline):
            u,v=outline[(i+1)%len(outline)]
            path.extend((x+(u-x)*j/7,y+(v-y)*j/7) for j in range(7))
        def ring(k,d):return [point(cx+(x-cx)*k,cy+(y-cy)*k,d) for x,y in path]
        g.mesh([ring(.95,h-.024),ring(1,h-.009),ring(.985,h),ring(.8,h+.003),ring(.43,h+.004),ring(.04,h+.005)],shade,g.torso)
        border=ring(.92,h+.002)
        g.cord([(*p,.0022) for p in border+border[:1]],g.mix(item['dye'],cream,.32) if shade==main else shade,5,g.torso)
    def button(x,y,h=.035,r=.015,color=metal):
        g.oval(*point(x,y,h),r,r,.008,color,e=.76,n=12,k=6,w=g.torso)
    def hem(t,height,shade):
        a,b=size_at(t)
        g.loft([(H+gap*t+height*u,a+d,b+d) for u,d in [(-1,-.006),(-.81,.009),(-.2,.011),(.81,.008),(1,-.006)]],shade,n=48,e=.9,w=g.torso)
    if item['id']!='coat':hem(.047,.026,main)
    if flag & {'inset','loose','open'} and not dress:hem(.002,.02,cream)
    if 'varsity' in flag:hem(.053,.006,accent)
    if 'hood' in flag:
        hood=cream if weave=='denim' else main
        g.loft(g.smooth([(N-.267,.09,.048,0,.221),(N-.206,.216,.118,0,.211),
            (N-.091,.284,.138,0,.19),(N-.015,.251,.128,0,.167),(N+.012,.171,.093,0,.152)]),hood,n=40,e=.86,w=g.torso,fold=.027)
        for s in (-1,1):
            g.sweep([(s*x,N-y,z,r) for x,y,z,r in [(.01,.115,-.248,.021),(.145,.059,-.168,.056),(.218,.033,-.02,.065),(.187,.046,.169,.066),(.028,.083,.237,.063)]],hood,15,g.torso)
            if 'cord' in flag or hood==cream:
                placket(.114*s,.119*s,.855,.583,.007,black if hood!=cream else cream,.045)
                button(.114*s,.835,.054,.019)
                button(.119*s,.58,.049,.013,black)
    else:
        high=.116 if 'turtle' in flag else .085 if 'stand' in flag else .047
        c=accent if panel or 'polo' in flag or 'open' in flag else main
        g.loft([(N+y,.215*k,.227*k) for y,k in [(-.107,.964),(-.095,1.075),(-.076,1.05),(-.072+high,1.012),(-.068+high,.944),(-.07+high,.66)]],c,n=38,w=g.torso)
    if 'open' in flag or 'v' in flag or panel:
        v=.64 if 'v' in flag else .38 if 'tie' in flag else .03 if 'open' in flag else .72
        patch([(-.135,.91),(.135,.91),(.069,v),(-.069,v)],accent if panel or 'polo' in flag else cream if not 'bare' in flag else black,.019)
    for s in (-1,1):
        if flag & {'shirt','lapel','polo'}:
            color=accent if 'polo' in flag and 'lapel' not in flag else main
            if 'tuck' in flag and 'shirt' in flag:
                # Turned point collar with a narrow shadow seam.
                points=[(s*x,t) for x,t in [(.004,.77),(.087,.912),(.185,.793),(.153,.618),(.073,.72)]]
                line(points[2:]+points[:1],g.mix(item['dye'],black,.49),.005,.064)
                patch(points,color,.071)
            else:
                patch([(s*x,t) for x,t in [(.012,.812),(.098,.942),(.195,.827),(.14,.694),(.068,.758)]],color,.066)
        if 'lapel' in flag:
            patch([(s*x,t) for x,t in [(.059,.805),(.21,.744),(.083,.432),(.036,.322),(.044,.66)]],main,.069)
        if 'open' in flag or ('dart' in flag and item['id']!='coat'):placket(s*.065,s*.046,.025,.72,.009,main,.028)
        if 'slash' in flag or 'welt' in flag:
            path=placket(s*.234,s*.175,.162,.413 if 'slash' in flag else .21,.019,cream if 'racing' in flag or 'varsity' in flag else black if weave=='nylon' else main)
            line(path,metal if weave=='nylon' else main,.003,.035)
        if 'stripe' in flag:placket(s*.068,s*.157,.665,.826,.009,cream,.057)
        if 'chest' in flag and weave=='denim':placket(.057*s,.144*s,.093,.441,.004,'d39c54')
        if 'chest' in flag and weave=='wool':button(.143*s,.805,.049,.012)
        if 'epaulet' in flag or (dress and item['id']!='coat') or 'stud' in flag:button(s*.191,.789,.032)
        if 'cinch' in flag:
            line([(s*.194,.055),(s*.205,-.049),(s*.17,-.083),(s*.164,.022),(s*.194,.055)],black,.006)
            button(s*.192,.052,.026,.021,black)
        for t in ([.335,.69] if 'four' in flag else [.35] if 'patch' in flag or 'pocket' in flag else [.61] if 'chest' in flag or ('flap' in flag and s<0) else []):
            a=s*.157;w=.093 if t<.4 else .077
            color=accent if 'flap' in flag and weave=='fleece' else main
            patch([(a-w,t+.124),(a+w,t+.124),(a+w,t-.103),(a+.78*w,t-.14),(a-.78*w,t-.14),(a-w,t-.103)],color,.032)
            if not 'pocket' in flag:
                patch([(a-w,t+.137),(a+w,t+.137),(a+w,t+.053),(a,t+.021),(a-w,t+.053)],color,.054)
                button(a,t+.071,.067,.012)
        if 'breast' in flag:placket(.08*s,.205*s,.64,.64,.009,metal)
    if 'overlap' in flag:
        patch([(-.18,.06),(.014,-.012),(.072,.094),(.057,.555),(-.048,.68),(-.086,.392)],main,.035)
    if 'pouch' in flag or 'bib' in flag:
        t=.15 if 'pouch' in flag else .34
        patch([(-.217,t),(.217,t),(.215,t+.123),(.138,t+.323),(-.138,t+.323),(-.215,t+.123)],main,.034)
        if 'bib' in flag:
            for s in (-1,1):
                placket(s*.127,s*.153,.605,.91,.03,main,.024)
                button(s*.128,.636,.067,.023)
    if flag & {'zip','half','skew'}:
        path=placket(.0 if 'skew' not in flag else .18,.0,.063 if 'zip' in flag else .49,.888,.015,black,.035)
        line(path,metal,.005,.05)
        for x,t in path[1:]:button(x,t,.054,.005)
        button(0,.815,.061,.019)
        placket(.0,-.008,.813,.737,.009,'e67b25' if 'cord' in flag else metal,.063)
    if flag & {'button','double','henley','snap','pearl'}:
        for s in ([-1,1] if 'double' in flag else [0]):
            for t in ([.755,.658] if 'henley' in flag else [.145,.325,.505,.685]):
                x=s*.106 if s else .086 if 'open' in flag else 0
                button(.028 if 'overlap' in flag else x,t,.05,.017,cream if 'pearl' in flag or 'shirt' in flag else metal)
    if 'tie' in flag:patch([(-.024,.842),(.024,.842),(.05,.412),(0,.32),(-.05,.412)],'a64224',.063)
    if 'belt' in flag:
        t=.326 if dress else .142
        hem(t,.031,main if dress else black)
        patch([(-.048,t+.06),(.048,t+.06),(.048,t-.06),(-.048,t-.06)],metal,.065)
    if 'quilt'==weave:
        for t in (.192,.416,.655):hem(t,.006,main)
    if 'button' in flag and 'open' not in flag:
        placket(0,0,.061,.796,.012,main,.02)
    if 'stand' in flag or 'turtle' in flag:
        hem(.873,.054,accent if 'yoke' in flag else main)
    if 'dart' in flag:
        for s in (-1,1):placket(s*.17,s*.11,.083,.72,.004,main)
    if item['id']=='coat':winter_hem()
    elif dress:coat_skirt(True)
    if item['id'] not in BASICS:return
    # Structural panels follow the body skin. Keep the surface tint on Dye
    # and reserve Trim for thread, horn, contrasting fabric and hardware.
    if cut in ('coat','leather'):
        wool=cut=='coat'
        patch([(-.146,.9),(.146,.9),(.004,.49)],'e6d8bd' if wool else '222126',.028)
        for s in (-1,1):
            def mirror(pts):return [(s*x,t) for x,t in pts]
            notch=mirror([(.002,.465),(.128,.928),(.219,.804),(.139,.773),
                          (.218,.724),(.037,.434),(.0,.386)])
            line(notch[2:],black if not wool else '664631',.006,.069)
            # Two overlapping folds at the gorge prevent a flat triangular bib.
            patch(mirror([(.0,.466),(.099,.807),(.21,.73),(.025,.371),(.0,.352)]),main,.073)
            patch(mirror([(.075,.762),(.119,.937),(.208,.826),(.149,.768)]),main,.081)
            if wool:
                patch(mirror([(.15,.324),(.293,.365),(.294,.269),(.17,.225)]),main,.039)
                for t in (.085,.278,.472):
                    button(s*.094,t,.046,.022,'503426')
                    button(s*.094,t,.055,.014,'745039')
                    for u in (-.005,.005):button(s*.094+u,t,.063,.0026,black)
            else:
                button(.161*s,.715,.09,.014)
                button(.151*s,.818,.095,.01)
                placket(.24*s,.179*s,.16,.397,.004,metal,.04)
        if wool:
            placket(-.049,-.049,.006,.414,.004,'72523f',.028)
            placket(-.059,-.059,.012,.423,.006,main,.035)
        else:
            path=placket(-.079,.124,.065,.79,.016,black,.05)
            line(path,metal,.006,.065)
            for x,t in path:button(x,t,.07,.005)
            placket(.065,.049,.579,.477,.012,metal,.089)
            placket(-.226,-.125,.566,.625,.007,metal,.05)
            patch([(.095,.017),(.26,.023),(.231,.115),(.1,.107)],main,.038)
            button(.144,.065,.052,.016)
    elif cut=='varsity':
        hem(.014,.005,accent)
        hem(.845,.005,accent)
        placket(0,0,.035,.863,.024,main,.024)
        # Embroidered stadium zero with an inner return and a wing.
        for radius in (.041,.048):
            line([(.146+radius*cos(i*pi/12),.604+radius*1.96*sin(i*pi/12)) for i in range(25)],accent,.005,.041)
        for i in range(3):placket(.195,.244-.011*i,.611-.026*i,.654-.03*i,.006,accent,.041)
    elif cut=='shirt':
        patch([(.085,.574),(.235,.574),(.23,.387),(.16,.345),(.086,.39)],main,.034)
        placket(.085,.234,.552,.552,.006,main,.046)
        button(.16,.507,.052,.01,cream)
        placket(-.022,-.022,.042,.762,.002,accent,.029)
    elif cut=='zip':
        for s in (-1,1):
            patch([(s*x,t) for x,t in [(.034,.121),(.243,.121),(.24,.236),(.142,.446),(.034,.446)]],main,.037)
            placket(s*.228,s*.134,.226,.421,.009,main,.047)
    elif cut=='tee':
        for t in (.067,.081):hem(t,.0021,main)
        for s in (-1,1):placket(.117*s,.246*s,.923,.727,.0034,main,.018)
        hem(.864,.02,main)
    elif cut=='knit':
        hem(.098,.013,main)
        hem(.831,.01,main)
        # Raised ribs stop at the neck band and taper at each side.
        for i in range(-12,13):
            f=i/13
            line([(f*size_at(t)[0],t) for t in [j/40 for j in range(5,33)]],main,.005,.002)

def lower_weight(p):
    x,y,z=p
    t=g.ease((H+.012-y)/.16)
    side=g.ease(.5+x/.146)
    # Three weights on the centre line. The front rides the thighs and
    # the rear vent stays above the tail root when the hips bend.
    return {'Hip':1-t,'ThighL':t*(1-side),'ThighR':t*side}

def winter_hem():
    # A separate half-coat block. The premium trench is much longer and
    # requires narrow trousers. This shorter vent also clears the tail root.
    rings=[]
    for i in range(16):
        t=i/15;ring=[]
        for j in range(65):
            u=j/64
            angle=(u-.5)*(tau-2*(.012+.154*t**3))
            y=H+.048-.202*t+.136*t*max(0,cos(angle))**3
            # Square off the front quarters around the outside cargo pockets.
            # Grade the coat, never shrink the underlying shorts.
            flare=g.ease(t/.44)
            u,v=sin(angle),cos(angle)
            reach=(abs(u)**5+abs(v)**5)**(-.2)
            drape=1+(reach-1)*flare*max(0,min(1,-v*4))
            x=(.384+.045*flare)*u*drape
            z=(.313+.049*flare)*v*drape
            ring.append((x,y,z))
        rings.append(ring+[(x*.963,y,z*.954) for x,y,z in reversed(ring)])
    g.mesh(rings,main,lower_weight)
    for i in (13,15):g.cord([(*p,.003) for p in rings[i][:65]],main,6,lower_weight)
    for i in (0,64):g.cord([(*row[i],.004) for row in rings],main,6,lower_weight)

def coat_skirt(coat,cut=''):
    rings=[]
    for i in range(18):
        t=i/17;ring=[]
        for j in range(65):
            q=pi/2+tau*(j/64-.5)
            if coat:q+=(1-2*j/64)*(.31+.36*t)
            hip=1+.044*cos(7*q)*t
            r=(.377+.081*t if coat else .336+.065*t)*hip
            y=H+.061-t*(.437 if coat else .344)
            y+=max(0,sin(q))**3*t*(.341 if coat else .112)
            if not coat and cut=='split':
                # Spread the two front edges around a recessed kick pleat.
                # Raising a single point here folds the hem back over itself.
                q+=(1-2*j/64)*(.002+.055*g.ease((t-.35)/.65))
            d=(.328 if coat else .274)+.017*t
            ring.append((r*sin(q+pi/2),y,d*sin(q)*hip))
        rings.append(ring+[(x*.964,y,z*.955) for x,y,z in reversed(ring)])
    g.mesh(rings,main,lower_weight)
    for i in (16,17):g.cord([(*p,.004) for p in rings[i][:65]],main,6,lower_weight)
    if cut=='split':
        underlay=[]
        for ring in rings[5:]:
            x,y,z=ring[0]
            underlay.append([(u,y,z+d) for u,d in [(-.036,.023),(-.035,.014),(0,.019),(.035,.014),(.036,.023),(0,.035)]])
        g.mesh(underlay,'27252a',lower_weight)
        for j in (0,64):
            g.cord([(*ring[j],.0025) for ring in rings[5:]],main,6,lower_weight)
    if cut=='wrap':
        g.sweep([(*rings[i][54+i//2],.007) for i in range(0,18,4)],main,7,lower_weight)
        g.oval(.124,H-.018,-.244,.039,.028,.009,metal,e=.34,w=lower_weight)

def trousers(cut):
    g.bone='Hip'
    if cut in ('wrap','skirt','split'):
        coat_skirt(False,cut);return
    if cut in ('cargo','wide'):
        for s,l in [(-1,'L'),(1,'R')]:
            g.streetFit.trousers(s,l,cut=='cargo')
        g.parts['bottom']=g.parts.pop('wideCargo' if cut=='cargo' else 'wideDenim')
        return
    short=cut in ('run','shortcargo','track','bermuda','draw','cutoff','stitch')
    cuff=cut in ('gather','balloon','tech','panel','zip')
    for s,l in [(-1,'L'),(1,'R')]:
        knee=g.joint('Thigh'+l,'Shin'+l,g.knee,.209)
        def weight(p):
            t=g.ease((p[1]-g.hip+.118)/.111)
            return {'Hip':t,**{k:v*(1-t) for k,v in knee(p).items()}}
        rows=[]
        for i in range(33):
            t=i/32;row=[]
            for j in range(32):
                q=tau*j/32
                hem=.37 if cut=='run' else .294 if short else .178 if cut in ('slack','roll') else .134
                hem+=.021*cos(q*3)*int(cut=='cutoff')+(.071 if not short else .005)*max(0,-sin(q))**2
                ripple=.052*cos(t*33+sin(3*q+t*8)+s)*exp(-((t-.21)/.195)**2)
                ripple+=.024*sin(t*9+6*q)+.025*sin(q*9+s*t*3)*int(cut=='pleat')
                r=.958+(.157 if cuff else .083)*sin(pi*t)+ripple-.128*t**4
                if cut=='balloon':r+=.067*sin(t*pi)
                if cut=='roll' and t<.16:r+=.054
                if cut=='panel':r+=.063*exp(-((t-.32)/.16)**2)
                if cut=='patch':r+=.021*sin(t*14)
                if cuff:r-=.25*exp(-(t/.098)**2)
                x=s*g.legX*(1-.225*t*t)+g.sp(cos(q),.801)*g.fwidth*r
                y=hem+(H+.038-hem)*t+.012*sin(t*pi)*sin(4*q+t*5)
                row.append((x,y,g.sp(sin(q),.846)*(.195*r+.034*t)))
            rows.append(row)
        g.mesh(rows,main,weight)
        thread='af8c63' if cut in ('work','patch','bib','cutoff','stitch') else main
        for i in [0,2]:
            g.cord([(*p,.007 if i==0 else .003) for p in rows[i]+rows[i][:1]],thread,6,weight)
        for j in ([0 if s>0 else 16,24] if cut in ('slack','pleat') else [0 if s>0 else 16]):
            g.cord([(*r[j],.006 if cut in ('run','track') else .003) for r in rows],cream if cut in ('track','run') else thread,6,weight)
        if cut in ('panel','work','patch','shortcargo','tech','zip','jumpsuit','bib'):
            x=s*.211;y=.371 if not short else .411
            g.oval(x,y,-.172,.102,.08,.031,main,e=.43,n=20,k=10,w=weight)
            g.sweep([(x+u*.09,y+.049,-.201+s*u*.007,.007) for u in (-1,0,1)],metal if cut=='zip' else thread,6,weight)
            if cut=='zip':g.oval(x+s*.079,y+.027,-.201,.01,.025,.009,metal,e=.38,w=weight)
        if cut in ('roll','gather','cord','draw'):
            g.cord([(*p,.012 if cut=='roll' else .006) for p in rows[4]+rows[4][:1]],main,7,weight)
        if cut=='panel':
            g.sweep([(*rows[i][j],.005) for i,j in [(7,18),(12,20),(13,25),(8,29)]],main,6,weight)
        if cut=='patch':
            g.oval(s*.27,.389,-.199,.039,.023,.016,'af8661',e=.28,w=weight)
        if short:
            g.loft([(.133,.092,.089),(.26,.099,.098),(.27,.105,.106),(.295,.104,.102),(.298,.092,.091)],cream,x=s*g.legX,n=24,w=knee)
        if cut=='draw':g.sweep([(0,H,-.227,.007),(s*.027,H-.03,-.248,.006),(s*.048,H-.137,-.229,.008)],cream,6,weight)

def boots(cut):
    for s,l in [(-1,'L'),(1,'R')]:
        g.bone='Foot'+l
        x=s*g.legX
        solid=cut in ('boots','work','rain','derby','moc','mary','brogue')
        tread=cut in ('trail','hike','runner','work','rain')
        sole=black if solid or tread else 'ae6031'
        a=.178 if tread else .17
        b=.245 if tread else .229
        if cut=='court':
            g.streetFit.sneaker(s,l)
            continue
        for low,high,c in [(.006,.044,sole),(.042,.079,sole if solid else cream)]:
            g.loft([(h,a*r,b*r,0,-.058) for h,r in [(low,.94),(low+.009,1),(high-.007,1),(high,.963)]],c,x=x,n=32,e=.7)
        shaft=.31 if cut=='rain' else .25 if cut in ('boots','work') else .191
        g.loft(g.smooth([(.073,a*.945,b*.959,0,-.058),(.115,a*.932,b*.934,0,-.056),
            (.142,a*.866,b*.846,0,-.05),(.167,a*.754,b*.595,0,-.009),(shaft,.116,.13,0,0)],3),main,x=x,n=36,e=.756)
        if tread:
            for i in range(6):
                g.oval(x,.016,.126-i*.073,.161,.016,.024,sole,e=.46,n=12,k=6)
        if cut in ('trail','runner','hike'):
            for side in (-1,1):
                g.sweep([(x+side*a*u,y,z,.014) for u,y,z in [(.916,.087,-.06),(.807,.135,-.119),(.644,.147,-.155)]],cream,7)
        if cut=='trail':
            g.oval(x,.102,-.264,.074,.038,.039,black,e=.7)
        if cut=='hike':
            for side in (-1,1):
                for i in range(3):g.oval(x+side*.085,.164+.012*i,-.17+i*.034,.012,.012,.012,metal,n=10,k=5)
        if cut in ('boots','rain'):
            g.loft([(shaft+t,.129,.144) for t in (-.026,-.008,.003)],main,x=x,n=30)
        elif cut in ('moc','mary','sandal'):
            for z in ([-.185,-.085] if cut=='sandal' else [-.13]):
                g.sweep([(x+u*.138,.117+.065*(1-u*u),z,.022) for u in [-1,-.5,0,.5,1]],main,10)
            if cut=='mary':g.oval(x+s*.118,.163,-.136,.026,.019,.018,metal,e=.31)
        else:
            if not solid:
                g.oval(x,.145,-.191,.106,.026,.086,cream,e=.659)
                for u in (-1,1):
                    g.sweep([(x+u*a*r,y,z,.019) for r,y,z in [(.64,.085,-.237),(.8,.134,-.145),(.51,.181,-.044)]],black if tread else main,9)
            for i in range(4):
                z=-.17+.033*i
                g.sweep([(x+u*.084,.171+.012*i+.014*(1-u*u),z, .006 if solid else .009) for u in [-1,0,1]],black if solid else cream,8)
            if cut=='brogue':
                for i in range(-5,6):g.oval(x+.017*i,.149,-.215+.004*abs(i),.004,.004,.005,black,n=6,k=4)
    if cut=='court':g.parts['foot']=g.parts.pop('court')

def build(data):
    global g,A,B,H,N,gap
    g=data;A,B,H,N=g.A,g.B,g.H,g.N;gap=N-H
    root=g.root;dest=root/'client/public/models/fashion';dest.mkdir(exist_ok=True)
    library=root/'work/fashion/library';library.mkdir(parents=True,exist_ok=True)
    items=json.loads((root/'client/src/fashion.json').read_text(encoding='utf8'))['items']
    targets=sys.argv[sys.argv.index('--fashion')+1:]
    if targets==['essentials']:
        items=json.loads((root/'client/src/essentials.json').read_text(encoding='utf8'))
        targets=[]
    g.rig.animation_data_clear()
    for p in g.rig.pose.bones:p.matrix_basis.identity()
    g.rig.data.pose_position='REST'
    templates=set();group=None;objects=[]
    def publish():
        if not objects:return
        bpy.data.libraries.write(str(library/(group+'.blend')),{collection},fake_user=True)
        for ob in objects:
            me=ob.data;bpy.data.objects.remove(ob,do_unlink=True);bpy.data.meshes.remove(me)
        objects.clear()
        bpy.data.collections.remove(collection)
    for id,item in sorted(items.items()):
        slot=item['slot']
        key=id if slot=='top' else slot+'-'+item['cut']
        if key in templates or (targets and key not in targets):continue
        templates.add(key)
        name='essentials' if not id[1:3].isdigit() else 'fashion-'+(str((int(id[1:3])-1)//3+1) if slot=='top' else slot)
        if name!=group:
            publish()
            group=name;collection=bpy.data.collections.new(group);g.sc.collection.children.link(collection)
            collection.objects.link(g.rig)
        g.parts.clear();g.part=slot;g.travel={}
        if slot=='top':
            jacket(item)
            if 'joined' in item:
                g.part='bottom';trousers(item['joined'])
        elif slot=='bottom':trousers(item['cut'])
        else:boots(item['cut'])
        if 'bottom' in g.parts:
            g.part='bottom'
            g.loft(g.smooth([(H-.112,.208,.131),(H-.073,.259,.177),(H-.022,.301,.206),
                    (H+.023,.286,.21),(H+.051,.241,.175)]),main,n=36,e=.83,w=g.joint('Spine','Hip',H+.131,.24))
        bpy.ops.object.select_all(action='DESELECT')
        g.rig.select_set(True)
        for label,(vs,fs,ws,cs) in g.parts.items():
            me=bpy.data.meshes.new(key+'_'+label);me.from_pydata(vs,[],fs);me.update()
            ob=bpy.data.objects.new(me.name,me);collection.objects.link(ob);ob.parent=g.rig;ob['garment']=label
            objects.append(ob)
            bm=bmesh.new();bm.from_mesh(me)
            bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(me);bm.free()
            def role(c):return main if c in [main,'Pants','Top','Shoes'] else c if c in [skin,metal] else 'Trim'
            roles=[role(c) for c in cs];keys=sorted(set(roles))
            for k in keys:
                m=bpy.data.materials.new(k+'_'+id);m.use_nodes=True
                m['channel']=k
                node=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
                color=item['dye'] if k==main else 'efb984' if k==skin else 'd8b685' if k==metal else 'ffffff'
                node.inputs['Base Color'].default_value=(*g.linear(color),1)
                if k==metal:node.inputs['Metallic'].default_value=.68
                if k=='Trim':
                    v=m.node_tree.nodes.new('ShaderNodeVertexColor');v.layer_name='Fabric'
                    m.node_tree.links.new(v.outputs['Color'],node.inputs['Base Color'])
                me.materials.append(m)
            for f in me.polygons:
                f.use_smooth=True
                f.material_index=keys.index(roles[f.vertices[0]])
            attr=me.color_attributes.new(name='Fabric',type='BYTE_COLOR',domain='POINT')
            for i,c in enumerate(cs):attr.data[i].color=(*g.linear(c if roles[i]=='Trim' else 'ffffff'),1)
            uv=me.uv_layers.new(name='Weave')
            for loop in me.loops:
                x,z,y=vs[loop.vertex_index]
                uv.data[loop.index].uv=(x+.51*z,y-.19*z)
            if label=='top':
                travel=me.uv_layers.new(name='Sleeve')
                for loop in me.loops:travel.data[loop.index].uv=(g.travel.get(loop.vertex_index,0),0)
                me.uv_layers.active_index=0
            groups={}
            for i,d in enumerate(ws):
                for k,w in d.items():
                    if w<=0:continue
                    if k not in groups:groups[k]=ob.vertex_groups.new(name=k)
                    groups[k].add([i],w,'REPLACE')
            ob.modifiers.new('Atlas joints','ARMATURE').object=g.rig
            ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(dest/(key+'.glb')),export_format='GLB',export_extras=True,
             use_selection=True,export_animations=False,export_vertex_color='ACTIVE',export_rest_position_armature=True)
        print('FASHION',key,flush=True)
    publish()
