"""Small mesh workshop. Author in metres in web coordinates (+Y up)."""
import math
import bpy
from mathutils import Vector

def bco(p):
    return (p[0],-p[2],p[1])

def web(p):
    return [round(p.x,5),round(p.z,5),round(-p.y,5)]

def rgb(h):
    h=h.lstrip('#')
    to_linear=lambda c:c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4
    return tuple(to_linear(int(h[i:i+2],16)/255) for i in (0,2,4))+(1,)

def material(name,h,rough=.65,metal=0,glow=0,texture=None):
    m=bpy.data.materials.get(name)
    if m:
        return m
    m=bpy.data.materials.new(name)
    m.diffuse_color=rgb(h)
    m.use_nodes=True
    s=m.node_tree.nodes.get('Principled BSDF')
    s.inputs['Base Color'].default_value=rgb(h)
    s.inputs['Roughness'].default_value=rough
    s.inputs['Metallic'].default_value=metal
    if glow:
        s.inputs['Emission Color'].default_value=rgb(h)
        s.inputs['Emission Strength'].default_value=glow
    if texture:
        img=bpy.data.images.load(str(texture), check_existing=True)
        img.pack()
        n=m.node_tree.nodes.new('ShaderNodeTexImage')
        n.image=img
        m.node_tree.links.new(n.outputs['Color'],s.inputs['Base Color'])
        if glow:
            m.node_tree.links.new(n.outputs['Color'],s.inputs['Emission Color'])
    return m

def empty(name,p,props=None):
    ob=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(ob)
    ob.empty_display_size=.08
    ob.location=bco(p)
    for k,v in (props or {}).items():
        ob[k]=v
    return ob

def camera(name,p,target,lens=26):
    data=bpy.data.cameras.new(name)
    data.lens=lens
    data.clip_start=.045
    data.clip_end=500
    ob=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(ob)
    ob.location=bco(p)
    ob.rotation_euler=(Vector(bco(target))-ob.location).to_track_quat('-Z','Y').to_euler()
    return ob

class Mesh:
    """Batch each editable assembly with material slots and UVs."""
    def __init__(self):
        self.v=[]
        self.f=[]
        self.mi=[]
        self.ms=[]
        self.uv=[]
        self.smooth=[]

    def poly(self,vertices,faces,mat,smooth=False,uv=None):
        base=len(self.v)
        self.v.extend(bco(p) for p in vertices)
        if mat not in self.ms:
            self.ms.append(mat)
        mi=self.ms.index(mat)
        for n,face in enumerate(faces):
            self.f.append(tuple(base+i for i in face))
            self.mi.append(mi)
            self.smooth.append(smooth)
            if uv:
                self.uv.append(uv[n])
            else:
                a,b,c=(Vector(vertices[i]) for i in face[:3])
                normal=(b-a).cross(c-a)
                ax=max(range(3),key=lambda i:abs(normal[i]))
                u,v={0:(2,1),1:(0,2),2:(0,1)}[ax]
                self.uv.append([(vertices[i][u]*.65,vertices[i][v]*.65) for i in face])

    def box(self,p,size,mat):
        x,y,z=p
        a,b,c=(s/2 for s in size)
        v=[(x+i*a,y+j*b,z+k*c) for i,j,k in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
        self.poly(v,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(3,7,6,2),(0,4,7,3),(1,2,6,5)],mat)

    def rod(self,a,b,r,mat,r2=None,n=10):
        va,vb=Vector(a),Vector(b)
        d=(vb-va).normalized()
        e=d.cross(Vector((0,0,1)) if abs(d.z)<.88 else Vector((0,1,0))).normalized()
        f=d.cross(e)
        v=[]
        for p,radius in ((va,r),(vb,r if r2 is None else r2)):
            v.extend(tuple(p+radius*(math.cos(i*math.tau/n)*e+math.sin(i*math.tau/n)*f)) for i in range(n))
        faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        self.poly(v,faces,mat,smooth=n>=10)

    def orb(self,p,size,mat,n=16,rings=10):
        x,y,z=p
        a,b,c=size
        v=[(x,y-b,z)]
        for j in range(1,rings):
            lat=-math.pi/2+math.pi*j/rings
            for i in range(n):
                angle=math.tau*i/n
                v.append((x+a*math.cos(lat)*math.cos(angle),y+b*math.sin(lat),z+c*math.cos(lat)*math.sin(angle)))
        v.append((x,y+b,z))
        f=[(0,1+i,1+(i+1)%n) for i in range(n)]
        for j in range(rings-2):
            k=1+j*n
            for i in range(n):
                a0=k+i
                b0=k+(i+1)%n
                f.append((a0,a0+n,b0+n,b0))
        k=1+(rings-2)*n
        f.extend((k+i,len(v)-1,k+(i+1)%n) for i in range(n))
        self.poly(v,f,mat,True)

    def finish(self,name,p=(0,0,0),props=None):
        if not self.v:
            return empty(name,p,props)
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.v,[],self.f)
        mesh.update()
        for m in self.ms:
            mesh.materials.append(m)
        uv=mesh.uv_layers.new(name='UVMap')
        for face,mi,sm,coords in zip(mesh.polygons,self.mi,self.smooth,self.uv):
            face.material_index=mi
            face.use_smooth=sm
            for index,co in zip(face.loop_indices,coords):
                uv.data[index].uv=co
        ob=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(ob)
        ob.location=bco(p)
        for k,v in (props or {}).items():
            ob[k]=v
        return ob
