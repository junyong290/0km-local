"""Verify the bytes served by the app, independent of authoring coordinates."""
import hashlib,json,math,struct
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
MODELS=ROOT/'client/public/models'
REPORT=ROOT/'tests/evidence/blender/model-checks.json'
SCENES=['hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']
ASSETS=['aircraft-exterior','aircraft-cabin-18','aircraft-cabin','boarding-pass','cafe-shell','booth-suite','avatar-base']

def read_glb(p):
    raw=p.read_bytes()
    kind,version,size,jbytes,chunk=struct.unpack_from('<4s4I',raw)
    assert (kind,version,size,chunk)==(b'glTF',2,len(raw),0x4e4f534a)
    doc=json.loads(raw[20:20+jbytes])
    assert not any('uri' in i for i in doc.get('images',[]))
    return doc,hashlib.sha256(raw).hexdigest()

def near(a,b):
    return all(abs(x-y)<.001 for x,y in zip(a,b))

def validate(name):
    man=json.loads((MODELS/(name+'.json')).read_text(encoding='utf8'))
    doc,sha=read_glb(MODELS/(name+'.glb'))
    assert sha==man['sha256']
    assert (ROOT/man['sourceBlend']).is_file()
    nodes={n['name']:n for n in doc['nodes']}
    result=dict(asset=name,glbSha256=sha,nodes=len(nodes),materials=len(doc['materials']),triangles=man['triangleCount'])
    if name in SCENES+['cafe-shell','booth-suite']:
        nav=doc['meshes'][nodes[man['navMeshNode']]['mesh']]
        triangles=sum(doc['accessors'][p['indices']]['count']//3 for p in nav['primitives'])
        assert triangles==man['navMeshTriangles']>0
        result['navigationTriangles']=triangles
        assert set(s['seatId'] for s in man['seats'])=={f'seat_{i:03}' for i in range(1,31)}
        for s in man['seats']:
            for k,ref in [('sit','sitAnchor'),('interact','interactAnchor'),('camera','studyCamera'),('look','lookTarget'),('exit','exitAnchor')]:
                n=nodes[s[ref]]
                assert n['extras']['seatId']==s['seatId'] and near(n.get('translation',[0]*3),s[k]),(name,s['seatId'],k)
            assert nodes[s['seatNode']]['extras']['seatId']==s['seatId']
            if 'doorNode'in s:
                assert all(nodes[s[k]]['extras']['seatId']==s['seatId'] for k in ['boothNode','doorNode','deskNode'])
            pts=s['approachPath']
            assert near(pts[0],man['spawn']) and near(pts[-1],s['interact'])
            for a,b in zip(pts,pts[1:]):
                steps=math.ceil(math.dist(a,b)/.05)
                for j in range(steps+1):
                    t=j/max(1,steps); x=a[0]+t*(b[0]-a[0]); z=a[2]+t*(b[2]-a[2])
                    for c in man['colliders']:
                        assert not (c['minX']-.18<x<c['maxX']+.18 and c['minZ']-.18<z<c['maxZ']+.18),(name,s['seatId'],'route obstruction',c['node'],round(x,2),round(z,2))
        result.update(seats=30,approaches='30 tested at 5cm intervals with 18cm margin',anchorChecks=150)
    elif name.startswith('aircraft-cabin'):
        for s in man['seats']:
            cam=nodes[s['cameraNode']]
            assert s['seatNode'] in nodes and near(cam['translation'],s['camera'])
            x,y,z,w=cam['rotation']
            forward=(-2*(x*z+w*y),-2*(y*z-w*x),2*(x*x+y*y)-1)
            target=[b-a for a,b in zip(s['camera'],s['look'])]
            length=math.sqrt(sum(t*t for t in target))
            assert sum(a*b/length for a,b in zip(forward,target))>.99999,(name,s['seatId'],'camera orientation')
        result.update(seats=len(man['seats']),cameraOrientations=len(man['seats']))
    elif name=='boarding-pass':
        for n in ['Ticket_Main','Ticket_Stub']:
            mesh=doc['meshes'][nodes[n]['mesh']]
            assert 'Curl' in mesh['extras']['targetNames']
        assert 'TearPath' in nodes
        result['morph']='Curl on both ticket halves'
    elif name=='avatar-base':
        anim={a['name'] for a in doc.get('animations',[])}
        assert {'Idle','Walk','SitDown','Study','StandUp'}<=anim,anim
        prims=[p for m in doc['meshes'] for p in m['primitives']]
        assert len(prims)==1 and {'COLOR_0','JOINTS_0','WEIGHTS_0'}<=prims[0]['attributes'].keys()
        result.update(animations=sorted(anim),skinnedPrimitives=1)
    return result

if __name__=='__main__':
    results=[]
    for name in [*SCENES,*ASSETS]:
        try:
            r=validate(name);r['status']='PASS'
        except (ValueError,AssertionError,KeyError,OSError) as e:
            r=dict(asset=name,status='FAIL',detail=str(e))
        results.append(r)
    REPORT.write_text(json.dumps(results,indent=2),encoding='utf8')
    print(json.dumps(results,indent=2))
    raise SystemExit(int(any(r['status']!='PASS' for r in results)))
