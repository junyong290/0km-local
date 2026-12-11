"""Bake tileable surface variation and seat/table contact shading for the v5.1 models."""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT/'assets/textures'
MODELS = ROOT/'client/public/models'
ROOMS = ['hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']

def save(name,data):
    Image.fromarray(np.uint8(np.clip(data,0,255))).convert('RGB').save(TEXTURES/(name+'.jpg'),quality=90,optimize=True)

def grain(x,z):
    return (np.sin(13*z+1.9*np.sin(.5*x)+.7*np.sin(4*x))+np.sin(47*z+2*np.sin(.7*x)+1.4*np.cos(3*z))*.44+np.sin(170*z+3*np.cos(x))*.29)

def floor(name,index):
    doc=json.loads((MODELS/(name+'.json')).read_text(encoding='utf8'))
    W,D=23,23 if index==3 else 15.2
    w,h=1344,1344 if index==3 else 892
    z,x=np.mgrid[:h,:w].astype('float32')
    x=(x/w-.5)*W;z=(z/h-.5)*D
    rng=np.random.default_rng(301+index)
    if index in (0,2):
        if index==2:
            x1=(x+z)*.7071;z1=(z-x)*.7071
        else:x1,z1=x,z
        row=np.floor(z1/.21);along=(x1+np.sin(row*9.27)*.78)%1.65
        seam=np.minimum(z1%.21,.21-z1%.21)
        value=grain(x1,z1)*3.8+np.sin(row*71.23)*3.7-17*np.exp(-seam**2/.000017)-10*np.exp(-np.minimum(along,1.65-along)**2/.00004)
        base=np.array([154,115,80] if index==0 else [132,100,76])
    else:
        a=x*.33+z*.22+.27*np.sin(z*1.8)+.09*np.sin(x*4+z*2)
        value=-13*np.exp(-np.sin(a*3.14)**2/.003)-6*np.exp(-np.sin(a*11+np.sin(z))**2/.003)
        value+=2*np.sin(x*.5+z)*np.cos(z*.89)
        tile=1.3 if index==3 else .72
        seam=np.minimum(np.minimum(x%tile,tile-x%tile),np.minimum(z%tile,tile-z%tile))
        value-=16*np.exp(-seam**2/.000045)
        base=np.array([192,185,170] if index==3 else [199,197,178])
    color=base+value[:,:,None]+rng.normal(0,1.1,(h,w,1))
    ao=np.ones((h,w))
    def shade(cx,cz,rx,rz,amount):
        ix=np.where(abs(x[0]-cx)<rx*2.6)[0];iz=np.where(abs(z[:,0]-cz)<rz*2.6)[0]
        if len(ix)==0 or len(iz)==0:return
        rect=np.s_[iz[0]:iz[-1]+1,ix[0]:ix[-1]+1]
        amt=amount*np.exp(-((x[rect]-cx)/rx)**2-((z[rect]-cz)/rz)**2)
        ao[rect]*=1-amt
    for s in doc['seats']:
        cx,_,cz=s['sit']
        shade(cx+.035,cz+.07,.39,.41,.27)
        for dx in [-.24,.24]:
            for dz in [-.23,.23]:shade(cx+dx,cz+dz,.067,.067,.34)
    for c in doc['colliders']:
        width,depth=c['maxX']-c['minX'],c['maxZ']-c['minZ']
        if width>.65:
            shade((c['minX']+c['maxX'])/2,(c['minZ']+c['maxZ'])/2,width*.59,depth*.67,.27)
    ao*=1-.2*np.exp(-np.minimum(W/2-abs(x),D/2-abs(z))/.24)
    save(name+'-floor',color*ao[:,:,None])

def detail():
    yy,xx=np.mgrid[:512,:512]
    rng=np.random.default_rng(813)
    weave=6*np.cos(xx*np.pi/2)*np.sin(yy*np.pi/3)+3*np.sin(xx*np.pi/4)+rng.normal(0,1.7,xx.shape)
    for name,base in [('slate-weave',[62,75,84]),('ocean-weave',[113,150,151]),('saddle-weave',[159,107,77]),('moss-weave',[96,114,93]),('flax-weave',[171,155,128])]:
        save(name,np.array(base)+weave[:,:,None])

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--panoramas',nargs=3,type=Path);args=p.parse_args()
    if args.panoramas:
        for name,src in zip(['hangang','gwangalli','paris'],args.panoramas):
            image=Image.open(src).convert('RGB');image.thumbnail((2688,1200));image.save(TEXTURES/(name+'-window-view.jpg'),quality=91,optimize=True)
    for i,room in enumerate(ROOMS):floor(room,i)
    detail()
