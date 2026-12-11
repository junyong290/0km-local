"""Model occupied fixture contacts on the existing café and Louvre assemblies."""
import math
import bpy,bmesh
from studio_geometry import Mesh,web,bco,empty,material
from upgrade_aircraft import band,cushion,adopt
from mathutils import Vector
from toilet_pose import STANDING_FORWARD, SEATED_FORWARD

def ellipse(rx,rz,y,zoff=0,n=56):
    return [(math.cos(i*math.tau/n)*rx,y,zoff+math.sin(i*math.tau/n)*rz) for i in range(n)]

def board(m,p,hw,hd,ht,mat):
    cushion(m,p[0],p[1],p[2],hw,hd,ht,mat)

def toilet(squat):
    m=Mesh()
    glazed=material('Warm glazed porcelain','ece7d9',.23,.08)
    inner=material('Basin interior glaze','9cafab',.265,.11)
    water=material('Mineral waterline','425e5d',.13,.42)
    oak=material('Toilet lid pearl enamel','dedbcf',.33,.05)
    metal=material('Champagne actuator brass','b29365',.32,.62)
    tread=material('Limestone grip flutes','b3a796',.74)
    if squat:
        # A genuinely open inset pan and two grip platforms leave space for
        # the heels and the forward-facing knees. All dimensions are metres.
        band(m,[ellipse(.155,.342,.019,-.039),ellipse(.163,.351,.052,-.039),ellipse(.123,.308,.071,-.039),ellipse(.098,.256,.042,-.045),ellipse(.068,.205,.015,-.048)],glazed,False)
        band(m,[ellipse(.070,.209,.016,-.048),ellipse(.054,.176,.012,-.048)],inner,False)
        m.poly(ellipse(.054,.174,.013,-.048),[tuple(range(56))],water)
        for s in [-1,1]:
            board(m,(s*.216,.029,-.269),.087,.211,.026,glazed)
            for j in range(9):
                m.rod((s*.216-.064,.054,-.425+j*.038),(s*.216+.064,.054,-.425+j*.038),.0043,tread,n=6)
        band(m,[ellipse(.141,.114,.045,-.263),ellipse(.119,.100,.133,-.277),ellipse(.096,.081,.166,-.286)],glazed)
    else:
        band(m,[ellipse(.18,.218,.010,.040),ellipse(.195,.240,.084,.038),ellipse(.151,.203,.216,.030),ellipse(.166,.229,.286,.022)],glazed)
        band(m,[ellipse(.156,.216,.233),ellipse(.233,.318,.297,-.010),ellipse(.291,.372,.383,-.020),ellipse(.302,.382,.443,-.023),ellipse(.281,.358,.476,-.025),ellipse(.229,.289,.458,-.026)],glazed,False)
        band(m,[ellipse(.229,.289,.459,-.026),ellipse(.191,.243,.390,-.029),ellipse(.117,.153,.307,-.04),ellipse(.057,.095,.291,-.04)],inner,False)
        m.poly(ellipse(.058,.096,.292,-.04),[tuple(range(56))],water)
        band(m,[ellipse(.291,.374,.473,-.028),ellipse(.294,.376,.495,-.028),ellipse(.280,.361,.510,-.028),ellipse(.220,.281,.507,-.033),ellipse(.211,.273,.483,-.034),ellipse(.221,.287,.472,-.033)],oak,False)
        board(m,(0,.638,.321),.236,.086,.211,glazed)
        board(m,(0,.851,.321),.246,.094,.016,oak)
        m.rod((.099,.866,.328),(.099,.875,.328),.036,metal,n=18)
        for x in [-.122,.122]:m.rod((x,.474,.224),(x,.518,.228),.022,metal,n=10)
    return m

def split_floor(ob):
    mat='Baked contact shadows on '
    source=ob.data
    indices={i for i,m in enumerate(source.materials) if m and m.name.startswith(mat)}
    if not indices:raise RuntimeError('Missing baked floor surface: '+ob.name)
    def trim(mesh,keep):
        bm=bmesh.new();bm.from_mesh(mesh)
        remove=[f for f in bm.faces if (f.material_index in indices)!=keep]
        bmesh.ops.delete(bm,geom=remove,context='FACES');bm.to_mesh(mesh);bm.free();mesh.update()
    floor=source.copy();trim(floor,True);trim(source,False)
    if len(floor.polygons)<1:raise RuntimeError('No physical shadow receiver')
    receiver=bpy.data.objects.new('Room_ShadowReceiver_Floor',floor);bpy.context.collection.objects.link(receiver)
    receiver['shadowRole']='receiver';return receiver.name

def remodel(name,doc):
    booths=name=='louvre-secret-study'
    receiver=split_floor(bpy.data.objects['Gallery_stone_and_lighting' if booths else 'Interior_and_landscape'])
    feet=Mesh();dark=material('Compressed felt furniture pads','423e35',.93)
    metal=material('Smoked bronze skirting','806d50',.39,.44)
    step=.055
    fixtures={}
    for i,s in enumerate(doc['seats'],1):
        x,old_y,z=s['sit'];direction=-1 if abs(s['yaw'])<.1 else 1
        squat=booths and i>=28
        typ='SQUAT' if squat else 'TOILET_SEATED' if booths else 'CHAIR'
        if booths:
            if typ not in fixtures:
                node=adopt(s['seatNode'],toilet(squat))
                fixtures[typ]=node.data
            else:
                node=bpy.data.objects[s['seatNode']]
                previous=node.data
                node.data=fixtures[typ]
                if not previous.users:bpy.data.meshes.remove(previous)
            node['seatPoseType']=typ
            desk=bpy.data.objects[s['deskNode']]
            # Extend the near edge of the original desk toward the hands.
            for v in desk.data.vertices:v.co.y*=1.32
            if squat:
                desk.location.z=.530
                anchor=bpy.data.objects[s['sitAnchor']];anchor.location.z=.235
                cam=bpy.data.objects[s['studyCamera']];cam.location.z=.954
                look=bpy.data.objects[s['lookTarget']];look.location.z=.836
                cam.rotation_euler=(look.location-cam.location).to_track_quat('-Z','Y').to_euler()
                s.update(sit=web(anchor.location),camera=web(cam.location),look=web(look.location))
        else:
            for dx in [-.253,.253]:
                for dz in [-.249,.249]:
                    feet.rod((x+dx,.003,z+dz),(x+dx,.019,z+dz),.026,dark,.025,n=8)
        fx,fz,hp={'CHAIR':(.154,.417,.00),'TOILET_SEATED':(.185,.391,.0),'SQUAT':(.216,.269,step)}[typ]
        hand_y=.54 if squat else .80
        s['seatPoseType']=typ;s['poseRoot']=[x,0,z]
        s['footContacts']=[[round(x+a*fx,5),hp,round(z+direction*fz,5)] for a in [-1,1]]
        s['pelvisContact']=[x,.235 if squat else .505 if booths else .52,z]
        if booths:
            if typ=='TOILET_SEATED':
                s['poseRoot'][2]=round(z+direction*STANDING_FORWARD,5)
                s['pelvisContact'][2]=round(z+direction*SEATED_FORWARD,5)
            start=empty('PoseRoot_'+str(i).zfill(2),s['poseRoot'],{'seatId':s['seatId'],'seatPoseType':typ})
            s['poseRootNode']=start.name
        s['handContacts']=[[round(x+a*.199,5),hand_y,round(z+direction*(.458 if squat else .492),5)] for a in [-1,1]]
        s['contactNodes']=[]
        for role,pos in [('Pelvis',s['pelvisContact']),('FootL',s['footContacts'][0]),('FootR',s['footContacts'][1]),('HandL',s['handContacts'][0]),('HandR',s['handContacts'][1])]:
            marker=empty('Pose_'+role+'_'+str(i).zfill(2),pos,{'seatId':s['seatId'],'contact':role,'seatPoseType':typ})
            s['contactNodes'].append(marker.name)
    width=11.40;depth=11.39 if booths else 7.40
    for sign in [-1,1]:
        feet.box((width*sign,.067,0),(.036,.115,depth*2),metal)
        feet.box((0,.067,depth*sign),(width*2,.115,.036),metal)
    feet.finish('Room_GroundingDetails')
    doc['shadow']={'receiveNodes':[receiver],
        'staticOcclusion':'packed floor texture baked from the exact furniture layout',
        'floorY':0,'sunOffset':[5.5,10.0,-5.5],'localShadowRadius':7.8,'bias':-.00025,'normalBias':.018}
    doc['poseTypes']={'CHAIR':30} if not booths else {'TOILET_SEATED':27,'SQUAT':3}
