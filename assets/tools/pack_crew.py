"""Lossless GLB storage for the Atlas rig. Never round blended weights."""
import json,struct,hashlib,sys
from pathlib import Path

def compact(path):
    raw=path.read_bytes()
    size=struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:20+size]);data=raw[28+size:]
    views=doc['bufferViews'];acc=doc['accessors'];replace={}
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            attrs=p['attributes']
            for key in ['COLOR_0','WEIGHTS_0']:
                if key not in attrs:continue
                a=acc[attrs[key]];idx=a['bufferView'];v=views[idx]
                if a.get('byteOffset',0) or 'byteStride' in v or a['componentType']!=5126:continue
                start=v.get('byteOffset',0)
                if v['byteLength']!=a['count']*16:continue
                values=struct.unpack_from('<%df'%(a['count']*4),data,start)
                if all(x in (0.,1.) for x in values):
                    replace[idx]=bytes(int(x)*255 for x in values)
                    a.update(componentType=5121,normalized=True)
                    for k in ('min','max'):
                        if k in a:a[k]=[int(x)*255 for x in a[k]]
    blob=bytearray()
    for i,v in enumerate(views):
        start=v.get('byteOffset',0)
        b=replace.get(i,data[start:start+v['byteLength']])
        v.update(byteOffset=len(blob),byteLength=len(b))
        blob.extend(b);blob.extend(bytes(-len(b)%4))
    doc['buffers'][0]['byteLength']=len(blob)
    j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
    result=struct.pack('<4sIII4s',b'glTF',2,28+len(j)+len(blob),len(j),b'JSON')+j+struct.pack('<I4s',len(blob),b'BIN\0')+blob
    print('Exact binary streams',len(replace),len(raw),len(result))
    path.write_bytes(result)

if __name__=='__main__':
    f=Path(sys.argv[1]);compact(f)
    meta=f.with_suffix('.json');d=json.loads(meta.read_text(encoding='utf8'))
    d['sha256']=hashlib.sha256(f.read_bytes()).hexdigest()
    meta.write_text(json.dumps(d,indent=2)+'\n',encoding='utf8')
