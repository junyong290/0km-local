"""Inventory media without decoding or changing the user's originals."""
from pathlib import Path
import argparse,datetime,hashlib,json,re,subprocess
parser=argparse.ArgumentParser()
parser.add_argument('--ffmpeg',default='ffmpeg')
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
sources={'departure':'client/public/media/departure.mp4','cruise':'assets/source-media/cruise-original.mp4','landing':'client/public/media/landing.mp4'}
rows=[]
for shot,src in sources.items():
    for version,relative in [('original',src),('web','client/public/media/'+shot+'-web.mp4')]:
        p=root/relative
        with p.open('rb') as f: sha=hashlib.file_digest(f,'sha256').hexdigest()
        result=subprocess.run([args.ffmpeg,'-hide_banner','-i',str(p)],capture_output=True)
        info=result.stderr.decode('utf8','replace')
        dur=re.search(r'Duration: ([\d:.]+)',info).group(1)
        line=next(x.strip() for x in info.splitlines() if 'Video:' in x)
        rows.append(dict(phase=shot,version=version,file=relative,bytes=p.stat().st_size,sha256=sha,containerDuration=dur,videoStream=line))
out=root/'tests/evidence/v52/media/source-audit.json'
out.write_text(json.dumps(dict(at=datetime.datetime.now(datetime.timezone.utc).isoformat(),files=rows,review=dict(departure='Hangar stationary; apron dissolve; runway acceleration and nose rotation; at about 12.5 s the frontal shot clearly shows gear above the runway; airborne underside shot; edited climb over cloud layer.',cruise='Multiple exterior angles at cruise above the same orange cloud layer. No instrument or navigation telemetry supplied.',landing='Airborne approach; cut/dissolve to wheels on runway by 7.75 s. Ground rollout, apron and fade; exact wheel contact between shots is not visible.')),indent=2),encoding='utf8')
