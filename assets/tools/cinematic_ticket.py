"""Build physical ticket stock on the existing Ticket_Main and Ticket_Stub nodes."""
import math
import bpy
from studio_geometry import Mesh,material,web
from upgrade_aircraft import adopt
import author_scenes as studio

def ticket(doc):
    segments=64
    for label,x0,x1,nx in [('Main',-1.6,.75,30),('Stub',.75,1.6,14)]:
        m=Mesh();mat=material('Printed archival stock '+label,'ffffff',.83,texture=studio.TEX/('boarding-stock-'+label.lower()+'.png'))
        pts=[];uv=[]
        for back in [False,True]:
            for j in range(segments+1):
                y=.625-1.25*j/segments
                # Shared die-cut edge has material fibres between perforations.
                fibre=.010*math.sin(j*1.84)+.004*math.sin(j*.72)
                radius=.054
                inset=radius-math.sqrt(max(0,radius**2-max(0,abs(y)-(.625-radius))**2))
                left=x0+(inset if label=='Main' else fibre)
                right=x1+(fibre if label=='Main' else -inset)
                for i in range(nx+1):
                    u=i/nx;x=left+(right-left)*u
                    z=.009*(x-.75)**2+.014*y*y+.004*math.sin(x*.9+.5*y)
                    pts.append((x,y,z-(.013 if back else 0)))
                    uv.append((u,(y+.625)/1.25))
        width=nx+1;side=(segments+1)*width;faces=[];faceuv=[]
        def face(ids):
            faces.append(ids);faceuv.append([uv[q] for q in ids])
        for j in range(segments):
            for i in range(nx):
                k=j*width+i
                q=(k,k+width,k+width+1,k+1)
                face(q);face(tuple(side+n for n in reversed(q)))
        border=list(range(width))+[j*width+nx for j in range(1,segments+1)]+[segments*width+i for i in range(nx-1,-1,-1)]+[j*width for j in range(segments-1,0,-1)]
        for k,n in zip(border,border[1:]+border[:1]):face((k,n,n+side,k+side))
        m.poly(pts,faces,mat,True,uv=faceuv)
        ob=adopt('Ticket_'+label,m)
        ob.shape_key_add(name='Basis')
        curl=ob.shape_key_add(name='Curl')
        sign=1 if label=='Stub' else -1
        for v in curl.data:
            x,y,z=web(v.co)
            near=math.exp(-abs(x-.75)*(2.55 if sign==1 else 3.90))
            down=(.625-y)/1.25
            delta=near*(.08+.92*(1-down*.71))
            v.co.y-=delta*(.36 if sign==1 else .18)
            v.co.x+=sign*near*(.041 if sign==1 else .022)
            v.co.z+=.013*near*math.sin((x+y)*3.7)
        curl.value=0.0
        ob.active_shape_key_index=0
        ob.show_only_shape_key=False
        ob['surfaceThickness']=.013;ob['travelPrint']=True
    path=Mesh();ink=material('Fine paper perforation ink','846c58',.80)
    for j in range(32):
        y=.625-(j+.5)*1.25/32
        path.box((.750,y,.012),(.006,.016,.0015),ink)
    adopt('TearPath',path)
    doc.update(physicalThickness=.013,edgeSegments=64,tearSegments=32,edgeFinish='interlocking cut fibres',
               stockTextureMode='per-half UV; dynamic passenger ink from the active flight',
               bendAxis='paper curls toward +Z; tear progresses top to bottom',
               materialNames=['Printed archival stock Main','Printed archival stock Stub'])
