"""Regenerate the small, shared cabin maps. Requires Pillow, NumPy and a sans font."""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[2]
dest = root/'assets/textures/cabin'
dest.mkdir(exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument('--font', default='C:/Windows/Fonts/segoeui.ttf')
font = parser.parse_args().font

# Periodic grain with different physical wavelengths. Keep values in tangent space.
rng = np.random.default_rng(8)
y, x = np.mgrid[:256, :256] * (np.pi/128)
def noise(n):
    p = rng.standard_normal((n,n))
    p = np.tile(p, (3,3)).astype('float32')
    return np.asarray(Image.fromarray(p).resize((768,768),Image.Resampling.BICUBIC))[256:512,256:512]
def normal(name, h):
    u = np.roll(h,1,1)-np.roll(h,-1,1)
    v = np.roll(h,-1,0)-np.roll(h,1,0)
    n = np.stack((u,v,np.ones_like(u)),axis=2)
    n /= np.linalg.norm(n,axis=2,keepdims=True)
    Image.fromarray(np.round(127.5+127.5*n).astype('uint8')).save(dest/(name+'.png'))
normal('nappa', .095*noise(104)+.057*noise(52)+.16*np.sin(9*y+noise(7)+.3*np.sin(7*x))+.022*noise(256))
normal('twill', .10*np.sin(64*x)*np.cos(64*y)+.09*np.sin(32*(x+y))+.016*noise(256))
normal('satin', .021*noise(121)+.009*noise(256))
normal('veneer', .042*np.sin(41*x+.76*np.sin(3*y+2*x))+.019*np.cos(85*x+.41*np.sin(5*y))+ .012*noise(145))
# One atlas, with true booking IDs (the first six rows are non-sequential).
rows = json.loads((root/'client/public/models/aircraft-cabin-premium.json').read_text(encoding='utf8'))['physicalRows']
a=Image.new('RGB',(1024,1024),'#373b3c')
d=ImageDraw.Draw(a)
for i,row in enumerate(rows):
    for side in range(2):
        ids=row[:len(row)//2] if side==0 else row[len(row)//2:]
        d.text((side*512+256,i*64+31),'    '.join(ids),font=ImageFont.truetype(font,40),anchor='mm',fill='#f6e9ce')
a.save(dest/'placards.png')
# Dim standby graphic printed once into the display atlas. No video or live data here.
im=Image.new('RGB',(768,432))
d=ImageDraw.Draw(im)
for j in range(432):
    f=j/432
    d.line((0,j,768,j),fill=tuple(int(a+(b-a)*f) for a,b in zip((13,23,32),(52,71,81))))
for i in range(3):
    d.polygon([(0,432)]+[(u,round(355+24*i+27*np.sin(u/127+2*i)+10*np.cos(u/52+i))) for u in range(769)]+[(768,432)],fill=['#354652','#263842','#1c2c36'][i])
d.text((384,178),'0km',font=ImageFont.truetype(font,62),anchor='mm',fill='#d8ccac')
d.text((384,243),'A   I   R   W   A   Y   S',font=ImageFont.truetype(font,16),anchor='mm',fill='#acb6b7')
im.save(dest/'standby.png')
