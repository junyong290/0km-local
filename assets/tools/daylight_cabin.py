"""Physical window recesses, baked reveal shading and upper wing access seams."""
import math
from studio_geometry import Mesh, material, rgb

def windows(warp):
    # All bays meet at the same station even where the pitch changes.
    mat=material('Porcelain • baked reveal','ffffff',.47)
    tree=mat.node_tree
    node=tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name='Daylight'
    tree.links.new(node.outputs['Color'],tree.nodes.get('Principled BSDF').inputs['Base Color'])
    m=Mesh()
    colors=[]
    n=96
    # Axial position, horizontal and vertical half aperture, finish and bounce.
    profile=[
        (2.412,.56,.485,'b3a695',.59),(2.407,.554,.48,'ded1c1',.76),
        (2.401,.54,.468,'eee5d6',.82),(2.395,.437,.426,'eee5d6',.96),
        (2.376,.355,.385,'f8eddb',1.),(2.349,.322,.361,'fff6e6',1.),
        (2.333,.301,.345,'eee4d2',.95),(2.329,.291,.334,'cbbca8',.9),
        (2.331,.288,.331,'756853',.55),(2.334,.286,.329,'574c3c',.48),
        (2.333,.284,.327,'ede3ce',.95),(2.334,.28,.323,'fff8ed',1.),
        (2.342,.271,.314,'f2eadc',.99),(2.359,.261,.304,'f2eadc',.98),
        (2.385,.252,.295,'e7dfce',.93),(2.411,.246,.289,'c8bda9',.75),
        (2.416,.244,.287,'473f39',.72),(2.418,.242,.285,'24232a',.8),
        (2.427,.241,.284,'837869',.8),(2.438,.239,.282,'ebe4d4',.88),
        (2.449,.237,.28,'665e56',.71),(2.458,.236,.279,'302e2e',.8)]
    for side in [-1,1]:
        for row in range(15):
            station=-7.725+row*1.12
            verts=[]
            for k,(x,w,h,tint,strength) in enumerate(profile):
                for j in range(n):
                    a=j*math.tau/n
                    u,v=math.cos(a),math.sin(a)
                    if k<3:
                        q=max(abs(u),abs(v));u/=q;v/=q
                    else:
                        u=math.copysign(abs(u)**.94,u)
                        v=math.copysign(abs(v)**.91,v)
                    y=1.175+h*v
                    z=warp(station+w*u-(.02 if k>2 else 0))
                    verts.append((side*x,y,z))
                    # Recess occlusion above, warm reflected daylight on the sill,
                    # and soft shadow at the lower wall joint. Stored in linear light.
                    fall=(1-.66*max(v,0)**2) if k>=11 else (.86+.10*v)
                    if k<4:fall*=1-.39*abs(v)**4
                    glow=max(0,-v)*(.30 if 11<=k<=15 else .035)
                    colors.append(tuple(c*strength*fall+glow*f for c,f in zip(rgb(tint)[:3],(1,.82,.56)))+(1,))
            faces=[]
            for k in range(len(profile)-1):
                for j in range(n):
                    a=k*n+j;b=k*n+(j+1)%n
                    face=(a,b,b+n,a+n)
                    faces.append(face if side==1 else tuple(reversed(face)))
            m.poly(verts,faces,mat,True)
    obj=m.finish('Daylight • moulded window liners')
    mesh=obj.data
    attr=mesh.color_attributes.new(name='Daylight',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',[x for c in colors for x in c])
    mesh.color_attributes.active_color_index=0
    mesh.color_attributes.render_color_index=0

def wing_panels(warp):
    seam=material('Flush wing panel joints','64686a',.55,.21)
    alloy=material('Brushed leading edge','a2a6ab',.35,.6)
    m=Mesh()
    stations=[(1.73,-.41,-4.,8.85,.49),(4.3,-.34,-3.35,7.65,.42),(8.5,-.08,-.89,5.14,.29),(13.,.55,2.25,3.25,.19),(17.25,1.16,5.25,1.40,.09)]
    curve=[(0,0),(.055,.64),(.19,1),(.42,.69),(.74,.25),(1,0)]
    def top(s,r,t):
        x,y,z,c,h=r
        for (a,u),(b,v) in zip(curve,curve[1:]):
            if t<=b:return (s*x,y+.007+h*(u+(v-u)*(t-a)/(b-a)),warp(z+c*t))
    for s in [-1,1]:
        for a,b in zip(stations,stations[1:]):
            for t in [.055,.19,.42,.74,.98]:
                m.rod(top(s,a,t),top(s,b,t),.007,seam,n=5)
            for f in [.25,.5,.75,1.]:
                for (u,_),(v,_) in zip(curve,curve[1:]):
                    def pt(t):return tuple(x+(y-x)*f for x,y in zip(top(s,a,t),top(s,b,t)))
                    m.rod(pt(u),pt(v),.005,seam,n=5)
            m.poly([top(s,r,t) for r,t in [(a,0),(a,.055),(b,.055),(b,0)]],[(0,1,2,3)],alloy)
    m.finish('Daylight • wing inspection panels')
