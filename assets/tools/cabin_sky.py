"""Generate the static cabin window backdrop with no external aircraft."""
from pathlib import Path
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[2]
w,h=1536,768
random=np.random.default_rng(843)
y,x=np.mgrid[0:h,0:w]
def layer(width,height):
    grid=(random.random((height,width))*255).astype('uint8')
    return np.asarray(Image.fromarray(grid).resize((w,h),Image.Resampling.BICUBIC))/255-.5
t=y/h
low=np.array([245,192,152]);high=np.array([91,119,155])
sky=high+(low-high)*np.clip(t*1.85,0,1)[:,:,None]
cloud=layer(13,24)+layer(35,48)*.38+layer(64,112)*.17+layer(185,240)*.07
distance=np.clip((t-.52)*2.1,0,1)
edge=.62+layer(9,2)*.065
density=np.clip(((t-edge)+cloud*(.02+.14*distance))*19,0,1)
value=np.clip(.52+cloud*.87,0,1)
shade=np.array([126,130,152])+(np.array([244,207,181])-np.array([126,130,152]))*value[:,:,None]
sky=sky*(1-density[:,:,None])+shade*density[:,:,None]
sky+=np.exp(-((x-w*.74)**2+(y-h*.52)**2)/(2*125**2))[:,:,None]*np.array([23,14,8])
path=root/'client/public/media/cabin-sky.jpg'
Image.fromarray(np.uint8(sky.clip(0,255))).save(path,quality=91)
