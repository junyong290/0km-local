"""Original raster materials and painted landscape backplates for the four sets."""
from pathlib import Path
import math
import random
import numpy as np
from PIL import Image,ImageDraw,ImageFilter

OUT=Path(__file__).resolve().parents[1]/'textures'
OUT.mkdir(parents=True,exist_ok=True)
rng=np.random.default_rng(1739)
def noise(w,h,cols,rows):
    a=(rng.random((rows,cols))*255).astype('uint8')
    return np.asarray(Image.fromarray(a).resize((w,h),Image.Resampling.BICUBIC))/255-.5

def texture(name,base,kind):
    n=512
    y,x=np.mgrid[0:n,0:n]
    g=noise(n,n,5,12)
    if kind=='wood':
        grain=np.sin(y/3.3+g*4+np.sin(x/85)*1.8)
        v=grain*4+noise(n,n,7,112)*23+noise(n,n,50,192)*9+g*13
    else:
        v=2*noise(n,n,14,16)-19*np.exp(-np.abs(np.sin(x/51+y/65+g*2.5))*21)+4*g
    a=np.array(base)+v[:,:,None]
    Image.fromarray(np.uint8(a.clip(0,255))).save(OUT/(name+'.jpg'),quality=89)

texture('teak',(142,93,59),'wood')
texture('oak',(183,145,103),'wood')
texture('travertine',(201,189,167),'stone')
texture('ivory-marble',(215,205,185),'stone')

def panorama(name,typ):
    random.seed(75+typ)
    w,h=2048,768
    horizon=504 if typ==0 else 486
    y,x=np.mgrid[0:h,0:w]
    t=np.clip(y/horizon,0,1)
    palettes=[[(80,98,131),(220,155,133),(255,205,152),(153,141,151)],[(74,106,144),(167,161,175),(239,189,155),(111,147,163)],[(113,135,153),(194,174,165),(243,205,165),(165,150,151)]]
    top,mid,low,water=map(np.array,palettes[typ])
    a=top+(mid-top)*np.minimum(t*1.55,1)[:,:,None]+(low-mid)*np.maximum((t-.64)/.36,0)[:,:,None]
    cloud=noise(w,h,14,17)+.45*noise(w,h,37,49)+.18*noise(w,h,80,92)
    a+=np.maximum(cloud-.04,0)[:,:,None]*np.array([30,23,16])
    sunx=(.6,.68,.37)[typ]*w
    suny=horizon-(47,72,91)[typ]
    dist=np.sqrt((x-sunx)**2+(y-suny)**2)
    a+=np.exp(-dist/140)[:,:,None]*np.array([33,22,3])
    glow=np.clip((19-dist)/2,0,1)[:,:,None]
    a=a*(1-glow)+np.array([255,235,182])*glow
    depth=np.clip((y-horizon)/(h-horizon),0,1)
    waterc=water+(np.array([77,94,114])-water)*depth[:,:,None]
    waves=noise(w,h,40,220)+.65*noise(w,h,18,160)
    waterc+=5*waves[:,:,None]+(np.exp(-((x-sunx)/(26+depth*145))**2)*np.maximum(0,waves+.09)*143)[:,:,None]*np.array([1,.69,.32])
    a=np.where((y>=horizon)[:,:,None],waterc,a)
    im=Image.fromarray(np.uint8(a.clip(0,255))).convert('RGB')
    d=ImageDraw.Draw(im)
    for k in (0,1):
        amp=(19,11)[k] if typ!=1 else (7,3)[k]
        z=horizon-(8-k*4)
        pts=[(i,z-amp*(1+.6*math.sin(i*.006+k)+.38*math.sin(i*.012-.2)+.18*math.sin(i*.022))) for i in range(-3,w+8,6)]
        color=([(191,160,155),(162,142,141)] if typ==0 else [(175,160,161),(158,147,151)])[k]
        d.polygon(pts+[(w,horizon+3),(-3,horizon+3)],fill=color)
    if typ!=1:
        for j in range(290):
            bx=random.randrange(w)
            by=horizon+2
            bh=random.choice([3,4,6,8,11,14,23,28,35]) if typ==0 else random.randint(4,18)
            bw=random.randint(3,13)
            shade=random.randint(-9,10)
            col=(148+shade,135+shade,137+shade)
            d.rectangle((bx,by-bh,bx+bw,by),fill=col)
            if typ==2:
                d.polygon([(bx-1,by-bh),(bx+bw/2,by-bh-4),(bx+bw+1,by-bh)],fill=col)
    if typ==2:
        d.rectangle((0,horizon+4,w,h),fill=(134,133,122))
        for _ in range(650):
            px=random.randrange(w)
            py=random.randrange(horizon+5,h+10)
            r=random.randint(2,7)+int((py-horizon)/24)
            shade=random.randint(-12,11)
            d.ellipse((px-r,py-r,px+r,py+r),fill=(128+shade,132+shade,111+shade))
    im.save(OUT/(name+'.jpg'),quality=92)

for n,t in [('hangang-horizon',0),('gwangalli-horizon',1),('paris-horizon',2)]:
    panorama(n,t)
