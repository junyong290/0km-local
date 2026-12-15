"""Read-only GLB/manifest compatibility check. Requires NumPy."""
from pathlib import Path
import hashlib,json,struct,sys
import numpy as np

class Model:
    def __init__(self,path):
        self.raw=path.read_bytes()
        n=struct.unpack_from('<I',self.raw,12)[0]
        self.doc=json.loads(self.raw[20:20+n])
        self.data=self.raw[28+n:]
        self.nodes={v['name']:v for v in self.doc['nodes'] if 'name' in v}
        self.meta=json.loads(path.with_suffix('.json').read_text(encoding='utf8'))
        assert self.meta['sha256']==hashlib.sha256(self.raw).hexdigest()
    def array(self,i):
        a=self.doc['accessors'][i]
        v=self.doc['bufferViews'][a['bufferView']]
        t=np.dtype({5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']])
        n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
        return np.ndarray((a['count'],n),dtype=t,buffer=self.data,
            offset=v.get('byteOffset',0)+a.get('byteOffset',0),
            strides=(v.get('byteStride',n*t.itemsize),t.itemsize))
    def parts(self,key):
        return self.doc['meshes'][self.nodes[key]['mesh']]['primitives']
    def signature(self,key):
        n=self.nodes[key]
        h=hashlib.sha256()
        h.update(repr([n.get(k) for k in ['translation','rotation','scale','matrix']]).encode())
        for p in self.parts(key):
            h.update(self.doc['materials'][p['material']]['name'].encode())
            for k in ['POSITION','NORMAL','TEXCOORD_0','COLOR_0']:
                if k in p['attributes']:h.update(self.array(p['attributes'][k]).tobytes())
            h.update(self.array(p['indices']).tobytes())
        return h.hexdigest()
    def vertices(self,key,material):
        n=self.nodes[key]
        for p in self.parts(key):
            if self.doc['materials'][p['material']]['name']==material:
                return self.array(p['attributes']['POSITION'])*n.get('scale',[1]*3)+n.get('translation',[0]*3)
        raise KeyError(material)

    def triangles(self,key):
        n=self.nodes[key]
        assert 'rotation' not in n and 'matrix' not in n
        parts=[]
        for p in self.parts(key):
            mat=self.doc['materials'][p['material']]
            if mat.get('alphaMode')=='BLEND':continue
            xyz=self.array(p['attributes']['POSITION'])*n.get('scale',[1]*3)+n.get('translation',[0]*3)
            parts.append(xyz[self.array(p['indices']).reshape(-1,3)])
        return np.concatenate(parts)

def intersections(tri,start,end):
    """Double-sided segment test in metres. Ignore transparent glazing."""
    d=np.asarray(end)-start
    lo=np.minimum(start,end)
    hi=np.maximum(start,end)
    tri=tri[np.all((tri.max(1)>=lo)&(tri.min(1)<=hi),axis=1)]
    e1=tri[:,1]-tri[:,0]
    e2=tri[:,2]-tri[:,0]
    h=np.cross(d,e2)
    det=(e1*h).sum(1)
    keep=abs(det)>1e-10
    det=np.where(keep,det,1)
    a=start-tri[:,0]
    u=(a*h).sum(1)/det
    q=np.cross(a,e1)
    v=(q@d)/det
    t=(e2*q).sum(1)/det
    return t[keep&(u>=-1e-6)&(v>=-1e-6)&(u+v<=1.000001)&(t>0)&(t<1)]

def sightlines(model):
    wall=model.triangles('Daylight • moulded window liners')
    rows=model.meta['physicalRows']
    tested=0
    for r in model.meta['seats']:
        row=rows[r['physicalRow']-1]
        if r['seatId'] not in (row[0],row[-1]):continue
        if model.meta['cabinDesign']['pilot'] and r['seatId']!='08A':continue
        x,y,z=r['camera']
        centre=np.array([np.sign(x)*model.meta['cabinDesign']['glazingX'],1.175,r['windowZ']-.02])
        seat=model.triangles(r['seatNode'])
        # Sample the central part of each window. Other scene layers (wing,
        # animated blind, avatar and dynamic desk) require a browser check.
        for dy,dz in [(0,0),(.15,0),(-.15,0),(0,.13),(0,-.13)]:
            for tri in [wall,seat]:
                assert not len(intersections(tri,r['camera'],centre+[0,dy,dz])),(r['seatId'],dy,dz)
            tested+=1
        down=intersections(seat,[x,.70,r['windowZ']-.052],[x,0,r['windowZ']-.052])
        assert len(down) and abs(.7*(1-min(down))-.538)<.002,r['seatId']
    return tested

def check(path,baseline=None):
    src=Model(Path(__file__).resolve().parents[2]/'client/public/models/aircraft-cabin-premium.glb')
    new=Model(path)
    aligned=new.meta.get('cabinDesign',{}).get('physicalWindows',False)
    # Walking added an aisle station after the original booking layout.
    shift=new.meta.get('aisle',{}).get('bankShift',0)
    expected_seats=json.loads(json.dumps(src.meta['seats']))
    if shift:
        for row in expected_seats:
            dx=shift*np.sign(row['camera'][0])
            for pt in [row['camera'],row['look'],*row['cameraApproach']]:
                pt[0]=round(pt[0]+dx,6)
    assert [{k:v for k,v in r.items() if k!='aisleZ'} for r in new.meta['seats']]==expected_seats
    for key in ['physicalRows','layoutVersion']:
        assert src.meta[key]==new.meta[key],key
    expected=dict(src.meta['cinematic'])
    if aligned:expected['seatedHideNodes']=[]
    if 'AtlasExit' in new.nodes:expected['seatedOnlyNodes']=[*expected['seatedOnlyNodes'],'AtlasExit']
    assert new.meta['cinematic']==expected
    for r in src.meta['seats']:
        for key in ['seatNode','cameraNode','cameraApproachNode']:
            for attr in ['translation','rotation','scale','matrix']:
                v=src.nodes[r[key]].get(attr)
                if shift and attr=='translation':
                    expected=np.array(v)+[np.sign(r['camera'][0])*shift,0,0]
                    assert np.allclose(expected,new.nodes[r[key]][attr],rtol=0,atol=2e-6),(r[key],attr)
                else:
                    assert v==new.nodes[r[key]].get(attr),(r[key],attr)
    exterior={k:new.signature(k) for k in new.nodes if k.startswith('Airframe_') or k=='Daylight • wing inspection panels'}
    assert len(exterior)==7
    changed={'Airframe_Belly','Airframe_NoseTailAndSills','Airframe_HullDecals'} if aligned else set()
    if shift:
        from audit_windows import expanded
        for key in ['Airframe_CutEdge','Airframe_OpeningCrown']:
            a=expanded(src.triangles(key),shift)
            assert np.allclose(a,new.triangles(key),rtol=0,atol=2e-5),key
            changed.add(key)
    if new.meta['assetVersion'] in ('7.6.0','7.7.0'):
        changed.add('Airframe_WingsEnginesAndTail')
        for node in ('Airframe_WingsEnginesAndTail','Airframe_HullDecals'):
            # Catch even large faces whose corners are all outside the cabin.
            tri=new.triangles(node)
            lo,hi=tri.min(1),tri.max(1)
            tri=tri[(lo[:,0]<2.44+shift)&(hi[:,0]>-2.44-shift)&(lo[:,1]<1)&(hi[:,1]>0)&(lo[:,2]<10)&(hi[:,2]>-10)]
            for side in (-1,1):
                for z in np.linspace(-9.75,9.75,79):
                    for y in (.04,.23,.4,.55,.69,.78,.88,.98):
                        a=np.array([0.,y,z])
                        assert not len(intersections(tri,a,np.array([side*(2.44+shift),y,z]))),(node,side,y,z)
    if new.meta['assetVersion'] in ('7.5.0','7.6.0','7.7.0'):
        key='Daylight • wing inspection panels'
        assert len(new.vertices(key,'Flush wing panel joints'))<len(src.vertices(key,'Flush wing panel joints'))/4
        assert all('Brushed leading edge' not in new.doc['materials'][p['material']]['name'] for p in new.parts(key))
        changed.add(key)
    for k,v in exterior.items():
        if k not in changed:assert src.signature(k)==v,k
    pane=new.vertices('Daylight • moulded window liners','Cabin | clear protective pane')
    stations=sorted(set(s['windowZ'] for s in new.meta['seats']))
    for s in [-1,1]:
        for z in stations:
            ring=pane[(s*pane[:,0]>0)&(abs(pane[:,2]-z)<.30)]
            assert np.allclose((ring.min(axis=0)+ring.max(axis=0))/2,[s*(2.459+shift),1.175,z-.020],atol=.0001)
    shell=src.vertices('Airframe_HullDecals','Smoked flight deck glazing')
    # Count the legacy exterior decal groups for comparison with the new skin.
    zs=np.unique(np.round(shell[shell[:,0]>0,2],4))
    groups=np.split(zs,np.flatnonzero(np.diff(zs)>.12)+1)
    centres=[round(float((g[0]+g[-1])/2),4) for g in groups]
    seats={new.nodes[r['seatNode']]['mesh'] for r in new.meta['seats']}
    for key in ['CabinClosed_Ceiling','Daylight • moulded window liners','Seat_08A']:
        assert any('COLOR_0' in p['attributes'] for p in new.parts(key)),key
    checks={}
    if aligned:
        from audit_windows import check_windows,compare_seats
        checks=check_windows(src,new,stations,pane,intersections)
        if baseline:
            previous=Model(baseline)
            assert previous.meta['sha256']==new.meta['parentAsset']['sha256']
            checks.update(compare_seats(previous,new))
    print(json.dumps(dict(sha256=new.meta['sha256'],bytes=len(new.raw),triangles=new.meta['triangleCount'],
        seats=len(new.meta['seats']),sharedSeatMeshes=len(seats),windows=2*len(stations),
        unobstructedLocalRays=sightlines(new),legacyDecalHeightRange=[float(shell[:,1].min()),float(shell[:,1].max())],
        paneStations=[round(z-.02,4) for z in stations],legacyDecalCentres=centres,**checks,
        exteriorSignatures=exterior,images=[i.get('name') for i in new.doc.get('images',[])]),indent=2))

if __name__=='__main__':check(*(Path(s) for s in sys.argv[1:]))
