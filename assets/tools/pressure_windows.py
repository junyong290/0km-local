"""Open the original upper and belly skins without moving their silhouettes.

All working points are (x, height, station) in the published web metre frame.
The exterior trim follows the actual intersection with the original triangles.
"""
from math import atan2, copysign, cos, sin, tau, tan
import bpy
import bmesh
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt, barycentric_transform
from mathutils.bvhtree import BVHTree
from studio_geometry import bco, material
from cabin_joinery import Assembly, mats, shade
from cabin_lining import window

CENTRE = 1.175
CUT = (.264, .308)
CLEAR = (.250, .295)
INNER = (.218, .270)
N = 80
SKINS = ('Airframe_NoseTailAndSills','Airframe_Belly')

def point(obj,v):
    x,y,z=obj.matrix_world@v
    return Vector((x,z,-y))

def profile():
    def shape(t):return copysign(abs(t)**.84,t)
    return [(shape(cos(i*tau/N)),shape(sin(i*tau/N))) for i in range(N)]

def patch(obj,stations,edges):
    # Split only source triangles touched by an opening. Constrained
    # triangulation preserves the old surface edges and splits the window
    # perimeter exactly wherever it crosses a triangle or paint boundary.
    old=obj.data
    old.calc_loop_triangles()
    coords=[point(obj,v.co) for v in old.vertices]
    normals=[v.normal.copy() for v in old.vertices]
    faces=[]
    lookup={tuple(round(x,6) for x in v):i for i,v in enumerate(coords)}
    def vertex(p,normal):
        key=tuple(round(x,6) for x in p)
        if key not in lookup:
            lookup[key]=len(coords)
            coords.append(p)
            normals.append(normal.normalized())
        return lookup[key]
    zones={(s,z):[] for s in [-1,1] for z in stations}
    for tri in old.loop_triangles:
        ids=tuple(tri.vertices)
        a,b,c=[coords[j] for j in ids]
        if min(a.y,b.y,c.y)<=CENTRE+CUT[1] and max(a.y,b.y,c.y)>=CENTRE-CUT[1]:
            z=next((z for z in stations if min(a.z,b.z,c.z)<=z+CUT[0] and max(a.z,b.z,c.z)>=z-CUT[0]),None)
            if z is not None:
                zones[1 if a.x>0 else -1,z].append(ids)
                continue
        faces.append(ids)
    for (s,z),zone in zones.items():
        assert zone,(obj.name,s,z)
        indices={j:i for i,j in enumerate(sorted({j for f in zone for j in f}))}
        uv=[(coords[j].z-z,coords[j].y-CENTRE) for j in indices]
        f=[[indices[j] for j in face] for face in zone]
        for face in f:
            a,b,c=[Vector(uv[j]) for j in face]
            if (b-a).cross(c-a)<0:face.reverse()
        start=len(uv)
        uv.extend((u*CUT[0],v*CUT[1]) for u,v in profile())
        perimeter=[(start+i,start+(i+1)%N) for i in range(N)]
        verts,_,triangles,_,_,owners=delaunay_2d_cdt(uv,perimeter,f,0,1e-7,True)
        for triangle,source in zip(triangles,owners):
            if not source:continue
            centre=sum((Vector(verts[j]) for j in triangle),Vector((0,0)))/3
            if all((Vector(uv[b])-Vector(uv[a])).cross(centre-Vector(uv[a]))>=0 for a,b in perimeter):continue
            original=zone[source[0]]
            a,b,c=[coords[j] for j in original]
            flat=[Vector((v.z-z,v.y-CENTRE,0)) for v in (a,b,c)]
            ids=[]
            for j in triangle:
                t=Vector((verts[j][0],verts[j][1],0))
                p=barycentric_transform(t,*flat,a,b,c)
                normal=barycentric_transform(t,*flat,*(normals[k] for k in original))
                ids.append(vertex(p,normal))
            if len(set(ids))!=3:continue
            # Positive winding in (station,height) gives the port normal.
            if (b-a).cross(c-a).x>0:ids.reverse()
            faces.append(tuple(ids))
    # True cut edges come from singly used edges inside the central band.
    # The paint seam is also a mesh boundary, so test both ends against
    # the projected aperture before adding a rim sample.
    counts={}
    for tri in faces:
        for a,b in zip(tri,tri[1:]+tri[:1]):
            pair=tuple(sorted((a,b)))
            counts[pair]=counts.get(pair,0)+1
    outline=profile()
    def on_edge(v,z):
        u,q=(v.z-z)/CUT[0],(v.y-CENTRE)/CUT[1]
        if abs(u)>1.001 or abs(q)>1.001:return False
        return abs(min((b-a)*(q-y)-(h-y)*(u-a) for (a,y),(b,h) in zip(outline,outline[1:]+outline[:1])))<.00001
    for (a,b),n in counts.items():
        if n!=1:continue
        p,q=coords[a],coords[b]
        s=1 if p.x>0 else -1
        for z in stations:
            if on_edge(p,z) and on_edge(q,z):
                for v in (p,q):edges[s,z][tuple(round(t,5) for t in v)]=v
                break
    inv=obj.matrix_world.inverted()
    data=bpy.data.meshes.new(obj.name+' | drilled enamel')
    data.from_pydata([inv@Vector(bco(v)) for v in coords],[],faces)
    data.materials.append(old.materials[0])
    data.polygons.foreach_set('use_smooth',[True]*len(faces))
    data.update()
    data.normals_split_custom_set_from_vertices(normals)
    obj.data=data

def retire_decals(obj):
    # Old passenger glass and its two polished rings were individual islands.
    # Keep the cockpit, livery accent strip, flag, wings and fan assemblies.
    bm=bmesh.new()
    bm.from_mesh(obj.data)
    remove=[]
    glass=0
    for f in bm.faces:
        mat=obj.data.materials[f.material_index].name
        p=point(obj,f.calc_center_median())
        if mat=='Smoked flight deck glazing':
            remove.append(f)
            glass+=1
        elif mat=='Polished leading edges' and 1.54<p.y<2.16 and -17.1<p.z<13.9:
            remove.append(f)
    assert glass>=70,(obj.name,glass)
    bmesh.ops.delete(bm,geom=remove,context='FACES')
    # The old mid-cabin door outline crossed the new windows. Move that
    # pair of decorative outlines into the unwindowed forward galley.
    shifted=set()
    for f in bm.faces:
        if obj.data.materials[f.material_index].name!='Recessed panel joints':continue
        p=point(obj,f.calc_center_median())
        if -3<p.z<-1:shifted.update(f.verts)
    # Restore the small stand-off against the local curvature at the new
    # station. The door ink is always outside the paint, including at its top.
    skin_points=[];skin_faces=[]
    for name in (*SKINS,'Airframe_OpeningCrown'):
        skin=bpy.data.objects[name]
        first=len(skin_points)
        skin_points.extend(point(skin,v.co) for v in skin.data.vertices)
        skin_faces.extend(tuple(first+j for j in f.vertices) for f in skin.data.polygons)
    tree=BVHTree.FromPolygons(skin_points,skin_faces)
    for v in shifted:
        p=point(obj,v.co)
        s=1 if p.x>0 else -1
        p.z-=8.79
        hit=tree.ray_cast((0,p.y,p.z),(s,0,0),4)[0]
        assert hit is not None
        p.x=hit.x+s*.036
        v.co=obj.matrix_world.inverted()@Vector(bco(p))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(shifted)

def continuous_strip(m,s,rings,tints,finish):
    # One indexed surface per finish. Across depth, neighbours now share
    # normals, linear-light vertex colour and an unbroken cylindrical UV.
    n=len(rings[0])
    faces=[];uv=[]
    for j in range(len(rings)-1):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n
            face=(a,b,b+n,a+n)
            u,v=3*i/n,3*(i+1)/n
            coords=[(u,abs(rings[j][i][0])*2),(v,abs(rings[j][(i+1)%n][0])*2),
                    (v,abs(rings[j+1][(i+1)%n][0])*2),(u,abs(rings[j+1][i][0])*2)]
            faces.append(face if s>0 else tuple(reversed(face)))
            uv.append(coords if s>0 else coords[::-1])
    points=[p for ring in rings for p in ring]
    start=len(m.colors)
    m.poly(points,faces,finish,True,uv=uv)
    # Only broad, low-frequency contact shading under the upper seal. No
    # discontinuous ring colour, painted exterior shadow or specular stripe.
    for j,ring in enumerate(rings):
        for i,p in enumerate(ring):
            q=max(0,(p[1]-CENTRE)/CUT[1])
            m.colors[start+j*n+i]=shade(tints[j],1-.18*q*q)

def sleeves(stations,edges):
    mats['polymer']=bpy.data.materials['Cabin | satin moulding']
    mats['alloy']=bpy.data.materials['Cabin | brushed alloy']
    film=material('Cabin | outer anti-glare pane','203342',.21,.18)
    film.use_backface_culling=True
    film.surface_render_method='BLENDED'
    film.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.61
    film.diffuse_color=(.02,.04,.07,.61)
    mats['film']=film
    m=Assembly()
    summary=[]
    for s in [-1,1]:
        for z in stations:
            ring=sorted(edges[s,z].values(),key=lambda p:atan2((p.y-CENTRE)/CUT[1],(p.z-z)/CUT[0]))
            assert len(ring)>=N,(s,z,len(ring))
            dist=[abs(p.x)-2.458 for p in ring]
            assert min(dist)>.18 and max(dist)<.5
            # Travel from the cabin to the skin. Millimetre-scale lips at
            # either end leave a broad, softly shaded composite reveal.
            spec=[
                (0,0,INNER,'433e39'),
                (0,.009,(.218,.270),'867d73'),
                (0,.018,(.219,.271),'d3c9ba'),
                (.22,0,(.224,.276),'e3dacc'),
                (.62,0,(.241,.290),'ded5c8'),
                (1,-.040,(.250,.297),'cdc4b6'),
                (1,-.024,(.251,.297),'afa699'),
                (1,-.021,(.251,.297),'544e47'),
                (1,-.018,CLEAR,'282c30'),
                (1,-.005,CLEAR,'343a3d'),
                (1,.001,(.253,.298),'9a9da0'),
                (1,.004,(.258,.303),'d0d1cb'),
                (1,0,CUT,'8f9596')]
            rings=[[(s*(2.458+t*d+dx),CENTRE+(p.y-CENTRE)*h/CUT[1],z+(p.z-z)*w/CUT[0])
                    for p,d in zip(ring,dist)] for t,dx,(w,h),_ in spec]
            colors=[r[3] for r in spec]
            continuous_strip(m,s,rings[:10],colors[:10],'polymer')
            continuous_strip(m,s,rings[9:],['83888a',*colors[10:]],'alloy')
            ids=tuple(range(len(ring)))
            m.poly(rings[8],[ids[::-1] if s>0 else ids],'film')
            summary.append(dict(side=s,station=round(z,6),samples=len(ring),
                                minDepth=round(min(dist),6),maxDepth=round(max(dist),6)))
    obj=bpy.data.objects.new('CabinWindowReveals',m.data('Cabin | continuous pressure-window reveals'))
    bpy.context.collection.objects.link(obj)
    return summary

def close_ends(ob,stations):
    # The old two-slope blank panels left narrow triangular light leaks where
    # they met the curved window moulding. Use the exact boundary samples.
    wall=ob['Daylight • moulded window liners']
    a,b=stations[0]+.020-.76,stations[-1]+.020+.56
    mats['pane']=bpy.data.materials['Cabin | clear protective pane']
    lining=Assembly()
    rows=[z+.020 for z in stations]
    bounds=[a]+[(u+v)/2 for u,v in zip(rows,rows[1:])]+[b]
    m=Assembly()
    curve=[]
    for i in range(-N//8,N//8+1):
        q=tan(i*tau/N)
        curve.append((2.390-.036*q*q,CENTRE+.495*q,.89-.13*q*q))
    for s in [-1,1]:
        lining.section(s,[(2.203,0,.33),(2.230,.062,.50),(2.24,.117,.62),
                          (2.246,.13,.47),(2.25,.136,.78),(2.30,.29,.87),
                          (2.341,.51,.93),(2.354,.68,.68)],-9.864,9.864,'d5cfc5')
        for z,left,right in zip(rows,bounds,bounds[1:]):
            window(lining,s,z,left,right,samples=N)
        m.section(s,curve,-9.885,a,'ebe5da')
        m.section(s,curve,b,9.885,'ebe5da')
    wall.data=lining.data('Cabin | continuous high-resolution liners')
    obj=ob.new('CabinBlankLiners',m.data('Cabin | matched fore and aft lining'))
    bpy.context.collection.objects.link(obj)

def align(stations):
    ob=bpy.data.objects
    edges={(s,z):{} for s in [-1,1] for z in stations}
    for name in SKINS:patch(ob[name],stations,edges)
    moved=retire_decals(ob['Airframe_HullDecals'])
    print('GALLEY_DOOR_VERTICES',moved,flush=True)
    assert moved>0
    summary=sleeves(stations,edges)
    close_ends(ob,stations)
    return summary
