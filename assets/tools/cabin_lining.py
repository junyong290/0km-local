"""One continuous interior shell. Seat IDs and stations come from the booking map."""
from math import cos,sin,pi,copysign
import bpy
from cabin_joinery import Assembly

def window(m,s,z,a,b,samples=48):
    # The reveal remains open through every ring. The sliding web blind runs
    # outside the seal at |x|=2.482. No directional sunlight is baked in.
    rings=[
        (2.390,1,.495,.58),(2.385,.992,.489,.89),(2.382,.975,.476,1),
        (2.377,.374,.407,1),(2.349,.312,.364,.99),(2.325,.288,.344,.97),
        (2.322,.280,.336,.85),(2.324,.277,.333,.34),
        (2.327,.274,.330,.27),(2.327,.271,.327,.88),
        (2.332,.265,.320,1),(2.347,.252,.307,.96),
        (2.387,.237,.290,.90),(2.426,.229,.281,.75),
        (2.431,.228,.280,.33),(2.434,.226,.278,.12),
        (2.438,.225,.277,.48),(2.441,.224,.276,.76),
        (2.444,.223,.275,.13),(2.448,.220,.272,.037),(2.458,.218,.270,.055)]
    n=samples
    if samples>48:
        # Spend the extra samples around the visible silhouette. Several
        # sub-millimetre paint steps can be interpolated by the shared rings.
        rings=[r for i,r in enumerate(rings) if i not in (9,13,15,18)]
    v=[];lights=[];f=[]
    for j,(x,w,h,ao) in enumerate(rings):
        for i in range(n):
            t=i*2*pi/n;u=cos(t);q=sin(t)
            if j<3:
                d=max(abs(u),abs(q));u/=d;q/=d
                zz=z+w*u*((b-z) if u>0 else (z-a))
            else:
                u=copysign(abs(u)**.84,u);q=copysign(abs(q)**.84,q)
                zz=z-.02+w*u
            y=1.175+h*q
            # Curved pressure-wall lining merges into the dado and upper cove.
            xx=x-(.036*q*q if j<3 else 0)
            v.append((s*xx,y,zz))
            lights.append(ao*(1-(.13 if j>9 else .04)*q*q))
            if j:
                k=(j-1)*n+i;l=(j-1)*n+(i+1)%n
                face=(k,l,l+n,k+n)
                f.append(face if s>0 else tuple(reversed(face)))
    m.poly(v,f,'efe8de',True,light=lights)
    # Slightly recessed, almost neutral protective pane. Large panes use one
    # shared transparent material, with no transmission framebuffer.
    ids=tuple(range(n))
    m.poly([(s*2.459,y,zz) for x,y,zz in v[-n:]], [ids if s>0 else ids[::-1]], 'pane')

def upper(m,detail,s,z,a,b,i):
    # Full-width cove, bin undertray and rounded inward-facing door.
    profile=[(2.354,1.67,.84),(2.344,1.71,1),(2.302,1.77,1),
             (2.22,1.85,.89),(2.10,1.92,.62),(2.07,1.93,.46),
             (2.04,1.89,.75),(1.99,1.864,.89),(1.78,1.837,.95),
             (1.46,1.837,.95),(1.30,1.854,.90),(1.245,1.888,.79),
             (1.22,1.936,.65),(1.211,1.945,.36),(1.205,1.953,.75),
             (1.185,2.028,.94),(1.18,2.126,1),(1.20,2.22,1),
             (1.235,2.294,.89),(1.26,2.313,.45),(1.265,2.340,.34),
             (1.238,2.350,.93),(1.185,2.395,1),(.94,2.485,.98),
             (.78,2.508,.91),(.77,2.513,.62),(.76,2.520,.91),(.45,2.547,1),(0,2.558,1)]
    m.section(s,profile,a,b,'ebe6de')
    m.section(s,[(x-.004,y-.004,.57) for x,y,k in profile],a,a+.005,'948e86')
    m.section(s,[(1.257,2.315,1),(1.258,2.34,1)],a,b,'opal')
    m.section(s,[(2.082,1.916,1),(2.051,1.908,1)],a,b,'opal')
    m=detail
    m.box((s*1.193,2.02,z),(.021,.037,.172),'746f69')
    m.box((s*1.178,2.026,z),(.013,.019,.156),'alloy:c7bfae')
    # Legible booking IDs on the aisle face. The first six physical rows
    # contain mixed booking rows, so a generated row number would be wrong.
    u=0 if s<0 else .5
    hi=1-i/16
    m.poly([(s*1.175,2.107+dy,z+s*dz) for dz,dy in
            [(-.22,-.028),(.22,-.028),(.22,.028),(-.22,.028)]],
           [(0,1,2,3)],'labels',uv=[[(u,hi-.0625),(u+.5,hi-.0625),(u+.5,hi),(u,hi)]])
    m.form((s*1.60,1.838,z),(.30,.015,.52),'b5afa5',up=True,steps=1)
    m.form((s*1.60,1.832,z),(.29,.012,.51),'e0dad0',up=True,steps=1)
    for dz in [-.149,0,.149]:
        for x,finish in [(1.54,'opal'),(1.66,'34393a')]:
            for level,r,mat in [(1.826,.038,'777674'),(1.822,.032,'alloy:cac7bd'),(1.817,.023,finish)]:
                m.rod((s*x,level-.004,z+dz),(s*x,level,z+dz),r,mat,n=10)
        m.rod((s*1.66,1.810,z+dz),(s*1.66,1.815,z+dz),.013,'a49e92',n=8)

def lining(stations,objects):
    wall=Assembly();roof=Assembly();floor=Assembly();ends=Assembly()
    detail=[Assembly() for _ in range(5)]
    lo,hi=-9.864,9.864
    bounds=[stations[0]-.76]+[(a+b)/2 for a,b in zip(stations,stations[1:])]+[stations[-1]+.56]
    floor.box((0,-.077,0),(4.86,.154,hi-lo),'carpet')
    floor.box((0,.005,0),(.646,.009,hi-lo),'cloth:384149')
    for s in [-1,1]:
        floor.box((s*.329,.005,0),(.007,.009,hi-lo),'alloy:b39c7b')
        for x in [.56,1.83]:
            floor.box((s*x,.004,0),(.014,.008,hi-lo),'alloy:585955')
        wall.section(s,[(2.203,0,.33),(2.230,.062,.50),(2.24,.117,.62),
                        (2.246,.13,.47),(2.25,.136,.78),(2.30,.29,.87),
                        (2.341,.51,.93),(2.354,.68,.68)],lo,hi,'d5cfc5')
        for i,(z,a,b) in enumerate(zip(stations,bounds,bounds[1:])):
            window(wall,s,z,a,b)
            upper(roof,detail[i//3],s,z,lo if i==0 else a,hi if i==len(stations)-1 else b,i)
        for a,b in [(lo,bounds[0]),(bounds[-1],hi)]:
            wall.section(s,[(2.354,.68,.7),(2.389,1.175,1),(2.354,1.67,.86)],a,b,'ebe5da')
        # Quiet fore bulkhead in pale panels inset into a timber surround.
        ends.form((s*1.43,1.01,-9.79),(1.69,2.02,.075),'walnut',.062)
        ends.form((s*1.43,1.18,-9.746),(1.54,1.44,.027),'hide:cbb9a0',.06)
        ends.box((s*1.43,1.892,-9.726),(1.36,.009,.01),'opal')
        # Slim aisle dividers at the two class transitions. The middle stays
        # clear, including the camera and the first-row independent desk.
        for z in [stations[2]+.54,stations[5]+.43]:
            ends.form((s*.515,.82,z),(.18,1.64,.046),'b8aa97',.065,.009)
            ends.form((s*.515,1.10,z+.024),(.143,.856,.012),'walnut',.05,.004)
            ends.box((s*.515,1.548,z+.025),(.10,.006,.01),'opal')
    for key,m in [('Daylight • moulded window liners',wall),
                  ('CabinClosed_Ceiling',roof),
                  ('Cutaway_floor_windows_and_luggage_bins',floor),
                  ('Suite bulkhead and window reveals',ends)]:
        objects[key].data=m.data(key+' | continuous lining')
    for j,m in enumerate(detail):
        index=j*3
        name=f'CabinService_{index+1:02d}'
        child=objects.new(name,m.data(name+' fixtures'))
        bpy.context.collection.objects.link(child)
        child.parent=objects['CabinClosed_Ceiling']
        child['minZ']=bounds[index]
        child['maxZ']=bounds[index+3]
