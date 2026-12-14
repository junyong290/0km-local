import bpy,sys,numpy as np
from pathlib import Path
out=Path('work/street/refs').resolve()
out.mkdir(exist_ok=True,parents=True)
for id,path in zip(['croc','leopard'],sys.argv[sys.argv.index('--')+1:]):
    image=bpy.data.images.load(path)
    w,h=image.size
    data=np.empty(w*h*4,dtype=np.float32);image.pixels.foreach_get(data);data=data.reshape(h,w,4)
    for label,(left,right) in zip(('front','side','back'),[(0,506),(497,1258),(1258,1774)] if id=='croc' else [(0,592),(592,1208),(1208,1774)]):
        x,y=int(left*w/1774),int(right*w/1774)
        piece=bpy.data.images.new(id+' '+label,y-x,h,alpha=True)
        piece.pixels.foreach_set(data[:,x:y].flatten())
        piece.file_format='PNG';piece.filepath_raw=str(out/(id+'-'+label+'.png'));piece.save()
    print(id,w,h,flush=True)
