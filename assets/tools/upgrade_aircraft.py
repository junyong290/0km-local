"""Remodel the existing shell and cabin assemblies without replacing their scene IDs."""
import math
import bpy
from mathutils import Vector
from studio_geometry import Mesh, material, rgb

def adopt(name,mesh):
    """Keep the original object, seat metadata, parent, pivot and transform."""
    original=bpy.data.objects[name]
    fresh=mesh.finish('Workshop temporary mesh')
    previous=original.data
    original.data=fresh.data
    bpy.data.objects.remove(fresh,do_unlink=True)
    if not previous.users:bpy.data.meshes.remove(previous)
    original.data.name=name+' finish 5.1'
    return original

def band(mesh,rings,mat,cap=True):
    """Loft continuous rings into a smooth, editable indexed surface."""
    width=len(rings[0]);faces=[]
    for j in range(len(rings)-1):
        for i in range(width):
            a=j*width+i;b=j*width+(i+1)%width
            faces.append((a,b,b+width,a+width))
    if cap:faces.extend([tuple(reversed(range(width))),tuple(range((len(rings)-1)*width,len(rings)*width))])
    mesh.poly([p for ring in rings for p in ring],faces,mat,True)

def cushion(mesh,cx,cy,cz,halfwidth,depth,height,mat,tilt=0):
    rings=[]
    for lift,scale in [(-1,.83),(-.85,.97),(-.48,1),(.52,1),(.91,.94),(1,.82)]:
        ring=[]
        for i in range(24):
            ang=i*math.tau/24
            x=halfwidth*scale*math.copysign(abs(math.cos(ang))**.42,math.cos(ang))
            z=depth*scale*math.copysign(abs(math.sin(ang))**.42,math.sin(ang))
            ring.append((cx+x,cy+height*lift,cz+z+tilt*height*lift))
        rings.append(ring)
    band(mesh,rings,mat)

def hollow_ring(mesh,x,y,z,profile,mat,n=48):
    band(mesh,[[(x+r*math.cos(a*math.tau/n),y+r*math.sin(a*math.tau/n),z+dz) for a in range(n)] for dz,r in profile],mat,False)

def surface_panel(mesh,rings,mat):
    n=len(rings[0]);faces=[(r*n+k,(r+1)*n+k,(r+1)*n+k+1,r*n+k+1) for r in range(len(rings)-1) for k in range(n-1)]
    mesh.poly(sum(rings,[]),faces,mat,True)

def exterior():
    ivory=material('Pearl mica enamel','ecece9',.235,.36)
    belly=material('Underside silver grey','a9aeb2',.27,.55)
    stripe=material('Graphite pearl sweep','22282b',.23,.48)
    bright=material('Polished leading edges','c7cdd1',.20,.73)
    seam=material('Recessed panel joints','77818a',.49,.2)
    glass=material('Smoked flight deck glazing','273743',.145,.48)
    fan=material('Turbofan titanium','69747c',.30,.66)
    profile=[(-18.7,.035,-.37),(-18.1,.91,-.35),(-17.1,1.50,-.17),(-15.8,2.02,.06),(-14.1,2.28,.16),(-11.7,2.49,.18),(6.5,2.49,.18),(9.5,2.39,.26),(13.5,1.77,.60),(17.1,.79,1.02),(19.45,.06,1.3)]
    def body(z):
        seg=next((i for i in range(len(profile)-1) if profile[i][0]<=z<=profile[i+1][0]),len(profile)-2)
        a,b=profile[seg],profile[seg+1];t=max(0,min(1,(z-a[0])/(b[0]-a[0])))
        def cubic(k):
            prev=profile[max(0,seg-1)];nxt=profile[min(len(profile)-1,seg+2)]
            da=(b[k]-prev[k])/(b[0]-prev[0])*(b[0]-a[0]);db=(nxt[k]-a[k])/(nxt[0]-a[0])*(b[0]-a[0])
            return (2*t**3-3*t*t+1)*a[k]+(t**3-2*t*t+t)*da+(-2*t**3+3*t*t)*b[k]+(t**3-t*t)*db
        return cubic(1),cubic(2)
    def contour(z,y,s,stand=.016):
        r,cy=body(z);return (s*(r*math.sqrt(max(.012,1-((y-cy)/(r*1.025))**2))+stand),y,z)
    zs=sorted(set([p[0] for p in profile]+[-18.7+i*38.15/126 for i in range(127)]))
    for name,offset,mat in [('Exterior_Upper',0,ivory),('Exterior_Lower',math.pi,belly)]:
        m=Mesh();rings=[]
        for z in zs:
            r,cy=body(z);rings.append([(r*math.cos(offset+i*math.pi/36),cy+1.025*r*math.sin(offset+i*math.pi/36),z) for i in range(37)])
        surface_panel(m,rings,mat);adopt(name,m)
    m=Mesh()
    for s in [-1,1]:
        def stripe_y(z):
            return -.42+.32*math.cos((z+15)/29*math.pi)+1.5*max(0,(z-5)/13)**1.65
        zline=[-16.95+i*34.3/110 for i in range(111)]
        surface_panel(m,[[contour(z,stripe_y(z)+d,s,.030) for d in [-.133,.085]] for z in zline],stripe)
        surface_panel(m,[[contour(z,stripe_y(z)+d,s,.033) for d in [-.19,-.164]] for z in zline],bright)
        # Elliptic cabin apertures with reflecting lip, sharply separated dark glass.
        for j in range(39):
            z=-12.62+.59*j
            if j in [2,19,20,35]:continue
            def ellipse(dz,dy,surface):
                return [contour(z+dz*math.cos(i*math.tau/20),.835+dy*math.sin(i*math.tau/20),s,surface) for i in range(20)]
            band(m,[ellipse(.158,.239,.016),ellipse(.138,.216,.045),ellipse(.109,.19,.033)],bright,False)
            m.poly(ellipse(.111,.192,.037),[tuple(range(20))],glass,True)
        for doorz in [-12.12,-1.41,8.24]:
            edges=[]
            for j in range(36):
                a=j*math.tau/36
                dz=.405*math.copysign(abs(math.cos(a))**.33,math.cos(a));dy=.75*math.copysign(abs(math.sin(a))**.35,math.sin(a))
                edges.append(contour(doorz+dz,.40+dy,s,.041))
            for a,b in zip(edges,edges[1:]+edges[:1]):m.rod(a,b,.013,seam,n=5)
        # Fit the windscreen to the front surface by tracing the forebody at each
        # pane corner. Joined left/right panes cover the crown of the nose.
        def wind_point(x,y):
            lo,hi=-18.699,-13.5
            for _ in range(22):
                z=(lo+hi)/2;rad,cy=body(z)
                if (x/rad)**2+((y-cy)/(rad*1.025))**2>1:lo=z
                else:hi=z
            return (s*x,y,hi-.038)
        wind_glass=material('Obsidian flight deck laminate','141b22',.22,.22)
        gasket=material('Window silicone and structural pillars','353d42',.48,.10)
        # Follow the compound curvature of the nose. Flat four-corner panes
        # otherwise cut through the pearl outer skin between their corners.
        def front_pane(x,v):
            t=x/1.84
            low=.66-.34*t**1.23
            high=1.55-.46*t**2
            pt=wind_point(x,low+(high-low)*v)
            return (pt[0]+s*.018*t,pt[1]+.004,pt[2]-.034)
        stations=[.008,.77,1.42,1.84]
        for lo,hi in zip(stations,stations[1:]):
            lines=[[front_pane(lo+(hi-lo)*i/10,j/5) for j in range(6)] for i in range(11)]
            surface_panel(m,lines,wind_glass)
            for row in (0,-1):
                for u,v in zip(lines,lines[1:]):m.rod(u[row],v[row],.015,gasket,n=7)
            for u,v in zip(lines[0],lines[0][1:]):m.rod(u,v,.020,gasket,n=7)
        def side_glass(t,v):
            begin=front_pane(stations[-1],v)
            # The aft edge of the side pane slopes forward towards its sill.
            endz=-14.50+.31*v
            z=begin[2]+t*(endz-begin[2])
            y=begin[1]*(1-t)+(.43+.73*v)*t
            return contour(z,y,s,.059)
        lines=[[side_glass(i/16,j/6) for j in range(7)] for i in range(17)]
        surface_panel(m,lines,wind_glass)
        for row in (0,-1):
            for u,v in zip(lines,lines[1:]):m.rod(u[row],v[row],.017,gasket,n=7)
        for col in (0,8,16):
            for u,v in zip(lines[col],lines[col][1:]):m.rod(u,v,.023,gasket,n=7)
        # Cambered wings and horizontal stabilizers with tapered cross sections.
        def wing(sections):
            rings=[]
            for span,y,z,chord,h in sections:
                rings.append([(s*span,y+h*lift,z+chord*t) for t,lift in [(0,0),(.055,.64),(.19,1),(.42,.69),(.74,.25),(1,0),(.68,-.25),(.31,-.41),(.10,-.39),(.025,-.17)]])
            band(m,rings,ivory)
            for a,b in zip(rings,rings[1:]):m.rod(a[0],b[0],.044,bright,.024,8)
            for n in [2,3]:
                for a,b in zip(rings[n:n+1],rings[n+1:n+2]):m.rod(a[4],b[4],.018,seam,n=5)
        wing([(1.73,-.41,-4.0,8.85,.49),(4.3,-.34,-3.35,7.65,.42),(8.5,-.08,-.89,5.14,.29),(13.0,.55,2.25,3.25,.19),(17.25,1.16,5.25,1.40,.09),(17.82,1.45,5.92,.97,.063),(18.12,2.08,6.48,.61,.045),(18.34,2.88,6.94,.28,.023)])
        wing([(.65,.89,11.7,4.75,.23),(3.9,1.28,13.78,2.81,.13),(7.15,1.71,16.04,1.18,.06)])
        for x,y,z in [(6.7,-.30,2.8),(10.1,.015,3.8),(13.4,.49,5.1)]:
            m.orb((s*x,y,z),(.14,.14,.78),belly,12,7)
        # Set each intake forward and below the leading edge. The lip,
        # acoustic barrel, fan dish and spinner remain separate editable surfaces.
        ex=s*7.15;ey=-2.00;ez=-4.90
        m.rod((s*6.92,-.05,-1.80),(ex,ey+.65,ez+.92),.37,belly,.53,20)
        def shell(profile,mat):
            hollow_ring(m,ex,ey,ez,[(z*1.14,r*1.26) for z,r in profile],mat,n=64)
        shell([(-1.04,1.08),(-.84,1.17),(-.28,1.25),(.47,1.28),(1.45,1.13),(2.05,.94),(2.35,.83)],ivory)
        shell([(-.84,1.17),(-1.04,1.13),(-1.145,1.055),(-1.155,.995),(-1.10,.945),(-.94,.912)],bright)
        throat=material('Turbofan acoustic liner','30353b',.65,.22)
        shell([(-.96,.919),(-.63,.891),(-.30,.839),(-.22,.819)],throat)
        for z,r in [(-.81,.904),(-.66,.89)]:
            shell([(z,r),(z+.032,r-.003)],fan)
        m.rod((ex,ey,ez-.29),(ex,ey,ez-.26),1.05,throat,n=64)
        for j in range(26):
            a=j*math.tau/26
            blade=[]
            for radial,twist,axial,width in [(.15,0,-.76,.125),(.43,.085,-.70,.155),(.70,.20,-.58,.164),(.99,.34,-.456,.12),(1.042,.385,-.42,.08)]:
                row=[]
                for f in [0,.45,1]:
                    ang=a+twist+width*f
                    row.append((ex+radial*math.cos(ang),ey+radial*math.sin(ang),ez+axial+.066*f+.025*math.sin(f*math.pi)))
                blade.append(row)
            surface_panel(m,blade,fan)
        m.orb((ex,ey,ez-.64),(.282,.282,.445),bright,32,16)
        shell([(2.29,.85),(2.43,.78),(2.40,.64)],fan)
        m.orb((ex,ey,ez+2.61),(.59,.59,.84),stripe,24,12)
    # Continuous swept-fin airfoil; z runs aft. The curved dorsal fillet
    # joins the fuselage, then narrows to a raked cap above the far wing.
    fin=material('Black pearl vertical stabilizer','181a19',.27,.32)
    sections=[(1.35,8.80,18.72,.22),(2.25,10.27,18.78,.31),(3.05,12.02,18.88,.30),
              (4.30,13.01,19.08,.265),(6.35,14.38,19.48,.215),(8.65,15.89,19.91,.165),
              (10.49,17.08,20.22,.111),(10.84,17.40,20.25,.079),(10.91,17.72,20.11,.040)]
    def fin_width(u,thick):
        return thick*max(.007,math.sin(math.pi*u)**.57*(1.22-.45*u))
    fin_rings=[]
    for y,lead,trail,thick in sections:
        chord=trail-lead
        fin_rings.append([(k*fin_width(u,thick),y,lead+chord*u)
                          for k,coords in [(1,[.001,.025,.09,.18,.32,.51,.74,.91,.991]),(-1,[.991,.91,.74,.51,.32,.18,.09,.025,.001])]
                          for u in coords])
    band(m,fin_rings,fin)
    def fin_depth(z,y):
        for lo,hi in zip(sections,sections[1:]):
            if lo[0]<=y<=hi[0]:
                f=(y-lo[0])/(hi[0]-lo[0])
                lead,trail,thick=[lo[j]+(hi[j]-lo[j])*f for j in [1,2,3]]
                return fin_width(max(.002,min(.998,(z-lead)/(trail-lead))),thick)
        raise ValueError('Fin artwork extends beyond the airfoil')
    red=material('Taegeuk vermilion','ce344b');blue=material('Taegeuk blue','224976')
    for sign in [-1,1]:
        def flat(coords,mat,depth=.162):
            m.poly([(sign*(fin_depth(z,y)+depth-.145),y,z) for z,y in coords],[tuple(range(len(coords)))],mat)
        flat([(11.68,2.66),(13.24,2.94),(16.94,5.18),(14.40,3.12)],bright)
        zc,yc=17.40,7.58
        def flag(coords,mat,d):flat([(zc+z*1.83+y*.25,yc+y*1.83) for z,y in coords],mat,d)
        # A large four-corner decal would intersect the cambered fin between
        # its corners. Tile the white backing flush to the actual surface;
        # each call evaluates the local airfoil depth at all four vertices.
        for ix in range(14):
            for iy in range(10):
                zl,zr=-.62+1.24*ix/14,-.62+1.24*(ix+1)/14
                yl,yh=-.405+.81*iy/10,-.405+.81*(iy+1)/10
                flag([(zl,yl),(zr,yl),(zr,yh),(zl,yh)],ivory,.159)
        circle=[(.197*math.cos(j*math.tau/40),.197*math.sin(j*math.tau/40)) for j in range(40)]
        flag(circle,blue,.173)
        # Red upper semicircle joined to an S along the central diameter.
        arc=[(.197*math.cos(j*math.pi/32),.197*math.sin(j*math.pi/32)) for j in range(33)]
        sline=[(-.0985+.0985*math.cos(math.pi+j*math.pi/16),.0985*math.sin(math.pi+j*math.pi/16)) for j in range(17)]
        sline += [(.0985+.0985*math.cos(math.pi-j*math.pi/16),.0985*math.sin(math.pi-j*math.pi/16)) for j in range(17)]
        flag(arc+sline,red,.176)
        for idx,(cx,cy) in enumerate([(-.335,.21),(.335,.21),(-.335,-.21),(.335,-.21)]):
            angle=-.91 if cx*cy<0 else .91
            for k,broken in enumerate([(0,0,0),(1,0,1),(0,1,0),(1,1,1)][idx]):
                v=(k-1)*.041
                for l,r in ([(-.085,-.012),(.012,.085)] if broken else [(-.085,.085)]):
                    flag([(cx+u*math.cos(angle)-w*math.sin(angle),cy+u*math.sin(angle)+w*math.cos(angle)) for u,w in [(l,v),(r,v),(r,v+.024),(l,v+.024)]],stripe,.178)
    adopt('Wings_nacelles_fin_and_trim',m)

def cabin(rows,tex,*,custom_windows=False):
    cloth=material('Slate cabin wool','425161',.9,texture=tex/'slate-weave.jpg')
    leather=material('Warm split leather','a58160',.54)
    ivory=material('Pearl thermoplastic','e1ddd2',.36,.06)
    graphite=material('Foldaway back shell','39454b',.41,.08)
    metal=material('Seat track aluminium','aeb9bb',.3,.49)
    rubber=material('Recess shadow','3b403f',.73)
    amber=material('Honey aisle lighting','f6da9b',.39,0,.42)
    wall=material('Satin wall lining','e5e4dc',.56)
    carpet=material('Cabin carpet marl','5b6770',.92,texture=tex/'slate-weave.jpg')
    m=Mesh();L=rows*1.12+1.25;start=-L/2+1.3
    m.box((0,-.077,0),(4.92,.154,L),carpet)
    m.box((0,.007,0),(.64,.014,L),graphite)
    for sx in [-1,1]:
        m.box((sx*.341,.010,0),(.018,.013,L),amber)
        for pos in [.55,1.85]:m.box((sx*pos,.008,0),(.027,.016,L),metal)
        x=sx*2.42
        m.box((x,.35,0),(.12,.70,L),wall)
        for r in range(rows):
            z=start+r*1.12;center=z-.02
            rings=[]
            for ry,rz,offset in [(.455,.563,.01),(.415,.435,.012),(.349,.301,-.002),(.314,.27,-.05),(.296,.255,-.108),(.279,.241,-.077)]:
                ring=[]
                for i in range(36):
                    a=i*math.tau/36
                    y=math.sin(a);w=math.cos(a)
                    if ry==.455:
                        box=1/max(abs(y),abs(w));y*=box;w*=box
                    ring.append((x+sx*offset,1.175+ry*y,center+rz*w))
                rings.append(ring)
            if not custom_windows:
                band(m,rings[:4],wall,False);band(m,rings[3:5],ivory,False);band(m,rings[4:],rubber,False)
            # Deep curved bin, seam at each door and a slim cabin valance.
            def rail(profile,mat):
                band(m,[[(x-sx*dx,yy,zc) for dx,yy in profile] for zc in [z-.548,z+.548]],mat)
            rail([(0,1.62),(.03,1.72),(.22,1.97),(.47,2.06),(.52,2.17),(.12,2.27),(-.06,2.16),(-.06,1.62)],wall)
            rail([(.21,1.964),(.45,1.96),(.48,2.08),(.44,2.10),(.19,2.03)],ivory)
            m.box((x-sx*.392,1.954,z),(.047,.022,.188),rubber)
            m.rod((x-sx*.058,1.68,z-.554),(x-sx*.058,1.68,z+.554),.018,amber,n=8)
        span=6 if rows>3 else 3.1
        wing=[(x-sx*.16,.22,-.9),(x+sx*span,.64,2.65),(x+sx*span,.64,3.16),(x-sx*.16,.22,2.36)]
        m.poly(wing,[(0,1,2,3)],ivory)
        m.poly([wing[1],wing[2],(x+sx*(span+.22),1.32,3.16),(x+sx*(span+.16),1.28,2.93)],[(0,1,2,3)],graphite)
    adopt('Cutaway_floor_windows_and_luggage_bins',m)
    # Share a single editable seat mesh across 18/72 named seat objects.
    seat=Mesh()
    cushion(seat,0,.46,-.032,.265,.30,.084,cloth)
    cushion(seat,0,.862,.234,.261,.078,.369,graphite,.154)
    cushion(seat,0,.867,.188,.245,.064,.362,cloth,.154)
    cushion(seat,0,1.133,.206,.205,.067,.105,leather,.18)
    cushion(seat,0,.808,.318,.183,.017,.167,ivory,.147)
    seat.box((0,.995,.354),(.068,.027,.023),metal)
    seat.box((0,.606,.304),(.351,.118,.023),graphite)
    for sx in [-1,1]:
        seat.rod((sx*.178,.021,.167),(sx*.194,.365,-.114),.032,metal,n=9)
        seat.rod((sx*.176,.025,-.21),(sx*.176,.343,.174),.032,metal,n=9)
        seat.rod((sx*.269,.42,.16),(sx*.269,.642,-.041),.023,metal,n=9)
        cushion(seat,sx*.268,.653,.016,.029,.213,.031,graphite)
        # Embossed shell edge and small metal recline button.
        seat.rod((sx*.246,.65,.212),(sx*.246,1.06,.275),.006,leather,n=5)
        seat.orb((sx*.272,.657,-.12),(.030,.008,.016),metal,10,6)
    first=adopt('Seat_01A',seat)
    for ob in list(bpy.context.scene.objects):
        if ob.name.startswith('Seat_') and ob!=first:
            previous=ob.data;ob.data=first.data
            if not previous.users:bpy.data.meshes.remove(previous)
    closed_cabin(rows)

def closed_cabin(rows):
    """A continuous interior roof and both bulkheads appear at seated eye level."""
    L=rows*1.12+1.25
    lining=material('Ivory cabin canopy','e7e5db',.62)
    panel=material('Passenger service fascia','cecfc6',.5)
    brushed=material('Cabin door aluminium','a6aca8',.40,.25)
    opal=material('Recessed warm reading lights','fff0ca',.38,0,.52)
    seam=material('Cabin reveal edges','6d736c',.58)
    door=material('Galley curtain fabric','807c72',.88)
    roof=Mesh()
    arch=[(-2.466,1.90),(-2.411,2.075),(-2.22,2.215),(-1.985,2.312),(-1.70,2.421),(-1.30,2.531),(-.83,2.604),(-.39,2.642),(0,2.652),(.39,2.642),(.83,2.604),(1.30,2.531),(1.70,2.421),(1.985,2.312),(2.22,2.215),(2.411,2.075),(2.466,1.90)]
    # Continuous canopy is separate from the unchanged cutaway side windows.
    surface_panel(roof,[[(x,y,z) for x,y in arch] for z in [-L/2-.02,L/2+.02]],lining)
    for sign in [-1,1]:
        for i in range(rows):
            z=-L/2+1.30+i*1.12
            # Passenger service units above the inner seats, outside each eye position.
            cushion(roof,sign*1.37,2.455,z,.164,.362,.018,panel)
            for j in [-.112,0,.112]:
                roof.rod((sign*1.42,2.425,z+j),(sign*1.42,2.443,z+j),.027,brushed,n=12)
                roof.rod((sign*1.42,2.423,z+j),(sign*1.42,2.427,z+j),.019,opal,n=12)
        roof.rod((sign*.731,2.598,-L/2),(sign*.731,2.598,L/2),.017,opal,n=7)
        roof.rod((sign*1.83,2.351,-L/2),(sign*1.83,2.351,L/2),.010,panel,n=6)
    for k in range(1,rows):
        z=-L/2+.72+1.12*k
        for (xa,ya),(xb,yb) in zip(arch[2:-2],arch[3:-2]):
            roof.rod((xa,ya-.004,z),(xb,yb-.004,z),.005,panel,n=4)
    roof.finish('CabinClosed_Ceiling',props={'visibility':'SEATED_ONLY'})
    ends=Mesh()
    for side in [-1,1]:
        z=side*(L/2+.015);inner=-side
        verts=[(-2.466,0,z),(2.466,0,z)]+[(x,y,z) for x,y in reversed(arch)]
        ends.poly(verts,[tuple(range(len(verts)))],lining)
        def offset(distance):return z+inner*distance
        ends.box((0,1.022,offset(.028)),(.93,2.044,.046),brushed)
        ends.box((0,1.017,offset(.066)),(.824,1.939,.049),door)
        # A subdued galley door and linen panels close distant aisle sightlines.
        for xx in [-.317,-.16,0,.16,.317]:
            ends.box((xx,1.02,offset(.095)),(.013,1.83,.009),panel)
        ends.box((.303,.924,offset(.107)),(.058,.093,.023),brushed)
        for sign in [-1,1]:
            ends.box((sign*1.41,.123,offset(.031)),(1.79,.20,.046),panel)
            ends.rod((sign*.53,.215,offset(.054)),(sign*2.22,.215,offset(.054)),.012,brushed,n=6)
        ends.box((0,2.12,offset(.040)),(.54,.054,.042),opal)
    ends.finish('CabinClosed_Bulkheads',props={'visibility':'SEATED_ONLY'})
