"""Per-rig cut of Kai & Leo's original clothing. No heads, skin or animation clips.
Blender -b -P assets/tools/figure.py -- <kind> --street-kit
"""
import bpy
from math import exp

def trim(g,row,seam):
    # Draft the two front pieces in the original block's coordinates,
    # then place the zip, collar and pockets on this rig's breast curve.
    width,depth=g.A,g.B
    g.A,g.B=.33436,.286
    sx,sz=width/g.A,depth/g.B
    def front(x,y):return seam_scaled(x*sx,y)/sz
    def seam_scaled(x,y):
        g.A,g.B=width,depth
        try:return seam(x,y)
        finally:g.A,g.B=.33436,.286
    try:g.streetFit.finish(row,front)
    finally:g.A,g.B=width,depth
    for part in ('washed','racer'):
        vs=g.parts[part][0]
        for i,(x,d,y) in enumerate(vs):
            collar=g.ease((y-g.N+.115)/.105)
            # Roll out the neck opening around Lu's neck, fold below the fleece.
            spread=1+collar*(.125 if g.kind=='giraffe' else .045 if g.wool else 0)
            drop=collar*(.041 if g.wool else .017 if g.roundbody else 0)
            vs[i]=(x*sx*spread,d*sz*spread,y-drop)

def legwear(g):
    g.streetFit.outfit()
    # Root clearance is measured at the Flick socket, not the tail tip.
    vent={'gecko':.144,'snow':.085,'siam':.049,'beagle':.061,'hamster':.064,'giraffe':.038}.get(g.kind)
    for part in ('wideDenim','wideCargo'):
        vs=g.parts[part][0]
        for i,(x,d,y) in enumerate(vs):
            waist=g.ease((y-.19)/(g.H-.16))
            z=-d
            # Keep the instep fixed. Grade the seat and outside pocket together.
            x*=1+waist*(g.A/(g.fwidth*1.78)-1)*.74
            z*=1+waist*(g.B/.286-1)
            if g.pet:
                z*=1+.125*waist
                y+=.022*(1-waist)
            if vent and z>0:
                center=.295 if g.roundbody else g.hip-.048
                opening=exp(-1.4*((x/vent)**2+((y-center)/vent)**2))
                z-=opening*.045*g.ease(z/.12)
                x*=1+opening*.22
            vs[i]=x,-z,y
    # Size the eyelets and laces to the sole, without rescaling foot bones.
    vs=g.parts['court'][0]
    for i,(x,d,y) in enumerate(vs):
        vs[i]=x,d,y*(.89 if g.pet else 1)

def export(g):
    assert not g.street,'Original two rigs already include these garments'
    g.streetFit.init(g)
    g.rig.animation_data_clear()
    g.rig.data.pose_position='REST'
    for bone in g.rig.pose.bones:bone.matrix_basis.identity()
    g.coat()
    legwear(g)
    keep={'shell','racer','washed','racerArm','washedArm','wideCargo','wideDenim','court'}
    g.parts={k:v for k,v in g.parts.items() if k in keep or k=='sleeve'}
    g.seams={k:v for k,v in g.seams.items() if k[0] in g.parts}
    assert keep.issubset(g.parts)
    # Use the original split-normal and twill passes. The reference sleeve
    # supplies normals at the armhole but is never exported.
    g.street=True
    g.bake()
    g.streetFit.fabric(garments_only=True)
    bpy.ops.object.select_all(action='DESELECT')
    g.rig.select_set(True)
    for ob in g.group.objects:
        if ob.get('part') in keep:ob.select_set(True)
    folder=g.root/'client/public/models/street'
    folder.mkdir(exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(folder/(g.kind+'.glb')),export_format='GLB',
        export_tangents=True,export_extras=True,use_selection=True,export_animations=False,
        export_rest_position_armature=True,export_vertex_color='ACTIVE')
