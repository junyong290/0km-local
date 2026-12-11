"""Editable aircraft, seat cutaway, flexible boarding pass and animated avatar."""
from pathlib import Path
import sys,math,json
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import author_scenes as studio
from studio_geometry import *

def add_data(name,fields):
    p=studio.GLB/(name+'.json')
    d=json.loads(p.read_text(encoding='utf8'))
    d.update(fields);p.write_text(json.dumps(d,indent=2),encoding='utf8')

def facade(m,shape,thickness,mat):
    """Airfoil prism (polygon in local XY plane, thickness along Z)."""
    verts=[(x,y,z+t) for t in (-thickness/2,thickness/2) for x,y,z in shape]
    n=len(shape)
    m.poly(verts,[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat)

def exterior():
    studio.initialise(0)
    pearl=material('Warm silver fuselage','e1dfd8',.32,.35)
    black=material('Graphite livery','272725',.29,.38)
    glass=material('Cockpit smoked glazing','33404a',.21,.36)
    metal=material('Machined nacelle','b0b2b2',.25,.72)
    shell=[(-12.8,.12,.03),(-12.35,.78,.05),(-11.6,1.32,.12),(-10.6,1.62,.15),(-8.5,1.77,.12),(5.9,1.77,.13),(8.6,1.4,.28),(10.7,.85,.65),(12.1,.22,1.13),(12.45,.04,1.2)]
    for part,lo,hi in [('Exterior_Upper',0,18),('Exterior_Lower',18,36)]:
        m=Mesh()
        for (za,ra,ya),(zb,rb,yb) in zip(shell,shell[1:]):
            for k in range(lo,hi):
                a=k*math.tau/36;b=(k+1)*math.tau/36
                def v(z,r,y,theta):
                    return (r*math.cos(theta),y+r*math.sin(theta)*1.01,z)
                m.poly([v(za,ra,ya,a),v(zb,rb,yb,a),v(zb,rb,yb,b),v(za,ra,ya,b)],[(0,1,2,3)],black if k in (18,35) and za>-11.6 else pearl,True)
        m.finish(part)
    m=Mesh()
    for sign in (-1,1):
        # Swept lifting surfaces with raised winglets and tapered horizontal stabilizers.
        points=[(sign*.95,.06,-1.65),(sign*9.2,.75,3.3),(sign*10.8,1.05,4.9),(sign*10.62,.9,5.36),(sign*7.0,.52,4.75),(sign*1.05,-.02,3.44)]
        vv=[(x,y+off,z) for off in (-.085,.085) for x,y,z in points];n=len(points)
        m.poly(vv,[tuple(range(n)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],pearl)
        m.poly([(sign*10.59,1,4.84),(sign*10.85,1,5.35),(sign*11.24,2.43,5.6),(sign*11.14,2.41,5.26)],[(0,1,2,3)],black)
        m.poly([(sign*.42,.64,7.8),(sign*4.28,1.04,10.3),(sign*4.13,.96,11.09),(sign*.4,.68,10.39)],[(0,1,2,3)],pearl)
        ex=sign*3.8
        m.rod((ex,.45,.98),(ex,-.75,.1),.19,metal,.23,12)
        m.rod((ex,-.67,-1.36),(ex,-.67,.65),.74,pearl,.63,36)
        m.rod((ex,-.67,-1.4),(ex,-.67,-1.35),.68,metal,.735,36)
        m.rod((ex,-.67,-1.415),(ex,-.67,-1.4),.592,black,n=36)
        for j in range(22):
            a=j*math.tau/22
            v=[(ex+math.cos(a+r)*rad,-.67+math.sin(a+r)*rad,-1.429) for r,rad in [(0,.1),(.07,.54),(.15,.571),(.09,.105)]]
            m.poly(v,[(0,1,2,3)],metal)
        m.orb((ex,-.67,-1.44),(.14,.14,.075),metal)
        for j in range(35):
            z=-8.05+j*.403
            m.orb((sign*1.71,.51,z),(.035,.143,.084),glass,10,7)
        # Cockpit visor segments follow the taper on either side of the nose.
        m.poly([(sign*.24,.84,-12.04),(sign*1.14,.79,-11.6),(sign*1.39,.69,-11.12),
                (sign*1.24,1.03,-10.99),(sign*.38,1.24,-11.72)],[(0,1,2,3,4)],glass)
    # Vertical fin and white ensign on both flanks.
    shape=[(7,.9),(9.45,4.9),(10.8,5.05),(10.85,4.69),(10.1,1.36),(11.05,1.05)]
    verts=[(x,y,z) for x in [-.075,.075] for z,y in shape];n=len(shape)
    m.poly(verts,[tuple(range(n)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],black)
    red=material('Flag red','c84543');blue=material('Flag blue','3f5e86')
    for sx in [-1,1]:
        xp=sx*.081
        m.poly([(xp,2.91,9.5),(xp,2.91,10.3),(xp,3.46,10.3),(xp,3.46,9.5)],[(0,1,2,3)],studio.paper)
        def flag_poly(coords,mat,offset):
            m.poly([(sx*(.081+offset),3.185+y,9.9+z) for z,y in coords],[tuple(range(len(coords)))],mat)
        for up,mat in [(1,red),(-1,blue)]:
            arc=[(math.cos(i*math.pi/24)*.145,up*math.sin(i*math.pi/24)*.145) for i in range(25)]
            flag_poly(arc,mat,.005)
        for j,(z,y) in enumerate([(-.225,.142),(.225,.142),(-.225,-.142),(.225,-.142)]):
            angle=(.55 if z*y<0 else -.55)
            def tilted(u,v):
                return(z+u*math.cos(angle)-v*math.sin(angle),y+u*math.sin(angle)+v*math.cos(angle))
            for k in range(3):
                v=(k-1)*.027
                spans=[(-.062,-.008),(.008,.062)] if [[0,0,0],[1,0,1],[0,1,0],[1,1,1]][j][k] else [(-.062,.062)]
                for l,r in spans:flag_poly([tilted(l,v),tilted(r,v),tilted(r,v+.016),tilted(l,v+.016)],black,.006)
    m.finish('Wings_nacelles_fin_and_trim')
    cam=camera('Aircraft_portrait',(21,7,-23),(0,.4,0),40);bpy.context.scene.camera=cam
    studio.export('aircraft-exterior')

def cabin(rows):
    studio.initialise(0)
    m=Mesh()
    seats=[]
    leather=material('Seat graphite leather','555c5e',.78)
    fabric=material('Woven oatmeal headrest','d1bb9d',.92)
    L=rows*1.12+1.25
    start=-L/2+1.3
    m.box((0,-.07,0),(4.86,.14,L),studio.iron)
    m.box((0,.009,0),(.64,.018,L),studio.accent)
    for sign in [-1,1]:
        x=sign*2.42
        m.box((x,.39,0),(.085,.78,L),studio.cream)
        for row in range(rows):
            z=start+row*1.12
            m.box((x,1.14,z+.45),(.09,.73,.38),studio.cream)
            m.rod((x,.77,z-.37),(x,1.54,z-.37),.036,studio.cream)
            m.box((x,1.65,z),(.1,.31,1.14),studio.cream)
            m.box((x-sign*.07,1.78,z),(.12,.041,1.13),studio.light)
            m.box((x-sign*.19,1.91,z),(.46,.24,1.1),studio.cream)
            # An oval aperture and continuous trim frame the actual view from each row.
            center=z-.03
            for j in range(32):
                a=j*math.tau/32;b=(j+1)*math.tau/32
                def oval(angle):
                    return (x-sign*.052,1.175+.38*math.sin(angle),center+.36*math.cos(angle))
                def outer(angle):
                    dy=.454*math.sin(angle);dz=.56*math.cos(angle)
                    f=1/max(abs(math.sin(angle)),abs(math.cos(angle)))
                    return (x-sign*.038,1.175+dy*f,center+dz*f)
                m.poly([oval(a),oval(b),outer(b),outer(a)],[(0,1,2,3)],studio.cream)
                m.rod(oval(a),oval(b),.018,studio.paper,n=6)
        # The aircraft's own wing is visible only from the appropriate row and side.
        span=6.0 if rows>3 else 3.1
        wing=[(x-sign*.15,.22,-.9),(x+sign*span,.64,2.65),(x+sign*span,.64,3.16),(x-sign*.15,.22,2.36)]
        m.poly(wing,[(0,1,2,3)],material('Wing upper pearl','c9c7be',.48,.2))
        m.poly([wing[1],wing[2],(x+sign*(span+.22),1.32,3.16),(x+sign*(span+.16),1.28,2.93)],[(0,1,2,3)],studio.iron)
    for r in range(rows):
        z=start+r*1.12
        for c,x in enumerate([-1.95,-1.32,-.69,.69,1.32,1.95]):
            sid=f'{r+1:02}'+chr(65+c)
            seat=Mesh()
            seat.orb((0,.45,0),(.27,.095,.32),leather,14,7)
            seat.orb((0,.87,.265),(.275,.42,.084),leather,14,9)
            seat.orb((0,1.16,.25),(.205,.14,.072),fabric,14,7)
            for side in [-1,1]:
                seat.rod((side*.173,.04,.16),(side*.173,.39,-.13),.033,studio.iron)
                seat.box((side*.275,.65,.035),(.052,.06,.39),studio.iron)
            seat.finish('Seat_'+sid,(x,0,z),{'seatId':sid})
            eye=(x,1.21,z-.04)
            # Window seats face their own oval; aisle seats look down the aisle.
            offset=[(-1.15,-.38),(-.85,-1.42),(.74,-1.51),(-.74,-1.51),(.85,-1.42),(1.15,-.38)][c]
            look=(x+offset[0],1.2 if c in [0,5] else 1.28,z+offset[1])
            cam=camera('CameraAnchor_'+sid,eye,look,26);cam['seatId']=sid
            seats.append(dict(seatId=sid,seatNode='Seat_'+sid,cameraNode=cam.name,camera=web(cam.location),look=list(look)))
    m.finish('Cutaway_floor_windows_and_luggage_bins')
    bpy.context.scene.camera=camera('Cabin_overview',(4.8,9,L*.64),(0,.4,0),30)
    name='aircraft-cabin' if rows==12 else 'aircraft-cabin-18'
    studio.export(name)
    add_data(name,dict(seats=seats,rows=rows,orientation='gltf Y-up; front is -Z'))

def ticket():
    studio.initialise(0)
    dark=material('Boarding ink','2c3030')
    for name,left,right,count in [('Ticket_Main',-1.6,.75,16),('Ticket_Stub',.75,1.6,8)]:
        mesh=Mesh()
        vertices=[(left+(right-left)*i/count,.625-1.25*j/32,0) for j in range(33) for i in range(count+1)]
        faces=[]
        for j in range(32):
            for i in range(count):
                k=j*(count+1)+i
                faces.append((k,k+count+1,k+count+2,k+1))
        mesh.poly(vertices,faces,studio.paper)
        ob=mesh.finish(name)
        ob.shape_key_add(name='Basis')
        key=ob.shape_key_add(name='Curl')
        for p in key.data:
            xx,zz,yy=p.co
            influence=math.exp(-abs(xx-.75)*2.1)*(.14+.86*(yy+.625)/1.25)
            p.co.y=zz-(.10 if name=='Ticket_Main' else .22)*influence
            p.co.x=xx+(.013 if name=='Ticket_Stub' else -.013)*influence
    marks=Mesh()
    for i in range(32):
        marks.box((.75,.605-i*1.25/32,.004),(.009,.018,.003),dark)
    marks.finish('TearPath')
    bpy.context.scene.camera=camera('Ticket_front',(0,0,4.5),(0,0,0),45)
    studio.export('boarding-pass')
    add_data('boarding-pass',dict(tearSegments=32,front='+Z',morphTarget='Curl',extent=[-1.6,-.625,1.6,.625],tearStart=[.75,.625,0],tearEnd=[.75,-.625,0]))

def avatar():
    studio.initialise(0)
    shirt=material('Cotton ochre','ac7e53');pants=material('Indigo wool','565d65')
    skin=material('Warm skin','bb876c');hair=material('Dark hair','3d332f')
    skeleton=bpy.data.armatures.new('Study rig');rig=bpy.data.objects.new('Study_rig',skeleton)
    bpy.context.collection.objects.link(rig);bpy.context.view_layer.objects.active=rig;rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    limbs={'Hip':((0,.79,0),(0,.95,0),None),'Spine':((0,.95,0),(0,1.39,0),'Hip'),'Head':((0,1.39,0),(0,1.66,0),'Spine')}
    for side,sign in [('L',-1),('R',1)]:
        x=sign*.137
        limbs['Thigh'+side]=((x,.81,0),(x,.45,-.01),'Hip')
        limbs['Shin'+side]=((x,.45,-.01),(x,.12,.012),'Thigh'+side)
        limbs['Arm'+side]=((sign*.222,1.32,0),(sign*.267,1.02,0),'Spine')
        limbs['Forearm'+side]=((sign*.267,1.02,0),(sign*.274,.82,-.035),'Arm'+side)
    for name,(a,b,parent) in limbs.items():
        bone=skeleton.edit_bones.new(name);bone.head=bco(a);bone.tail=bco(b)
        if parent:bone.parent=skeleton.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for name,(a,b,parent) in limbs.items():
        m=Mesh()
        if name=='Hip':m.orb((0,.84,.014),(.204,.15,.15),pants)
        elif name=='Spine':
            m.orb((0,1.14,0),(.245,.295,.163),shirt,18,12)
            m.rod((0,1.35,0),(0,1.45,0),.074,skin)
        elif name=='Head':
            m.orb((0,1.54,-.012),(.143,.175,.137),skin,20,12)
            m.orb((0,1.633,.02),(.148,.111,.143),hair,20,10)
            m.orb((0,1.532,-.144),(.028,.031,.023),skin,10,6)
            for sign in [-1,1]:m.orb((sign*.055,1.558,-.135),(.01,.012,.008),hair,8,5)
        else:
            leg=name.startswith(('Thigh','Shin'))
            r=.09 if leg else .063
            m.rod(a,b,r,pants if leg else shirt if name.startswith('Arm') else skin,r*.78,14)
            m.orb(b,(r*.82,r*.82,r*.82),pants if leg else shirt if name.startswith('Arm') else skin,12,7)
            if name.startswith('Shin'):m.orb((b[0],.079,-.067),(.089,.067,.148),studio.iron)
        ob=m.finish('Body_'+name)
        group=ob.vertex_groups.new(name=name);group.add(list(range(len(ob.data.vertices))),1,'REPLACE')
        mod=ob.modifiers.new('Skeleton','ARMATURE');mod.object=rig;ob.parent=rig
    # One skinned mesh and one draw call per participant. Per-corner linear colors
    # retain the garment/skin palette and editable bone groups retain every joint.
    parts=[ob for ob in bpy.context.scene.objects if ob.type=='MESH' and ob.parent==rig]
    palette=material('Avatar pigment','ffffff',.8)
    vertex_color=palette.node_tree.nodes.new('ShaderNodeVertexColor')
    vertex_color.layer_name='Palette'
    palette.node_tree.links.new(vertex_color.outputs['Color'],palette.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    bpy.ops.object.select_all(action='DESELECT')
    for ob in parts:
        mesh=ob.data
        layer=mesh.color_attributes.new(name='Palette',type='FLOAT_COLOR',domain='CORNER')
        for face in mesh.polygons:
            color=mesh.materials[face.material_index].diffuse_color[:]
            for li in face.loop_indices:layer.data[li].color=color
        mesh.materials.clear();mesh.materials.append(palette)
        for face in mesh.polygons:face.material_index=0
        ob.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name='Avatar_body'
    rig.animation_data_create()
    actions=[]
    for act,poses in [('Idle',[(1,0),(24,.012),(48,0)]),('Walk',[(1,-.51),(7,0),(13,.51),(19,0),(25,-.51)]),('SitDown',[(1,0),(18,1)]),('Study',[(1,1),(30,.99),(60,1)]),('StandUp',[(1,1),(18,0)])]:
        action=bpy.data.actions.new(act);rig.animation_data.action=action
        for frame,v in poses:
            for p in rig.pose.bones:
                p.rotation_mode='XYZ';p.rotation_euler=(0,0,0);p.location=(0,0,0)
                if act=='Walk':
                    q=1 if p.name.endswith('L') else -1
                    if p.name.startswith('Thigh'):p.rotation_euler.x=q*v
                    if p.name.startswith('Arm'):p.rotation_euler.x=-q*v*.55
                    if p.name.startswith('Shin'):p.rotation_euler.x=max(0,-q*v)*.9
                elif act=='Idle' and p.name=='Spine':p.rotation_euler.x=v
                elif act in ('SitDown','StandUp','Study'):
                    if p.name=='Hip':p.location.y=-.34*v
                    if p.name.startswith('Thigh'):p.rotation_euler.x=-1.37*v
                    if p.name.startswith('Shin'):p.rotation_euler.x=1.4*v
                    if p.name.startswith('Arm'):p.rotation_euler.x=-.42*v
                    if p.name.startswith('Forearm'):p.rotation_euler.x=-.71*v
                    if p.name=='Spine':p.rotation_euler.x=.075*v
                p.keyframe_insert('rotation_euler',frame=frame,group=p.name)
                if p.name=='Hip':p.keyframe_insert('location',frame=frame,group=p.name)
        action.use_fake_user=True
        actions.append(action)
    rig.animation_data.action=actions[0];bpy.context.scene.frame_set(1)
    bpy.context.scene.camera=camera('Avatar_portrait',(2.1,1.34,-3),(0,.96,0),48)
    studio.export('avatar-base')

if __name__=='__main__':
    ops=(avatar,) if '--avatar' in sys.argv else (lambda:cabin(3),lambda:cabin(12)) if '--cabins' in sys.argv else (lambda:cabin(3),lambda:cabin(12),ticket,exterior,avatar)
    for op in ops:
        op()
