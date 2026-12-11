"""Low-poly upholstered and formed sections in metre-scale web axes."""
import math
import bpy
from studio_geometry import Mesh, material, rgb

def finishes(directory):
    def coat(name, rough, metal=0, normal=None, gain=.55, color=None, glow=0):
        m=material(name,'ffffff',rough,metal,glow,directory/color if color else None)
        t=m.node_tree
        p=t.nodes['Principled BSDF']
        if not color and not glow:
            v=t.nodes.new('ShaderNodeVertexColor')
            v.layer_name='Finish'
            t.links.new(v.outputs['Color'],p.inputs['Base Color'])
        if normal:
            n=t.nodes.new('ShaderNodeNormalMap')
            n.inputs['Strength'].default_value=gain
            i=t.nodes.new('ShaderNodeTexImage')
            i.image=bpy.data.images.load(str(directory/(normal+'.png')),check_existing=True)
            i.image.colorspace_settings.name='Non-Color'
            i.image.pack()
            t.links.new(i.outputs[0],n.inputs['Color'])
            t.links.new(n.outputs[0],p.inputs['Normal'])
        return m
    mats.update(
        polymer=coat('Cabin | satin moulding',.57,normal='satin'),
        alloy=coat('Cabin | brushed alloy',.39,.58),
        hide=coat('Cabin | fine nappa',.48,normal='nappa'),
        cloth=coat('Cabin | diagonal twill',.89,normal='twill',gain=.7),
        walnut=coat('Cabin | quarter-cut walnut',.43,normal='veneer',color='../teak.jpg'),
        labels=coat('Cabin | seat directory',.62,color='placards.png'),
        lcd=coat('Cabin | sleeping display',.26,.12,color='standby.png',glow=.17),
        opal=material('Cabin | opal cove','ffdfb5',.56,0,.43),
        pane=material('Cabin | clear protective pane','dcebf0',.17))
    g=mats['pane']
    g.surface_render_method='BLENDED'
    g.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.028
    g.diffuse_color=(.82,.89,.92,.028)
    mats['carpet']=bpy.data.materials['Cabin carpet marl']

mats={}
def paint(key):
    if ':' in key:return key.split(':')
    return ('polymer',key) if len(key)==6 and all(c in 'abcdef0123456789' for c in key) else (key,'ffffff')

def shade(color,k):
    return tuple(v*k for v in rgb(color)[:3])+(1,)

class Assembly(Mesh):
    def __init__(self):
        super().__init__()
        self.colors=[]

    def poly(self,vertices,faces,mat,smooth=False,uv=None,light=None):
        key,color=paint(mat)
        self.colors.extend(shade(color,k) for k in (light if light is not None else [1]*len(vertices)))
        start=len(self.uv)
        super().poly(vertices,faces,mats[key],smooth,uv)
        if not uv:
            # Grain is measured in metres, independent of seat width or class.
            scale={'cloth':8,'hide':5,'polymer':3,'walnut':1.4}.get(key,1)
            if scale!=1:
                for j in range(start,len(self.uv)):
                    self.uv[j]=[(u*scale,v*scale) for u,v in self.uv[j]]

    def data(self,name):
        tmp=self.finish(name)
        mesh=tmp.data
        a=mesh.color_attributes.new(name='Finish',type='BYTE_COLOR',domain='POINT')
        a.data.foreach_set('color',[c for v in self.colors for c in v])
        mesh.color_attributes.active_color_index=0
        mesh.color_attributes.render_color_index=0
        bpy.data.objects.remove(tmp,do_unlink=True)
        return mesh

    def form(self,p,size,mat,r=.02,edge=.005,*,up=False,lean=0,soft=False,steps=2):
        # Convex moulding with a shallow roll at the edge. Cushions also have
        # inset edge shadows and a crowned centre. No per-object bevel modifier.
        x,y,z=p
        w,h,t=(v/2 for v in size)
        if up:h,t=t,h
        r=min(r,w*.92,h*.92)
        edge=min(edge,r*.86,t*.85)
        def point(a,b,c):
            if up:b,c=c,-b
            return x+a,y+b,z+c+lean*b
        profile=[(-t,edge,.88),(-t+edge,0,.94),(t-edge,0,1),(t,edge,.95)]
        if soft:
            profile=[(-t,edge*1.6,.88),(-t+edge*.38,edge*.47,1),(-t+edge,0,.97),
                     (t-edge,0,.91),(t-edge*.38,edge*.47,.97),(t,edge*1.6,.95)]
        n=4*(steps+1)
        v=[];light=[];f=[]
        for c,inset,k in profile:
            for j,(a,b) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
                for i in range(steps+1):
                    ang=(j+i/steps)*math.pi/2
                    q=max(.0002,r-inset)
                    v.append(point(a*(w-r)+q*math.cos(ang),b*(h-r)+q*math.sin(ang),c))
                    light.append(k)
        for j in range(len(profile)-1):
            for i in range(n):
                a=j*n+i;b=j*n+(i+1)%n
                f.append((a,b,b+n,a+n))
        j=(len(profile)-1)*n
        if soft:
            for start,sign in [(0,-1),(j,1)]:
                c=len(v);v.append(point(0,0,sign*(t+min(.013,t*.14))));light.append(1)
                for i in range(n):
                    a=start+i;b=start+(i+1)%n
                    f.append((a,b,c) if sign>0 else (b,a,c))
        else:
            f += [tuple(reversed(range(n))),tuple(range(j,j+n))]
        self.poly(v,f,mat,True,light=light)

    def face(self,p,w,h,mat,uv=(0,0,1,1),lean=0):
        x,y,z=p
        a,b,c,d=uv
        self.poly([(x+i*w/2,y+j*h/2,z+lean*j*h/2) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],
                  [(0,1,2,3)],mat,uv=[[(a,b),(c,b),(c,d),(a,d)]])

    def section(self,s,profile,a,b,mat,reverse=False):
        # Extrude a transverse profile. Reversing the mirrored winding keeps
        # the cabin-facing normals consistent in Blender and WebGL.
        verts=[(s*x,y,z) for z in (a,b) for x,y,k in profile]
        n=len(profile)
        f=[(i,i+1,i+1+n,i+n) for i in range(n-1)]
        if (s>0)!=reverse:f=[tuple(reversed(t)) for t in f]
        self.poly(verts,f,mat,True,light=[v[2] for v in profile]*2)
