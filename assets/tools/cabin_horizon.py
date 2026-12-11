"""Blender 5.2, incremental 7.3 -> 7.4. Arguments after -- are source backup and staging directory."""
import bpy, numpy as np, sys, json, hashlib
from pathlib import Path
from math import sin,cos,pi,tau,copysign
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import author_scenes as studio,seat_occlusion
from cabin_joinery import Assembly,mats
src,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
name='aircraft-cabin-studio'
source=src/(name+'.blend')
doc=json.loads((src/(name+'.json')).read_text(encoding='utf8'))
assert doc['assetVersion']=='7.3.0' and len(doc['seats'])==72 and src!=out
studio.BLEND=out/'blender'
studio.GLB=out/'models'
for d in [studio.BLEND,studio.GLB,out/'media']:d.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
rng=np.random.default_rng(740)
def noise(n,k):
    a=rng.standard_normal((k,k),dtype=np.float32)
    x=np.arange(n,dtype=np.float32)*k/n
    i=x.astype(int);j=(i+1)%k
    f=x-i;f=(f*f*(3-2*f)).astype('f')
    b=a[:,i]*(1-f)+a[:,j]*f
    return b[i]*(1-f[:,None])+b[j]*f[:,None]
def image(name,rgb,raw=False):
    n=len(rgb)
    im=bpy.data.images.new(name,width=n,height=n,alpha=False,float_buffer=False)
    if raw:im.colorspace_settings.name='Non-Color'
    rgba=np.ones((n,n,4),dtype='f');rgba[:,:,:3]=np.clip(rgb,0,1)
    im.pixels.foreach_set(rgba.ravel());im.update()
    im.filepath_raw=str(out/'media'/name);im.file_format='PNG';im.save();im.pack()
    return im
# Periodic sunlit stratocumulus bank. Integrate occlusion along the solar
# azimuth at multiple distances, once here rather than ray marching per pixel.
n=1536
base=noise(n,7)*.58+noise(n,15)*.42
puff=sum(noise(n,k)*(.59**i) for i,k in enumerate([26,52,104,208,416,832]))
h=np.sqrt(np.maximum(0,1.08+base*.66+puff*.37))+.06*puff
shadow=np.zeros_like(h)
for d in [2,4,8,13,21,34,55,89,144]:
    h2=np.roll(h,(-round(d*.46),-d),(0,1))
    shadow=np.maximum(shadow,(h2-h-.0028*d)/(.09+.003*d))
sun=np.clip(1-shadow,0,1)*np.clip((h-.40)*1.06,0,1)
ambient=np.clip(.32+.39*h+.08*base,.15,1.)
rgb=ambient[:,:,None]*np.array([.31,.28,.37])+sun[:,:,None]*np.array([.64,.32,.12])
cloud=image('stratus-74.png',rgb)
for key,label,rough,spread in [('polymer','satin moulding',.61,.025),('alloy','brushed alloy',.32,0),
 ('hide','fine nappa',.49,.055),('cloth','diagonal twill',.78,.048),('walnut','quarter-cut walnut',.39,.045),('opal','opal cove',.56,0)]:
    mat=mats[key]=bpy.data.materials['Cabin | '+label]
    tree=mat.node_tree;bs=tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=rough
    if spread:
        n=256;grain=noise(n,9)*.58+noise(n,51)*.3+noise(n,187)*.52
        if key=='walnut':grain=.4*grain+.6*np.tile(noise(n,44)[0],(n,1))
        # glTF metallic/roughness packing. Blender exporter reads the G socket.
        data=np.ones((n,n,3));data[:,:,1]=rough+spread*grain;data[:,:,2]=0
        tex=tree.nodes.new('ShaderNodeTexImage');tex.image=image(key+'-rough.png',data,True)
        sep=tree.nodes.new('ShaderNodeSeparateColor')
        tex.location=(-680,-600);sep.location=(-345,-600)
        tree.links.new(tex.outputs[0],sep.inputs[0]);tree.links.new(sep.outputs[1],bs.inputs['Roughness'])
for label,r,metal in [('Pearl mica enamel',.27,.15),('Graphite pearl sweep',.3,.22),('Black pearl vertical stabilizer',.29,.19),('Turbofan titanium',.34,.74),('Polished leading edges',.24,.78)]:
    bs=bpy.data.materials[label].node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=r;bs.inputs['Metallic'].default_value=metal
# Stitch return around the head pad and raised, curved side bolsters. Share
# one mesh per class, attached to the existing seat for picking and visibility.
shared={}
for seat in doc['seats']:
    k=['First','Business','Economy'].index(seat['cabinClass'])
    if k not in shared:
        w=[.388,.302,.251][k]
        finish=['hide:c4a47e','hide:384a59','cloth:455769'][k]
        thread=['hide:a48260','hide:b98867','cloth:8797a1'][k]
        m=Assembly()
        for s in [-1,1]:
            m.form((s*w*.72,.843,.111),(w*.22,.475,.108),finish,.038,.029,soft=True,lean=.127,steps=5)
            m.rod((s*w*.70,.652,.031),(s*w*.70,1.034,.0795),.0015,thread,n=7)
            # Small folded seam under the pad, terminating before the radiused corners.
            m.rod((s*w*.54,1.147,.099),(s*.005,1.147,.099),.0014,thread,n=6)
        mesh=m.data('Bolster '+str(k));seat_occlusion.bake(mesh);shared[k]=mesh
    parent=bpy.data.objects[seat['seatNode']]
    ob=bpy.data.objects.new('Bolster_'+seat['seatId'],shared[k])
    parent.users_collection[0].objects.link(ob);ob.parent=parent
# A rounded return at the wall joint, with local AO baked into the vertex tint.
m=Assembly()
for bay in doc['cabinDesign']['windows']:
    s,z=bay['side'],bay['station']
    def loop(x,w,h):
        def f(a):return copysign(abs(a)**.84,a)
        return [(s*x,1.175+h*f(sin(t*tau/96)),z+w*f(cos(t*tau/96))) for t in range(96)]
    rings=[(2.333,.297,.354),(2.321,.291,.348),(2.314,.285,.342),(2.316,.281,.338)]
    for a,b,v in zip(rings,rings[1:],['a79887','e7d9c6','c7b59f']):
        faces=[(i,(i+1)%96,96+(i+1)%96,96+i) for i in range(96)]
        ao=[.84+.13*sin(t*tau/96) for t in range(96)]*2
        m.poly(loop(*a)+loop(*b),faces if s>0 else [f[::-1] for f in faces],v,True,light=ao)
bpy.context.scene.collection.objects.link(bpy.data.objects.new('WindowReturn',m.data('Rounded liner edge')))
scene=bpy.context.scene
if not scene.world:scene.world=bpy.data.worlds.new('Dusk')
world=scene.world;world.use_nodes=True
tree=world.node_tree;bg=next(x for x in tree.nodes if x.type=='BACKGROUND')
sky=tree.nodes.new('ShaderNodeTexEnvironment')
sky.image=bpy.data.images.load(str(here.parents[1]/'client/public/media/cabin-sky.jpg'));sky.image.pack()
tree.links.new(sky.outputs[0],bg.inputs[0]);bg.inputs[1].default_value=.55
from mathutils import Vector
sun=bpy.data.lights.new('Warm window key','SUN');sun.energy=2;sun.angle=.09;sun.color=(1,.73,.51)
lamp=bpy.data.objects.new('Warm window key',sun);scene.collection.objects.link(lamp)
lamp.rotation_euler=Vector((-13,-6,-8)).to_track_quat('-Z','Y').to_euler()
# Editable material preview for the same baked bank loaded by the web shader.
tex=tree.nodes.new('ShaderNodeTexImage');tex.image=cloud;tex.label='Web cloud deck / 310 m repeat';tex.location=(-450,-380)
revision='7.4.0';scene['visualRevision']=revision
doc['parentAsset']=dict(assetVersion=doc['assetVersion'],sha256=doc['sha256'],blendSha256=hashlib.sha256(source.read_bytes()).hexdigest())
booking=doc['version']
studio.export(name)
dest=studio.GLB/(name+'.json')
doc.update(json.loads(dest.read_text(encoding='utf8')))
doc.update(version=booking,assetVersion=revision,visualRevision=revision)
dest.write_text(json.dumps(doc,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('HORIZON',doc['sha256'],doc['triangleCount'])
