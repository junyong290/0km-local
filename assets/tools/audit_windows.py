"""Numerical checks against exported, post-quantisation geometry, not generator inputs."""
import numpy as np

SKINS=['Airframe_NoseTailAndSills','Airframe_Belly']
FILM='Cabin | outer anti-glare pane'
SLEEVE='CabinWindowReveals'

def close(a,b):
    return float(np.linalg.norm(np.array(a)-np.array(b)))

def compare_seats(before,after):
    # Compare each material's original corner stream after export. Changing
    # POINT colours to CORNER may split a vertex, so expand the index buffer.
    checked=0
    changed=0
    for key in ['Seat_01A','Seat_01F','Seat_02A','Seat_02F','Seat_08A']:
        def parts(model):
            return {model.doc['materials'][p['material']]['name']:p for p in model.parts(key)}
        a,b=parts(before),parts(after)
        assert set(a)==set(b)
        for mat in a:
            def stream(model,p,attr):
                values=model.array(p['attributes'][attr])[model.array(p['indices']).ravel()]
                if attr=='COLOR_0' and values.dtype.kind=='u':
                    return values.astype(float)/np.iinfo(values.dtype).max
                return values
            for attr in ['POSITION','NORMAL','TEXCOORD_0']:
                if attr not in a[mat]['attributes']:continue
                assert np.allclose(stream(before,a[mat],attr),stream(after,b[mat],attr),atol=2e-5),(key,mat,attr)
            if 'COLOR_0' not in a[mat]['attributes']:continue
            old=stream(before,a[mat],'COLOR_0')[:,:3]
            new=stream(after,b[mat],'COLOR_0')[:,:3]
            assert np.all(new<=old+.005),(key,mat,'brightened')
            assert np.all(new>=old*.84-.006),(key,mat,'overdarkened')
            checked+=len(old)
            changed+=int(np.count_nonzero(np.max(old-new,axis=1)>.0001))
    if after.meta['assetVersion'] in ('7.5.0','7.6.0','7.7.0'):
        assert checked>0 and changed==0 # 7.4 baked AO retained exactly
    else:
        assert 0<changed<checked
    return dict(checkedSeatColourCorners=checked,darkenedSeatColourCorners=changed)

def local(tri,s,z):
    return tri[(s*tri[:,:,0].mean(1)>0)&(tri[:,:,2].min(1)<z+.5)&(tri[:,:,2].max(1)>z-.5)]

def expanded(points,shift):
    # Verify the sidewall extension in world space, including falloff at
    # the nose, tail and wingtips. No change to vertical or row stations.
    def ease(t):
        t=np.clip(t,0,1)
        return t*t*(3-2*t)
    x,z=points[...,0],points[...,2]
    result=points.copy()
    result[...,0]+=shift*np.clip(x/.33,-1,1)*ease((19-abs(z))/7)*ease((12-abs(x))/8)
    return result

def check_windows(old,new,stations,pane,intersections):
    shift=new.meta.get('aisle',{}).get('bankShift',0)
    assert not new.meta['cinematic']['seatedHideNodes']
    assert new.meta['bounds']==old.meta['bounds']
    assert 'Smoked flight deck glazing' not in new.meta['materials']
    film=next(m for m in new.doc['materials'] if m['name']==FILM)
    assert film['alphaMode']=='BLEND' and not film.get('doubleSided',False)
    for name in ['Graphite pearl sweep','Obsidian flight deck laminate','Window silicone and structural pillars']:
        def points(model):
            v=model.vertices('Airframe_HullDecals',name)
            if shift:
                xyz=expanded(v,shift) if model is old else v
                unique=np.unique(xyz,axis=0)
                # Sort by unchanged z,y before translated x to avoid float32 ties.
                return unique[np.lexsort(unique.T)]
            return np.unique(v.round(5),axis=0)
        assert np.allclose(points(old),points(new),rtol=0,atol=2e-6),name
    outer=new.vertices(SLEEVE,FILM)
    skin=np.concatenate([new.triangles(key) for key in SKINS])
    blocking=np.concatenate([skin,new.triangles('Airframe_HullDecals'),new.triangles('Airframe_WingsEnginesAndTail'),new.triangles(SLEEVE),
                             new.triangles('Daylight • moulded window liners'),new.triangles('CabinBlankLiners')])
    sleeve=new.triangles(SLEEVE)
    assert len(new.meta['cabinDesign']['windows'])==30
    smooth={}
    if 'AtelierWindowTrim' in new.nodes:
        blocking=np.concatenate([blocking,new.triangles('AtelierWindowTrim')])
    if new.meta['assetVersion'] in ('7.1.1','7.2.0','7.3.0','7.4.0','7.5.0','7.6.0','7.7.0'):
        assert min(w['samples'] for w in new.meta['cabinDesign']['windows'])>=80
        # A cylindrical UV seam may split one point on export. All copies
        # of every point in the composite liner must still share the normal
        # and the vertex colour; disconnected flat-colour strips fail here.
        prim=next(p for p in new.parts(SLEEVE)
                  if new.doc['materials'][p['material']]['name']=='Cabin | satin moulding')
        attrs=prim['attributes']
        pos=new.array(attrs['POSITION'])
        _,first,inv=np.unique(pos,axis=0,return_index=True,return_inverse=True)
        n=new.array(attrs['NORMAL'])
        c=new.array(attrs['COLOR_0'])
        # Use the actual angular discrepancy. Two distinct source samples
        # can round to one float32 coordinate at the paint/skin intersection.
        # Report even sub-degree discrepancies instead of claiming equality.
        chord=np.linalg.norm(n.astype(float)-n[first][inv],axis=1)
        angle=np.degrees(2*np.arcsin(np.clip(chord/2,0,1)))
        assert float(angle.max())<.1,'reveal normal discontinuity >= 0.1 degrees'
        assert np.array_equal(c,c[first][inv])
        smooth=dict(sharedRevealPoints=len(first),matchingRevealColours=True,
                    normalCopiesWithDifference=int(np.count_nonzero(chord)),
                    maxRevealNormalAngleDegrees=round(float(angle.max()),6))
    rays=0
    guard=0
    reports=[]
    for side in [-1,1]:
        for station in stations:
            z=station-.02
            seat=next(r for r in new.meta['seats'] if r['windowZ']==station and side*r['camera'][0]>1.4+shift)
            def box(v):
                ring=v[(side*v[:,0]>0)&(abs(v[:,2]-z)<.36)]
                return (ring.min(0)+ring.max(0))/2,ring.max(0)-ring.min(0)
            i,inside=box(pane)
            o,outside=box(outer)
            error=close(i[1:],o[1:])
            assert error<.0001 and close(o[1:],[1.175,z])<.0001
            assert close(inside[1:],[.54,.436])<.0001
            assert close(outside[1:],[.59,.50])<.0001
            tri=local(blocking,side,z)
            for dy,dz in [(0,0),(.17,0),(-.17,0),(0,.145),(0,-.145),
                          (.12,.11),(.12,-.11),(-.12,.11),(-.12,-.11)]:
                end=[side*(2.95+shift),1.175+dy,z+dz]
                assert not len(intersections(tri,seat['camera'],end)),(seat['seatId'],dy,dz)
                rays+=1
            # The four immediate neighbours of each opening must still be
            # solid. Check the two enamel skins alone to catch an overcut.
            enamel=local(skin,side,z)
            for dy,dz in [(.325,0),(-.325,0),(0,.29),(0,-.29)]:
                assert len(intersections(enamel,[side*(2.42+shift),1.175+dy,z+dz],[side*(2.95+shift),1.175+dy,z+dz]))
                guard+=1
            # The outermost return terminates exactly on the cut enamel.
            rim=local(sleeve,side,z).reshape(-1,3)
            q=np.abs((rim[:,1]-1.175)/.308)**(2/.84)+np.abs((rim[:,2]-z)/.264)**(2/.84)
            rim=np.unique(rim[(q>.985)&(side*rim[:,0]>2.6+shift)],axis=0)
            assert len(rim)>=48,(side,z,len(rim))
            metal=enamel.reshape(-1,3)
            gap=max(float(np.min(np.linalg.norm(metal-v,axis=1))) for v in rim)
            assert gap<.0001,(side,z,gap)
            reports.append(dict(seat=seat['seatId'],side=side,station=round(z,5),
                                centreErrorMm=round(error*1000,5),rimGapMm=round(gap*1000,5),
                                glazingDepthMm=round(abs(o[0]-i[0])*1000,2)))
    # Check the repaired end-panel joints against views from the end rows.
    lining=np.concatenate([new.triangles('Daylight • moulded window liners'),new.triangles('CabinBlankLiners')])
    sealed=0
    for side in [-1,1]:
        for z in [-9.0325,9.355]:
            tri=local(lining,side,z)
            origin=np.array([side*(shift+(1.46 if z<0 else 1.95)),1.22,-8.3075 if z<0 else 8.76])
            for q in np.linspace(-.9,.9,19):
                x=(2.389-.035*abs(q)+2.390-.036*q*q)/2
                target=np.array([side*(x+shift),1.175+.495*q,z])
                assert len(intersections(tri,origin,origin+1.2*(target-origin))),(side,z,q)
                sealed+=1
    return dict(clearRaysThroughBothSkins=rays,solidSkinChecks=guard,sealedEndPanelRays=sealed,
                maxCentreErrorMm=max(v['centreErrorMm'] for v in reports),
                maxRimGapMm=max(v['rimGapMm'] for v in reports),alignment=reports,**smooth)
