"""Retarget the existing one-draw-call armature and bake local joint motion."""
import math
from collections import defaultdict
import bpy
from mathutils import Vector,Matrix
from studio_geometry import bco,web,Mesh,material,rgb
from toilet_pose import STANDING_FORWARD, SEATED_FORWARD

def wv(co):return Vector((co.x,co.z,-co.y))
def bv(p):return Vector(bco(p))

def raised(y):
    if y<=.15:return y
    if y>=.81:return y+.12
    return y+.12*(y-.15)/.66

def prepare(rig,body):
    # Lengthen the existing shins and thighs while keeping the original sole
    # geometry and matching bone rest positions, vertex weights and materials.
    for v in body.data.vertices:v.co.z=raised(v.co.z)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones=rig.data.edit_bones
    for b in bones:
        h=b.head.copy();t=b.tail.copy()
        h.z=raised(h.z);t.z=raised(t.z)
        b.head=h;b.tail=t
    for suffix in ['L','R']:
        ankle=bones['Shin'+suffix].tail.copy()
        foot=bones.new('Foot'+suffix);foot.head=ankle;foot.tail=ankle+bv((0,-.042,-.163));foot.parent=bones['Shin'+suffix]
        wrist=bones['Forearm'+suffix].tail.copy()
        hand=bones.new('Hand'+suffix);hand.head=wrist;hand.tail=wrist+bv((0,-.086,-.027));hand.parent=bones['Forearm'+suffix]
    bpy.ops.object.mode_set(mode='OBJECT')
    adjacency=defaultdict(list)
    for e in body.data.edges:
        a,b=e.vertices;adjacency[a].append(b);adjacency[b].append(a)
    unseen=set(range(len(body.data.vertices)))
    while unseen:
        start=unseen.pop();todo=[start];island=[start]
        while todo:
            for v in adjacency[todo.pop()]:
                if v in unseen:unseen.remove(v);todo.append(v);island.append(v)
        low=min(body.data.vertices[i].co.z for i in island)
        high=max(body.data.vertices[i].co.z for i in island)
        if low<.02 and high<.16:
            suffix='L' if body.data.vertices[start].co.x<0 else 'R'
            body.vertex_groups['Shin'+suffix].remove(island)
            new=body.vertex_groups.get('Foot'+suffix) or body.vertex_groups.new(name='Foot'+suffix)
            new.add(island,1,'REPLACE')
    palette=body.data.materials[0]
    color=rgb('bd9076')
    for suffix in ['L','R']:
        m=Mesh();head=wv(rig.data.bones['Hand'+suffix].head_local)
        m.orb(tuple(head+Vector((0,-.039,-.015))),(.048,.077,.028),palette,12,8)
        part=m.finish('HandMesh'+suffix)
        group=part.vertex_groups.new(name='Hand'+suffix);group.add(list(range(len(part.data.vertices))),1,'REPLACE')
        layer=part.data.color_attributes.new(name='Palette',type='FLOAT_COLOR',domain='CORNER')
        for elem in layer.data:elem.color=color
        bpy.ops.object.select_all(action='DESELECT');body.select_set(True);part.select_set(True)
        bpy.context.view_layer.objects.active=body;bpy.ops.object.join()
    bpy.context.view_layer.update()

def two_link(h,a,l1,l2,pole):
    vec=a-h
    d=min(max(vec.length,abs(l1-l2)+.00005),l1+l2-.00005)
    axis=vec.normalized()
    offset=pole-axis*pole.dot(axis)
    if offset.length<1e-6:offset=Vector((1,0,0))
    along=(l1*l1-l2*l2+d*d)/(2*d)
    k=h+axis*along+offset.normalized()*math.sqrt(max(0,l1*l1-along*along))
    return k,h+axis*d

def mix(a,b,t):return a+(b-a)*t
def ease(t):return t*t*(3-2*t)

def make_pose(rig,kind,v,phase=0,walk=False,align=0,style=None,figure=None):
    bones=rig.data.bones
    absolute={}
    rests={b.name:(wv(b.head_local),wv(b.tail_local)) for b in bones}
    def aim(name,h,t):
        b=bones[name];base=b.matrix_local.to_quaternion()
        rest=(b.tail_local-b.head_local).normalized();toward=bv(t-h).normalized()
        rot=rest.rotation_difference(toward)@base
        absolute[name]=Matrix.Translation(bv(h))@rot.to_matrix().to_4x4()
    def root_y(matrix,point): return wv(matrix @ bv(point))
    hip,hiptip=rests['Hip']
    settle={'CHAIR':.641,'TOILET_SEATED':.624,'SQUAT':.353}.get(kind,hip.y-.012)
    if style and kind in ('CHAIR','TOILET_SEATED'):settle=.566 if kind=='CHAIR' else .554
    compact=figure and figure['short']
    if figure:
        settle={'CHAIR':figure['sit'],'TOILET_SEATED':figure['sit']-.013,'SQUAT':max(.26,hip.y*.54)}.get(kind,hip.y)
    pelvis=Vector((0,mix(hip.y-(0 if figure else .012),settle,v),0))
    # The WC starts in front of the bowl. Settle backwards onto its anterior
    # arch while leaving the existing world-space desk and foot contacts fixed.
    wc_origin = STANDING_FORWARD if kind=='TOILET_SEATED' else 0
    if wc_origin:pelvis.z=(wc_origin-SEATED_FORWARD)*v
    if walk:pelvis.y+=-.039+.017*(1-math.cos(phase*2))*.5
    if style:
        if walk:
            pelvis.x=.025*math.sin(phase)
            pelvis.y=hip.y-(.091 if style=='Walk' else .036)+.048*math.sin(phase)**2
            if style=='CabinWalk':
                pelvis.x=.014*math.sin(phase)
                pelvis.y=hip.y-.070+.034*math.sin(phase)**2
        elif not kind:pelvis.y-=.003*(1-math.cos(phase))
    if figure and walk:
        amount=figure['stride']*(.82 if style=='CabinWalk' else 1)
        if style=='Turn':amount=.2
        sink=(hip.y-.09)-math.sqrt((hip.y-.09)**2-(amount*.25)**2)
        pelvis.y=hip.y-sink-.005+(.016 if compact else .021)*math.sin(phase)**2
        pelvis.x=(.021 if compact else .011)*math.sin(phase)
    aim('Hip',pelvis,pelvis+(hiptip-hip))
    if style and walk:absolute['Hip']@=Matrix.Rotation(.11*math.cos(phase),4,'Y')
    # Tilt torso toward the writing surface and let shoulders follow the spine.
    st,sp=rests['Spine'];st=pelvis+(st-hip)
    lean=(.115 if kind=='CHAIR' else .14 if kind=='TOILET_SEATED' else .36)*v
    lean+=.008*math.sin(phase)
    if style=='CabinSitDown':lean+=.16*math.sin(math.pi*v)
    spinevec=Vector((.042*align,math.cos(lean),-math.sin(lean))).normalized()*(sp-rests['Spine'][0]).length
    aim('Spine',st,st+spinevec)
    if style and walk:absolute['Spine']@=Matrix.Rotation(-.12*math.cos(phase),4,'Y')
    spine_delta=absolute['Spine']@bones['Spine'].matrix_local.inverted()
    hh,ht=rests['Head'];hh=root_y(spine_delta,hh)
    headvec=Vector((0,math.cos(.10*v),-math.sin(.10*v)))*(ht-rests['Head'][0]).length
    aim('Head',hh,hh+headvec)
    absolute['Head']@=Matrix.Rotation(.18*align,4,'Y')
    for suffix,s in [('L',-1),('R',1)]:
        thigh='Thigh'+suffix;shin='Shin'+suffix;foot='Foot'+suffix
        ah,ak=rests[thigh];bk,aa=rests[shin];baseh=pelvis+(ah-hip)
        fx,fz,pad={'CHAIR':(.154,-.338,0),'TOILET_SEATED':(.185,-.312,0),'SQUAT':(.216,-.19,.055)}.get(kind,(abs(aa.x),aa.z,0))
        if style and kind in ('CHAIR','TOILET_SEATED'):fz=-.274
        fz+=wc_origin
        # Transfer weight one foot at a time. Changing the planted x/z
        # directly while the pelvis lowers produces a skating motion.
        step=max(0,min(1,(v-(.04 if s<0 else .34))/.39)) if kind else 0
        placed=ease(step)
        ankle=Vector((mix(aa.x,s*fx,placed),aa.y-.012+placed*pad+.081*math.sin(math.pi*step)**2,mix(aa.z,fz,placed)))
        if align and s==1:
            ankle.y+=.026*align
            ankle.z-=.028*align
        if walk:
            stride=phase+(math.pi if s==1 else 0)
            ankle.z-=.226*math.sin(stride);ankle.y+=.072*max(0,math.cos(stride))
            if style:
                u=(stride/math.tau)%1
                swing=max(0,(u-.5)*2)
                strideLength=.055 if style=='Turn' else .28
                if style=='CabinWalk':strideLength=.23
                ankle.z=aa.z+strideLength*((4*u-1) if u<.5 else math.cos(math.pi*swing))
                ankle.y=aa.y-.012+.097*math.sin(math.pi*swing)**2
                if style=='CabinWalk':ankle.y=aa.y-.012+.062*math.sin(math.pi*swing)**2
        if figure:
            ankle.y+=.012
            if walk:
                ankle.z=aa.z+amount*.25*((4*u-1) if u<.5 else math.cos(math.pi*swing))
                ankle.y=aa.y+(.043 if compact else .068)*math.sin(math.pi*swing)**2
            elif kind:
                ankle.z=mix(aa.z,wc_origin-(.233 if compact else .297),placed)
                ankle.y+=placed*max(0,settle-hip.y+.094)
                ankle.x=mix(aa.x,s*max(fx,abs(aa.x)),placed)
        k,ankle=two_link(baseh,ankle,(ak-ah).length,(aa-bk).length,Vector((s*(.29 if kind=='SQUAT' else .035),0,-1)))
        aim(thigh,baseh,k);aim(shin,k,ankle)
        fh,ft=rests[foot];aim(foot,ankle,ankle+ft-fh)
        arm='Arm'+suffix;fore='Forearm'+suffix;hand='Hand'+suffix
        sh,el=rests[arm];eb,wr=rests[fore]
        shoulder=root_y(spine_delta,sh)
        neutral=root_y(spine_delta,wr)
        if walk:neutral.z+=s*.172*math.sin(phase)
        if style and walk:
            neutral.z=shoulder.z-.035-s*(.05 if style=='Turn' else .18)*math.cos(phase)
            neutral.y+=.05+.03*math.sin(phase)**2
            if style=='CabinWalk':
                neutral.z=shoulder.z-.025-s*.135*math.cos(phase)
                neutral.x*=.91
        if figure and walk:
            neutral.z=wr.z-s*(.034 if style=='Turn' else .074 if compact else .139)*math.cos(phase)
            neutral.y=shoulder.y+(wr.y-sh.y)+.047+.011*math.sin(phase)**2
        # Wrists lead into the writing surface; palms extend forward from them.
        hand_y=.800 if kind=='CHAIR' else .795 if kind=='TOILET_SEATED' else .562
        desk=Vector((s*.199,hand_y+.040,-.421 if kind!='SQUAT' else -.391))
        desk.z+=wc_origin
        if style and kind:
            if kind=='CHAIR':desk.z=-.36
            desk.x+=.033*math.sin(phase*2) if s>0 else 0
            desk.y+=.013*math.sin(phase*4+s)
            if style=='Read':desk.y+=.09
            if style=='Type':desk.z+=.025*math.cos(phase*4+s)
            if style=='CabinSitDown':
                desk.x=s*.165
                desk.z=-.25
                desk.y-=.092
        if compact and kind:
            desk.x+=s*.088
            desk.z-=.024
        wrist=neutral.lerp(desk,v)
        elbow,wrist=two_link(shoulder,wrist,(el-sh).length,(wr-eb).length,Vector((s*.48,-.88,.67)))
        aim(arm,shoulder,elbow);aim(fore,elbow,wrist)
        wh,wt=rests[hand];end=(wt-wh).lerp(Vector((0,-.029,-.085)),v)
        aim(hand,wrist,wrist+end)
    return absolute

def animate(doc):
    rig=bpy.data.objects['Study_rig'];body=bpy.data.objects['Avatar_body']
    rig.animation_data_clear()
    for action in list(bpy.data.actions):bpy.data.actions.remove(action)
    prepare(rig,body);rig.animation_data_create()
    fps=24;bpy.context.scene.render.fps=fps;bpy.context.scene.frame_start=0
    clips=[('Idle',None,'idle',48),('Walk',None,'walk',24),('Align',None,'align',8)]
    for typ,names,steps in [('CHAIR',('SitDown','Study','StandUp'),22),('TOILET_SEATED',('ToiletSitDown','ToiletStudy','ToiletStandUp'),24),('SQUAT',('SquatDown','SquatStudy','SquatUp'),30)]:
        clips.extend([(names[0],typ,'in',steps),(names[1],typ,'rest',48),(names[2],typ,'out',steps)])
    specs={}
    for name,typ,mode,count in clips:
        action=bpy.data.actions.new(name);rig.animation_data.action=action
        frames=sorted(set([0,count]+list(range(0,count+1,2 if mode not in ('idle','rest') else 6))))
        prev={}
        for idx in frames:
            t=idx/count;phase=math.tau*t
            p=ease(t) if mode=='in' else 1-ease(t) if mode=='out' else 1 if mode=='rest' else 0
            mats=make_pose(rig,typ,p,phase if mode in ('idle','rest','walk') else 0,mode=='walk',math.sin(math.pi*t) if mode=='align' else 0)
            for pb in rig.pose.bones:
                nameb=pb.name;b=pb.bone
                local=(mats[pb.parent.name]@pb.parent.bone.matrix_local.inverted()@b.matrix_local) if pb.parent else b.matrix_local
                base=local.inverted()@mats[nameb]
                loc,quat,scale=base.decompose()
                if nameb in prev:quat.make_compatible(prev[nameb])
                prev[nameb]=quat.copy()
                pb.location=loc;pb.rotation_mode='QUATERNION';pb.rotation_quaternion=quat
                pb.keyframe_insert(data_path='location',frame=idx,group=nameb)
                pb.keyframe_insert(data_path='rotation_quaternion',frame=idx,group=nameb)
        action.use_fake_user=True
        specs[name]={'seconds':round(count/fps,6),'mode':mode,'poseType':typ,'loop':mode in ('idle','rest','walk')}
    rig.animation_data.action=bpy.data.actions['Idle'];bpy.context.scene.frame_set(0)
    doc.update(clips=specs,forward=[0,0,-1],feetOrigin=[0,0,0],rootMotion='in-place; world position is owned by the application',
               contactBones={'pelvis':'Hip','soles':['FootL','FootR'],'hands':['HandL','HandR']})
