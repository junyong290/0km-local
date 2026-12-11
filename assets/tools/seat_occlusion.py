"""Conservative, direction-independent contact shading on linked seat meshes."""
from math import cos, sin, sqrt, tau
from mathutils import Vector
from mathutils.bvhtree import BVHTree

RADIUS=.10
COUNT=12
FLOOR=.84

def bake(mesh):
    old=mesh.color_attributes['Finish']
    assert old.domain=='POINT'
    original=[tuple(v.color) for v in old.data]
    tree=BVHTree.FromPolygons([v.co for v in mesh.vertices],[tuple(f.vertices) for f in mesh.polygons])
    # Cosine-weighted Fibonacci hemisphere in each split normal's local basis.
    rays=[]
    for i in range(COUNT):
        t=(i+.5)/COUNT
        a=i*tau*.618033988749895
        rays.append((sqrt(t)*cos(a),sqrt(t)*sin(a),sqrt(1-t)))
    results={}
    colors=[]
    linked={i for i,m in enumerate(mesh.materials)
            if any(n.type=='VERTEX_COLOR' and n.layer_name=='Finish' for n in m.node_tree.nodes)}
    normals=mesh.corner_normals
    for face in mesh.polygons:
        for loop in face.loop_indices:
            idx=mesh.loops[loop].vertex_index
            color=original[idx]
            gain=1.
            if face.material_index in linked:
                n=normals[loop].vector.copy()
                key=(idx,*[round(v,5) for v in n])
                if key not in results:
                    u=n.cross(Vector((0,0,1)) if abs(n.z)<.92 else Vector((0,1,0))).normalized()
                    v=n.cross(u)
                    start=mesh.vertices[idx].co+n*.0012
                    occ=0.
                    for a,b,c in rays:
                        hit=tree.ray_cast(start,u*a+v*b+n*c,RADIUS)
                        if hit[0] is not None:
                            occ+=(1-hit[3]/RADIUS)**1.25
                    # Reject isolated grazing hits. Retain at least 84% of the
                    # original linear reflectance even inside the deepest joint.
                    factor=max(0.,min(1.,(occ/COUNT-.045)/.49))
                    results[key]=1.-(1.-FLOOR)*factor
                gain=results[key]
            colors.extend((color[0]*gain,color[1]*gain,color[2]*gain,color[3]))
    mesh.color_attributes.remove(old)
    attr=mesh.color_attributes.new(name='Finish',type='BYTE_COLOR',domain='CORNER')
    attr.data.foreach_set('color',colors)
    mesh.color_attributes.active_color_index=0
    mesh.color_attributes.render_color_index=0
    mesh.update()
    return dict(mesh=mesh.name,sampledCorners=len(results),darkenedCorners=sum(v<.999 for v in results.values()),
                minLinearGain=round(min(results.values()),6))

def shade_seats(objects,seats):
    unique={objects[r['seatNode']].data.name:objects[r['seatNode']].data for r in seats}
    assert len(unique)==5
    result=[bake(unique[k]) for k in sorted(unique)]
    assert all(m['darkenedCorners']>0 for m in result)
    print('SEAT_OCCLUSION',result,flush=True)
    return dict(radius=RADIUS,rays=COUNT,linearFloor=FLOOR,meshes=result)
