"""Build a small equirectangular Natural Earth land tile with only the standard library.

python korea-land.py ne_10m_land.zip korea-land.svg
Source https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip
License https://www.naturalearthdata.com/about/terms-of-use/
"""
import hashlib
import math
import struct
import sys
import zipfile
from pathlib import Path

WEST, SOUTH, EAST, NORTH = 118, 29, 136, 43
TOL = .004


def rings(archive):
    with zipfile.ZipFile(archive) as z, z.open('ne_10m_land.shp') as f:
        f.read(100)
        while head := f.read(8):
            _, words = struct.unpack('>ii', head)
            record = f.read(words * 2)
            kind, x0, y0, x1, y1, count, size = struct.unpack_from('<i4d2i',record)
            if kind != 5:
                raise ValueError('Expected unprojected polygon shapefile')
            if x0>EAST or y0>NORTH or x1<WEST or y1<SOUTH:
                continue
            offsets = (*struct.unpack_from('<%di'%count,record,44),size)
            for i,j in zip(offsets,offsets[1:]):
                block = memoryview(record)[44+count*4+i*16:44+count*4+j*16]
                yield struct.iter_unpack('<dd',block)


def clipped(seq):
    # Axis-aligned Sutherland-Hodgman clipping. Store only in-band vertices and
    # crossings on the first pass to keep memory small for the Eurasian ring.
    for dim,edge,sign in ((0,WEST,1),(0,EAST,-1),(1,SOUTH,1),(1,NORTH,-1)):
        previous=None
        out=[]
        for p in seq:
            if previous is not None:
                x=(previous[dim]-edge)*sign
                y=(p[dim]-edge)*sign
                if (x<0)!=(y<0):
                    f=x/(x-y)
                    out.append(tuple(a+(b-a)*f for a,b in zip(previous,p)))
            if (p[dim]-edge)*sign>=0:
                out.append(p)
            previous=p
        if len(out)<3:
            return []
        if out[0]!=out[-1]:
            out.append(out[0])
        seq=out
    return out


def simplify(points):
    a,b=points[0],points[-1]
    dx,dy=b[0]-a[0],b[1]-a[1]
    den=dx*dx+dy*dy
    best,index=TOL,0
    for i,(x,y) in enumerate(points[1:-1],1):
        x-=a[0]
        y-=a[1]
        t=min(1,max(0,(x*dx+y*dy)/den)) if den else 0
        distance=math.hypot(x-t*dx,y-t*dy)
        if distance>best:
            best,index=distance,i
    if not index:
        return [a,b]
    return simplify(points[:index+1])[:-1]+simplify(points[index:])


def contains(poly,x,y):
    return sum(1 for (a,b),(c,d) in zip(poly,poly[1:])
               if (b>y)!=(d>y) and x<a+(y-b)*(c-a)/(d-b))%2


def main(source,dest):
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    shapes=[]
    for seq in rings(source):
        ring=clipped(seq)
        if not ring:
            continue
        reduced=simplify(ring)
        area=.5*abs(sum(x*v-y*u for (x,y),(u,v) in zip(reduced,reduced[1:])))
        if len(reduced)>=4 and area>.00032:
            shapes.append(reduced)
    checks={'Jeju airport':(126.493,33.511,1),'Hallasan':(126.53,33.36,1),
            'Gimpo':(126.79,37.56,1),'Jeju Strait':(126.55,33.81,0),
            'East Sea':(131.0,37.0,0),'Busan airport':(128.94,35.18,1)}
    for name,(x,y,want) in checks.items():
        actual=sum(contains(poly,x,y) for poly in shapes)%2
        if actual!=want:
            raise ValueError((name,actual))
    path=''.join('M'+'L'.join(f'{x-WEST:.3f} {NORTH-y:.3f}' for x,y in ring[:-1])+'Z' for ring in shapes)
    svg=(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {EAST-WEST} {NORTH-SOUTH}">'
         '<title>Natural Earth 1:10m land, Korea and nearby coastlines</title>'
         f'<desc>Public domain. 118–136°E, 29–43°N. Clipped and simplified. Source archive SHA-256 {digest}.</desc>'
         f'<path fill="#73928c" fill-rule="evenodd" d="{path}"/></svg>\n')
    dest.write_text(svg,encoding='utf8')
    print(digest,len(shapes),'rings',dest.stat().st_size,'bytes',list(checks))


if __name__=='__main__':
    main(Path(sys.argv[1]),Path(sys.argv[2]))
