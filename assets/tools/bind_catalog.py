"""Stamp the actual API record IDs into publishable scene manifests."""
from pathlib import Path
import json,urllib.request,sys
ROOT=Path(__file__).resolve().parents[2]
models=ROOT/'client/public/models'
port=int(sys.argv[1]) if len(sys.argv)>1 else 18385
spaces=json.loads(urllib.request.urlopen(f'http://127.0.0.1:{port}/api/v1/spaces',timeout=15).read())
evidence=[]
for s in spaces:
    slug=s['slug'];path=models/(slug+'.json')
    if not path.is_file():continue
    data=json.loads(path.read_text(encoding='utf8'))
    if not s['primaryLandmarkId']:continue
    binding=dict(spaceId=s['id'],slug=slug,cityId=s['cityId'],primaryLandmarkId=s['primaryLandmarkId'])
    data.update(binding,previewAsset='/models/'+slug+'.jpg',
                dependencies=[data['template']+'@'+data['templateVersion'],'avatar-base@1.0.0'],
                ambientAudio=None)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
    evidence.append(binding)
(ROOT/'tests/evidence/blender/catalog-bindings.json').write_text(json.dumps(evidence,indent=2))
print('Bound verified studio records:',len(evidence))
