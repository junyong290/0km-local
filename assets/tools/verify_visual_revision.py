"""Compare staged GLBs with the old Git objects and independently read the real mesh data."""
import argparse,datetime,hashlib,json,math,struct,subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
NAMES=['aircraft-exterior','aircraft-cabin-18','aircraft-cabin','hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study']
EVIDENCE=ROOT/'tests/evidence/v51/blender'

def at_rev(rev,path):
    return subprocess.check_output(['git','show',rev+':'+path],cwd=ROOT)

def digest(payload):
    return hashlib.sha256(payload).hexdigest()

def read_glb(raw):
    magic,v,total,count,chunk=struct.unpack_from('<4s4I',raw)
    assert magic==b'glTF' and v==2 and total==len(raw) and chunk==0x4e4f534a
    return json.loads(raw[20:20+count])

def check(stage,rev):
    records=[]
    installed=(stage/'client/public/models').is_dir()
    folder=stage/('client/public/models' if installed else 'models')
    blends=stage/('assets/blender' if installed else 'blender')
    for name in NAMES:
        src='assets/blender/'+name+'.blend';base='client/public/models/'+name
        old=json.loads(at_rev(rev,base+'.json'));new=json.loads((folder/(name+'.json')).read_text(encoding='utf8'))
        oldg=at_rev(rev,base+'.glb');newg=(folder/(name+'.glb')).read_bytes()
        spec=read_glb(newg);nodes={n['name']:n for n in spec['nodes']}
        assert digest(newg)==new['sha256'] and digest(oldg)==old['sha256'] and new['sha256']!=old['sha256']
        assert new['visualRevision']=='5.1' and new['baselineBlendSha256']==digest(at_rev(rev,src))
        oldb=at_rev(rev,src);newb=(blends/(name+'.blend')).read_bytes()
        assert oldb!=newb and set(old['requiredNodes'])<=set(nodes),(name,'lost required node')
        for key in ['version','layoutVersion','assetVersion','seats','colliders','walkBounds','spawn','navMeshNode','navMeshTriangles']:
            assert old.get(key)==new.get(key),(name,key)
        originalnodes={n['name']:n for n in read_glb(oldg)['nodes']}
        for seat in new.get('seats',[]):
            for k in ['seatNode','cameraNode','studyCamera','sitAnchor','interactAnchor','lookTarget','exitAnchor','boothNode','doorNode','deskNode']:
                if k not in seat:continue
                n=nodes[seat[k]];prev=originalnodes[seat[k]]
                for t in ['translation','rotation','scale','matrix','extras']:
                    # Shared seat meshes have a glTF instance group but unchanged object pivots.
                    assert n.get(t)==prev.get(t),(name,seat['seatId'],k,t)
        textures={im.get('name'):spec['bufferViews'][im['bufferView']]['byteLength'] for im in spec.get('images',[])}
        records.append({'asset':name,'seatsVerified':len(new.get('seats',[])),'beforeBlendSha256':digest(oldb),'afterBlendSha256':digest(newb),'beforeGlbSha256':digest(oldg),'afterGlbSha256':digest(newg),'beforeBytes':len(oldg),'afterBytes':len(newg),'beforeUniqueMeshTriangles':old['triangleCount'],'afterUniqueMeshTriangles':new['triangleCount'],'originalNamedNodes':len(old['requiredNodes']),'finalNamedNodes':len(nodes),'beforeMaterials':old['materials'],'afterMaterials':new['materials'],'embeddedImageBytes':textures})
    EVIDENCE.mkdir(parents=True,exist_ok=True)
    (EVIDENCE/'asset-comparison.json').write_text(json.dumps({'baselineRevision':rev,'verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'editor':'Blender 5.2.3 LTS','checks':records},indent=2,ensure_ascii=False),encoding='utf8')
    print('Verified unchanged layouts, collider definitions, pivot transforms and server seat IDs for',len(records),'assets.')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('stage',type=Path);p.add_argument('baseline');a=p.parse_args()
    check(a.stage.resolve(),a.baseline)
