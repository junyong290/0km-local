"""Check actual triangles of the porcelain seat ring against deformed avatar skin."""
from pathlib import Path
import json
import argparse
from collections import Counter
import numpy as np
from verify_cinematic import GLB

def pull(g,i,primitive):
    attr=primitive['attributes'];p=g.acc(attr['POSITION']);idx=g.acc(primitive['indices']).reshape(-1,3).astype(int)
    return p,idx

def parts(verts,tri):
    # GLB duplicates vertices on UV/normal seams. Weld exact rest coordinates
    # for component topology without changing any measured surface positions.
    parent=list(range(len(tri)));seen={}
    def root(i):
        while parent[i]!=i:parent[i]=parent[parent[i]];i=parent[i]
        return i
    for i,face in enumerate(tri):
        for key in [tuple(np.round(verts[q],6)) for q in face]:
            if key in seen:parent[root(i)]=root(seen[key])
            else:seen[key]=i
    groups={}
    for i in range(len(tri)):groups.setdefault(root(i),[]).append(i)
    return [np.array(group) for group in groups.values()]

def intersect_stats(skin,ring):
    # Möller–Trumbore edge against triangle in both directions. Per-triangle
    # bounding boxes reject disjoint pairs. Isolated endpoint touches are excluded.
    rlo=ring.min(axis=1);rhi=ring.max(axis=1)
    pair=set();skinFaces=set();ringFaces=set()
    for i,a in enumerate(skin):
        ids=np.nonzero(np.all(rlo<=a.max(axis=0)+1e-8,axis=1)&np.all(rhi>=a.min(axis=0)-1e-8,axis=1))[0]
        for j in ids:
            b=ring[j]
            for u,v in [(a,b),(b,a)]:
                e1=v[1]-v[0];e2=v[2]-v[0]
                found=False
                for k in range(3):
                    ray=u[(k+1)%3]-u[k];h=np.cross(ray,e2);det=np.dot(e1,h)
                    if abs(det)<1e-10:continue
                    s=u[k]-v[0];uu=np.dot(s,h)/det;q=np.cross(s,e1)
                    vv=np.dot(ray,q)/det;t=np.dot(e2,q)/det
                    if uu>=-1e-8 and vv>=-1e-8 and uu+vv<=1+1e-8 and 1e-6<t<1-1e-6:
                        found=True;break
                if found:pair.add((i,int(j)));skinFaces.add(i);ringFaces.add(int(j));break
    return {'intersectingTrianglePairs':len(pair),'intersectingSkinFaces':len(skinFaces),'intersectingRingFaces':len(ringFaces)}

def closed_shell(triangles):
    points=triangles.reshape(-1,3)
    _,vertex_index=np.unique(np.round(points,6),axis=0,return_inverse=True)
    faces=vertex_index.reshape(-1,3)
    area=np.linalg.norm(np.cross(triangles[:,1]-triangles[:,0],triangles[:,2]-triangles[:,0]),axis=1)
    faces=faces[area>1e-10]
    edges=Counter(tuple(sorted((int(tri[k]),int(tri[(k+1)%3])))) for tri in faces for k in range(3))
    boundary=sum(n==1 for n in edges.values())
    nonmanifold=sum(n>2 for n in edges.values())
    assert edges and boundary==nonmanifold==0,'An open or nonmanifold mesh cannot use this parity test.'
    return {'faces':len(faces),'boundaryEdges':boundary,'nonmanifoldEdges':nonmanifold}

def signed_distances(points,tri):
    # Inside each closed skin shell uses three independent ray parities.
    # Magnitude is the nearest Euclidean distance to a real skin triangle:
    # perpendicular projection when it falls in-face, otherwise its edges.
    low=tri.min(axis=(0,1));high=tri.max(axis=(0,1))
    possible=np.flatnonzero(np.all(points>=low-1e-6,axis=1)&np.all(points<=high+1e-6,axis=1))
    out=np.zeros(len(points));a,b,c=tri[:,0],tri[:,1],tri[:,2]
    e1=b-a;e2=c-a
    # Triangulation of degenerate glTF helper corners does not define volume.
    valid=np.linalg.norm(np.cross(e1,e2),axis=1)>1e-10
    a,b,c,e1,e2=a[valid],b[valid],c[valid],e1[valid],e2[valid]
    def dots(x,y):return np.einsum('...i,...i->...',x,y)
    aa=dots(e1,e1);ab=dots(e1,e2);bb=dots(e2,e2);den=aa*bb-ab*ab
    normal=np.cross(e1,e2);normal/=np.linalg.norm(normal,axis=1)[:,None]
    rays=[]
    for d in [np.array([.623,.412,.716]),np.array([-.527,.808,.284]),np.array([.154,-.616,.773])]:
        d=d/np.linalg.norm(d);hp=np.cross(d,e2);det=dots(e1,hp)
        rays.append((d,hp,det))
    for ch in np.array_split(possible,max(1,len(possible)//36+1)):
        if not len(ch):continue
        p=points[ch,None,:];rel=p-a;votes=np.zeros(len(ch),int)
        for d,hp,det in rays:
            inv=1/np.where(np.abs(det)>1e-12,det,1)
            u=dots(rel,hp)*inv;q=np.cross(rel,e1);v=dots(q,d)*inv;t=dots(q,e2)*inv
            hit=(np.abs(det)>1e-12)&(u>=0)&(v>=0)&(u+v<=1)&(t>1e-8)
            votes+=hit.sum(axis=1)%2
        u=(bb*dots(rel,e1)-ab*dots(rel,e2))/den;v=(aa*dots(rel,e2)-ab*dots(rel,e1))/den
        dist=np.where((u>=0)&(v>=0)&(u+v<=1),np.abs(dots(rel,normal)),np.inf)
        for x,y in [(a,b),(b,c),(c,a)]:
            dv=y-x;dz=p-x;frac=np.clip(dots(dz,dv)/dots(dv,dv),0,1)
            dist=np.minimum(dist,np.linalg.norm(dz-frac[:,:,None]*dv,axis=2))
        inside=votes>=2;out[ch[inside]]=dist.min(axis=1)[inside]
    return out

def run(path,roompath,out,full=False):
    g=GLB(path);room=GLB(roompath);seat=room.names['CafeSeat_01'];n=room.g['nodes'][seat]
    material='Toilet lid pearl enamel'
    prim=next(p for p in room.g['meshes'][n['mesh']]['primitives'] if room.g['materials'][p['material']]['name']==material)
    rv,rf=pull(room,seat,prim);ring=rv[rf]
    # This same enamel slot also covers a separate tank lid at 0.85 m.
    # The actual pan ring lies entirely between 0.47 m and 0.52 m.
    ring=ring[(ring[:,:,1].min(axis=1)>.469)&(ring[:,:,1].max(axis=1)<.519)]
    assert len(ring)>=440,len(ring)
    roomWorld=room.transforms()
    fixtureWorld=roomWorld[seat]
    marker=room.names.get('PoseRoot_01',seat)
    localRoot=np.linalg.inv(fixtureWorld)@roomWorld[marker][:,3]
    points=np.unique(np.round(np.concatenate([(ring[:,0]*i+ring[:,1]*j+ring[:,2]*(4-i-j))/4 for i in range(5) for j in range(5-i)]),7),axis=0)
    skin=g.g['skins'][0];js=skin['joints'];ib=g.acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    node=next(n for n in g.g['nodes'] if 'skin' in n);p0=g.g['meshes'][node['mesh']]['primitives'][0]
    rest,ind=pull(g,0,p0);v=np.column_stack((rest,np.ones(len(rest))))
    joints=g.acc(p0['attributes']['JOINTS_0']).astype(int);weights=g.acc(p0['attributes']['WEIGHTS_0'])
    major=joints[np.arange(len(v)),np.argmax(weights,axis=1)]
    labels=np.array([g.g['nodes'][js[k]]['name'] for k in major])
    entries=[]
    times=[('ToiletSitDown',.75),('ToiletStudy',1.0),('ToiletStandUp',.25)]
    if full:
        times=[('ToiletSitDown',i/12) for i in range(13)]+[('ToiletStudy',t) for t in [0,1.,2.]]+[('ToiletStandUp',i/12) for i in range(13)]
    topology={};shellInfo={}
    for bone in ['Hip','ThighL','ThighR','ShinL','ShinR']:
        faces=ind[np.all(labels[ind]==bone,axis=1)]
        topology[bone]=(faces,parts(rest,faces))
        shellInfo[bone]=[closed_shell(rest[faces[c]]) for c in topology[bone][1]]
    for name,when in times:
        clip=next(a for a in g.g['animations'] if a['name']==name)
        world=g.sample(clip,when);mats=np.array([world[j] for j in js])@ib;deformed=np.zeros_like(v)
        for k in range(4):deformed+=np.einsum('nij,nj->ni',mats[joints[:,k]],v)*weights[:,k,None]
        deformed[:,:3]+=localRoot[:3]
        report={}
        for bone,(faces,components) in topology.items():
            tris=deformed[faces,:3];inside=np.zeros(len(points))
            for component in components:inside=np.maximum(inside,signed_distances(points,tris[component]))
            r=intersect_stats(tris,ring)
            r.update(ringSamplesInsideSkin=int(np.sum(inside>1e-5)),deepestSampleInsideMm=round(float(inside.max())*1000,3))
            if np.any(inside>1e-5):r['deepestRingPointLocal']=points[inside.argmax()].tolist()
            report[bone]=r
        entries.append({'clip':name,'seconds':when,'parts':report})
    result={'avatarSha256':g.sha,'louvreSha256':room.sha,'fixture':'CafeSeat_01','material':material,'actualRingTriangles':len(ring),'ringSurfaceSamples':len(points),'methods':'Exact bidirectional triangle-edge intersection and quarter-barycentric sampling of the ring, with three-ray majority parity per connected skin shell. Euclidean distance to the nearest actual triangle of that shell for samples inside it. Reported maximum is over finite samples.','poses':entries}
    result['actorRootInFixtureSpace']=np.round(localRoot[:3],6).tolist()
    result['weldedSkinTopology']=shellInfo
    out.write_bytes((json.dumps(result,indent=2)+'\n').encode('utf8'))
    for e in entries:print(e['clip'],[(b,stats['intersectingTrianglePairs'],stats['deepestSampleInsideMm']) for b,stats in e['parts'].items()])
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('avatar',type=Path);ap.add_argument('louvre',type=Path);ap.add_argument('report',type=Path)
    ap.add_argument('--full-transitions',action='store_true')
    k=ap.parse_args();run(k.avatar,k.louvre,k.report,k.full_transitions)
