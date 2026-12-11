"""Decode the delivered Ogg files and compare loop seams with their own normal transients."""
import argparse,array,json,math,subprocess
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--ffmpeg',default='ffmpeg');args=p.parse_args()
root=Path(__file__).resolve().parents[1];audio=root/'client/public/audio'
rows=[]
for file in sorted(audio.glob('*.ogg')):
    run=subprocess.run([args.ffmpeg,'-nostdin','-loglevel','error','-i',str(file),'-f','f32le','-ac','1','-ar','24000','pipe:1'],capture_output=True,check=True)
    v=array.array('f');v.frombytes(run.stdout)
    differences=sorted(abs(a-b) for a,b in zip(v,v[1:]))
    seam=abs(v[0]-v[-1]);natural=differences[round((len(differences)-1)*.999)]
    rows.append(dict(track=file.stem,samples=len(v),decodedSeconds=len(v)/24000,peak=max(map(abs,v)),rms=math.sqrt(sum(x*x for x in v)/len(v)),boundaryStep=seam,p999NaturalStep=natural,seamWithinNaturalRange=seam<=natural,clippedSamples=sum(abs(x)>=1 for x in v)))
report={'method':'Decode shipped Ogg to 24 kHz mono float. Compare the end-to-start sample change with the 99.9th percentile of ordinary adjacent-sample changes. The browser separately exercises AudioBufferSource loops and mixed output.','rows':rows}
(root/'tests/evidence/v52/controls/audio-seams.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print([(r['track'],r['seamWithinNaturalRange'],r['clippedSamples']) for r in rows])
