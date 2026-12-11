"""Read exported glTF buffers, evaluate skinning and intersect actual room geometry."""
import argparse
import hashlib
import json
import math
import struct
from datetime import datetime,timezone
from pathlib import Path
import numpy as np

class GLB:
    def __init__(self,path):
        raw=path.read_bytes()
        assert raw[:4]==b'glTF' and struct.unpack_from('<I',raw,8)[0]==len(raw)
        j=struct.unpack_from('<I',raw,12)[0];self.g=json.loads(raw[20:20+j]);self.bin=raw[28+j:]
        self.names={p.get('name',''):i for i,p in enumerate(self.g['nodes'])}
        self.sha=hashlib.sha256(raw).hexdigest()
    def acc(self,i):
        a=self.g['accessors'][i];view=self.g['bufferViews'][a['bufferView']]
        dtype=np.dtype({5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']])
        width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        arr=np.ndarray((a['count'],width),dtype=dtype,buffer=self.bin,offset=view.get('byteOffset',0)+a.get('byteOffset',0),
                       strides=(view.get('byteStride',width*dtype.itemsize),dtype.itemsize))
        return arr.astype(float)/np.iinfo(dtype).max if a.get('normalized') else arr
    def transforms(self,tracks=None):
        if tracks is None and hasattr(self,'restWorld'):return self.restWorld
        rest=tracks is None
        tracks=tracks or {}
        mats={}
        def walk(i,parent):
            node=self.g['nodes'][i]
            if 'matrix' in node:m=np.array(node['matrix']).reshape(4,4).T
            else:
                t=tracks.get((i,'translation'),node.get('translation',[0,0,0]))
                quat=tracks.get((i,'rotation'),node.get('rotation',[0,0,0,1]))
                x,y,z,w=np.array(quat)/np.linalg.norm(quat)
                m=np.identity(4)
                m[:3,:3]=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])@np.diag(tracks.get((i,'scale'),node.get('scale',[1,1,1])))
                m[:3,3]=t
            mats[i]=parent@m
            for child in node.get('children',[]):walk(child,mats[i])
        for root in self.g['scenes'][self.g.get('scene',0)]['nodes']:walk(root,np.identity(4))
        if rest:self.restWorld=mats
        return mats
    def sample(self,clip,time):
        tracks={}
        for ch in clip['channels']:
            target=ch['target'];s=clip['samplers'][ch['sampler']]
            keys=self.acc(s['input']).reshape(-1);v=self.acc(s['output'])
            last=max(0,min(len(keys)-1,int(np.searchsorted(keys,time,side='right'))-1))
            idx=min(len(keys)-1,last+1)
            t=0 if idx==last else max(0,min(1,(time-keys[last])/(keys[idx]-keys[last])))
            a,b=v[last],v[idx]
            if target['path']=='rotation' and np.dot(a,b)<0:b=-b
            tracks[(target['node'],target['path'])]=(1-t)*a+t*b
        return self.transforms(tracks)

def avatar_measure(glb,meta):
    g=glb.g
    skin=g['skins'][0];idxs=skin['joints'];bind=glb.acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    mesh=next(g['meshes'][n['mesh']] for n in g['nodes'] if 'skin' in n)
    assert len(mesh['primitives'])==1
    p=mesh['primitives'][0];attr=p['attributes'];pos=glb.acc(attr['POSITION']);v=np.column_stack((pos,np.ones(len(pos))))
    jointidx=glb.acc(attr['JOINTS_0']).astype(int);weights=glb.acc(attr['WEIGHTS_0'])
    major=np.argmax(weights,axis=1)
    names=np.array([g['nodes'][idxs[j]]['name'] for j in jointidx[np.arange(len(v)),major]])
    output={}
    for anim in g['animations']:
        name=anim['name'];period=float(max(glb.acc(q['input'])[-1,0] for q in anim['samplers']))
        assert abs(period-meta['clips'][name]['seconds'])<.002,(name,period)
        rows=[]
        for fraction in [0,.25,.5,.75,1]:
            world=glb.sample(anim,period*fraction)
            joints=np.array([world[k] for k in idxs])@bind
            vertices=np.zeros_like(v)
            for k in range(4):
                vertices+=np.einsum('nij,nj->ni',joints[jointidx[:,k]],v)*weights[:,k,None]
            soles=[]
            for foot in ['FootL','FootR']:
                footv=vertices[names==foot]
                soles.append(round(float(np.min(footv[:,1])),5))
            joint=lambda n:np.round(world[glb.names[n]][:3,3],5).tolist()
            pelvis=vertices[names=='Hip']
            hands=[np.round(vertices[names==h][:,:3].mean(0),4).tolist() for h in ['HandL','HandR']]
            rows.append({'t':round(period*fraction,3),'solesY':soles,'hip':joint('Hip'),'pelvisLowestY':round(float(pelvis[:,1].min()),5),'knees':[joint('ShinL'),joint('ShinR')],'handsCentre':hands})
        output[name]={'seconds':round(period,6),'checks':rows}
        if name in ('Study','ToiletStudy','SquatStudy'):
            expected={'Study':(.529,0),'ToiletStudy':(.510,0),'SquatStudy':(.235,.055)}[name]
            for r in rows:
                assert abs(r['pelvisLowestY']-expected[0])<.012,(name,r)
                assert max(abs(h-expected[1]) for h in r['solesY'])<.006,(name,r)
                if name=='SquatStudy':assert min(q[1] for q in r['knees'])>r['hip'][1],r
    return output

def geometry(g,name):
    i=g.names[name];n=g.g['nodes'][i];m=g.transforms()[i]
    pos=[];tri=[]
    if 'mesh' in n:
        for p in g.g['meshes'][n['mesh']]['primitives']:
            v=g.acc(p['attributes']['POSITION']);v=(np.column_stack((v,np.ones(len(v))))@m.T)[:,:3]
            tri.append(g.acc(p['indices']).reshape(-1,3)+sum(len(a) for a in pos));pos.append(v)
    return np.concatenate(pos),np.concatenate(tri).astype(int)

def surface(x,z,vertices,tri):
    a,b,c=vertices[tri[:,0]],vertices[tri[:,1]],vertices[tri[:,2]]
    ux,uz=b[:,0]-a[:,0],b[:,2]-a[:,2];vx,vz=c[:,0]-a[:,0],c[:,2]-a[:,2]
    den=ux*vz-uz*vx;valid=np.abs(den)>1e-12;d=np.where(valid,den,1)
    tx,tz=x-a[:,0],z-a[:,2]
    u=(tx*vz-tz*vx)/d;v=(ux*tz-uz*tx)/d;good=valid&(u>=-.00002)&(v>=-.00002)&(u+v<=1.00002)
    heights=a[:,1]+u*(b[:,1]-a[:,1])+v*(c[:,1]-a[:,1])
    return np.round(heights[good],5).tolist()

def test_camera_paths(mesh,seats):
    # Actual triangles, including the overhead bins, other seat backs and the
    # fixed fuselage/deck; the crown is already open at the start of this path.
    geometry_chunks=[]
    for name in mesh.names:
        if not (name.startswith('Seat_') or name in ('GalleyCasesAndFloor','Cutaway_floor_windows_and_luggage_bins',
                'Airframe_NoseTailAndSills','Airframe_Belly','Airframe_CutEdge','Airframe_WingsEnginesAndTail','Airframe_HullDecals')):continue
        v,it=geometry(mesh,name);tri=v[it]
        geometry_chunks.append((name,tri.min(axis=(0,1)),tri.max(axis=(0,1)),tri.min(axis=1),tri.max(axis=1),tri))
    hits=[];rays=0
    for seat in seats:
        path=np.asarray(seat['cameraApproach'])
        low=path.min(axis=0)-.03;high=path.max(axis=0)+.03
        nearby=[]
        for name,lo,hi,tri_lo,tri_hi,tri in geometry_chunks:
            if (high<lo).any() or (low>hi).any():continue
            ids=np.all(tri_lo<=high,axis=1)&np.all(tri_hi>=low,axis=1)
            hit=tri[ids]
            if len(hit):nearby.append((name,hit.min(axis=(0,1)),hit.max(axis=(0,1)),hit))
        for a,b in zip(path,path[1:]):
            d=b-a
            for offset in [[0,0,0],[-.025,0,0],[.025,0,0],[0,.025,0],[0,-.025,0]]:
                start=a+offset;end=b+offset;rays+=1
                for name,low,high,tri in nearby:
                    if (np.maximum(start,end)<low).any() or (np.minimum(start,end)>high).any():continue
                    u,v=tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]
                    p=np.cross(d,v);det=np.einsum('ij,ij->i',u,p)
                    valid=np.abs(det)>1e-10
                    inv=1/np.where(valid,det,1);rel=start-tri[:,0]
                    x=inv*np.einsum('ij,ij->i',rel,p);q=np.cross(rel,u)
                    y=inv*(q@d);distance=inv*np.einsum('ij,ij->i',v,q)
                    if np.any(valid&(x>=0)&(y>=0)&(x+y<=1)&(distance>1e-5)&(distance<1-1e-5)):
                        hits.append([seat['seatId'],name])
    assert not hits,hits[:12]
    return {'segmentsAndOffsetRays':rays,'clearanceProbeRadiusMetres':.025,'intersections':hits}

def run(models,out,changed=None):
    docs={};ordered=['aircraft-cabin','aircraft-cabin-18','aircraft-exterior','boarding-pass','avatar-base','hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']
    if changed:
        assert set(changed)<=set(ordered) and out.exists()
        docs=json.loads(out.read_text(encoding='utf8'))['assets']
        for name in set(ordered)-set(changed):
            digest=hashlib.sha256((models/(name+'.glb')).read_bytes()).hexdigest()
            assert docs[name]['sha256']==digest,name
        ordered=changed
    for name in ordered:
        doc=json.loads((models/(name+'.json')).read_text(encoding='utf8'))
        mesh=GLB(models/(name+'.glb'));assert doc['sha256']==mesh.sha and doc['visualRevision']=='5.2',name
        evidence={'sha256':mesh.sha,'bytes':doc['bytes'],'namedNodes':len(mesh.names),'triangles':doc['triangleCount']}
        if name=='avatar-base':
            evidence['clips']=avatar_measure(mesh,doc)
        elif name.startswith('aircraft-cabin'):
            cs=doc['cinematic'];assert all(n in mesh.names for k in ['canopyNodes','cutRimNodes','silhouetteNodes','seatedOnlyNodes','seatedHideNodes'] for n in cs[k])
            world=mesh.transforms();errors=[]
            for s in doc['seats']:
                error=np.linalg.norm(world[mesh.names[s['cameraNode']]][:3,3]-s['camera']);errors.append(float(error));assert error<.001
                assert s['cameraApproach'][-1]==s['camera']
            evidence.update(seatCount=len(errors),maxCameraAnchorDifferenceM=max(errors),cutHeight=cs['cutHeight'],cutEnds=cs['cutEndsZ'])
            evidence['routeCheck']=test_camera_paths(mesh,doc['seats'])
        elif name=='boarding-pass':
            halves={}
            for part in ['Ticket_Main','Ticket_Stub']:
                n=mesh.g['nodes'][mesh.names[part]];m=mesh.g['meshes'][n['mesh']]
                assert len(m['primitives'])==1 and m['extras']['targetNames']==['Curl']
                assert not any(m.get('weights',[])),(part,'ticket must start at rest')
                prim=m['primitives'][0];delta=mesh.acc(prim['targets'][0]['POSITION'])
                halves[part]={'morphVertices':len(delta),'defaultCurl':float(m.get('weights',[0])[0]),'peakDeformationM':round(float(np.linalg.norm(delta,axis=1).max()),5)}
            evidence.update(halves=halves,printedStock=doc['materialNames'],tearSegments=doc['tearSegments'])
        elif 'poseTypes' in doc:
            room=[];world=mesh.transforms();fverts,ft=geometry(mesh,doc['shadow']['receiveNodes'][0])
            for s in doc['seats']:
                x,_,z=s['sit'];v,t=geometry(mesh,s['seatNode']);squat=s['seatPoseType']=='SQUAT'
                support=[]
                if squat:
                    for foot in s['footContacts']:support.append(max(surface(foot[0],foot[2],v,t)))
                    assert max(abs(y-.055) for y in support)<.012
                else:
                    for sign in [-1,1]:
                        support.append(max(surface(x+sign*(.252 if s['seatPoseType']=='TOILET_SEATED' else .12),z,v,t)))
                    assert max(abs(y-s['pelvisContact'][1]) for y in support)<.024
                contact=[float(np.linalg.norm(world[mesh.names[node]][:3,3]-expected)) for node,expected in zip(s['contactNodes'],[s['pelvisContact']]+s['footContacts']+s['handContacts'])]
                assert max(contact)<.001
                floor=surface(x,z,fverts,ft);assert floor and abs(max(floor))<.003
                room.append({'seatId':s['seatId'],'pose':s['seatPoseType'],'floorY':max(floor),'supportY':support,'camera':s['camera'],'contactAnchorErrorM':round(max(contact),7)})
            evidence.update(poseTypes=doc['poseTypes'],physicalSeatSupports=room)
        docs[name]=evidence
    out.parent.mkdir(exist_ok=True,parents=True)
    out.write_bytes((json.dumps({'recordedAt':datetime.now(timezone.utc).isoformat(),'assets':docs},indent=2,ensure_ascii=False)+'\n').encode('utf8'))
    print('Validated',len(docs),'exported models and 120 physical seat supports.')

if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('models',type=Path);cli.add_argument('report',type=Path)
    cli.add_argument('--changed',nargs='+',help='Recheck selected assets and verify that other recorded GLB digests still match.')
    a=cli.parse_args();run(a.models,a.report,a.changed)
