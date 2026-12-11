"""Bound the deepest continuous contact of a convex pelvis mesh on a toilet rim."""
import argparse
import json
from pathlib import Path
import numpy as np
from verify_cinematic import GLB
from verify_seat_ring import pull

def survives(triangle, normals, offsets, depth):
    polygon=list(triangle)
    for normal,offset in zip(normals,offsets):
        clipped=[]
        for a,b in zip(polygon,polygon[1:]+polygon[:1]):
            left=offset-normal@a-depth
            right=offset-normal@b-depth
            if left>=0:clipped.append(a)
            if (left>=0)!=(right>=0):clipped.append(a+(b-a)*left/(left-right))
        polygon=clipped
        if not polygon:return False
    return True

def solve(avatar_path,room_path,report_path):
    avatar,room=GLB(avatar_path),GLB(room_path)
    fixture=room.names['CafeSeat_01']
    seat=room.g['nodes'][fixture]
    enamel=next(p for p in room.g['meshes'][seat['mesh']]['primitives'] if room.g['materials'][p['material']]['name']=='Toilet lid pearl enamel')
    positions,indices=pull(room,fixture,enamel)
    ring=positions[indices].astype(float)
    ring=ring[(ring[:,:,1].min(1)>.469)&(ring[:,:,1].max(1)<.519)]
    world=room.transforms()
    pose=room.names.get('PoseRoot_01',fixture)
    origin=(np.linalg.inv(world[fixture])@world[pose][:,3])[:3]
    rig=avatar.g['skins'][0]
    bind=avatar.acc(rig['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    skin_node=next(n for n in avatar.g['nodes'] if 'skin' in n)
    primitive=avatar.g['meshes'][skin_node['mesh']]['primitives'][0]
    rest,faces=pull(avatar,0,primitive)
    attrs=primitive['attributes'];joints=avatar.acc(attrs['JOINTS_0']).astype(int);weights=avatar.acc(attrs['WEIGHTS_0'])
    hip=rig['joints'].index(avatar.names['Hip'])
    faces=faces[np.all((joints[:,0]==hip)[faces],axis=1)]
    assert np.allclose(weights[np.unique(faces),0],1)
    clip=next(c for c in avatar.g['animations'] if c['name']=='ToiletStudy')
    body=avatar.sample(clip,1)[rig['joints'][hip]]@bind[hip]
    points=(np.column_stack((rest,np.ones(len(rest))))@body.T)[:,:3]+origin
    skin=points[faces]
    pivot=np.unique(np.round(skin.reshape(-1,3),7),axis=0).mean(0)
    at=skin[:,0];out=np.cross(skin[:,1]-at,skin[:,2]-at);area=np.linalg.norm(out,axis=1)
    at=at[area>1e-10];out=out[area>1e-10]/area[area>1e-10,None]
    out*=np.where(np.einsum('ij,ij->i',out,at-pivot)>=0,1,-1)[:,None]
    offsets=np.einsum('ij,ij->i',out,at)
    convex_error=max(0,float((skin.reshape(-1,3)@out.T-offsets).max()))
    assert convex_error<1e-6
    maximum=0.;candidates=0
    for tri in ring:
        margins=offsets-tri@out.T
        upper=margins.max(0).min()
        if upper<=maximum:continue
        active=margins.min(0)<upper
        if not survives(tri,out[active],offsets[active],maximum):continue
        candidates+=1
        lo,hi=maximum,upper
        while hi-lo>1e-8:
            mid=(lo+hi)/2
            if survives(tri,out[active],offsets[active],mid):lo=mid
            else:hi=mid
        maximum=max(maximum,lo)
    report={'avatarSha256':avatar.sha,'louvreSha256':room.sha,'clip':'ToiletStudy','seconds':1,'ringTriangles':len(ring),'pelvisSupportingPlanes':len(out),'maximumConvexityResidualM':convex_error,'strictlyImprovingRingCandidates':candidates,'continuousContactDepthLowerMm':maximum*1000,'continuousContactDepthUpperMm':(maximum+1e-8+convex_error)*1000,
            'method':'Every real rim triangle is clipped by all inward-offset supporting halfspaces of the verified convex pelvis. Bisection bounds the largest feasible inward offset over the full ring surface. This supplements finite sampling at the stable hold and does not interpolate time.'}
    report_path.write_bytes((json.dumps(report,indent=2)+'\n').encode('utf8'))
    print(json.dumps(report))

if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('avatar',type=Path);cli.add_argument('room',type=Path);cli.add_argument('report',type=Path)
    args=cli.parse_args();solve(args.avatar,args.room,args.report)
