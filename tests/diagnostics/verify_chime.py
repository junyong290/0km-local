"""Correlate the original chime with the actual browser mix. No sound is added."""
import json,sys,subprocess
from pathlib import Path
import numpy as np
ff,folder=sys.argv[1:3];folder=Path(folder)
delivery=len(sys.argv)>3
def read(p, timeline=False):
    filters=['-af','aresample=async=1:first_pts=0'] if timeline else []
    return np.frombuffer(subprocess.check_output([ff,'-loglevel','error','-i',str(p),'-vn',*filters,'-ac','1','-ar','12000','-f','f32le','-']),'<f4').astype(float)
src=read('client/public/audio/cabin-chime.mp3')
signal=read(sys.argv[3],True) if delivery else read(folder/'flight.webm')
offset=float(sys.argv[4]) if delivery else 0
proof=json.loads((folder/'proof.json').read_text())
def rms(x):return np.sqrt(np.mean(x*x))
rows=[]
for bell in proof['bells']:
    t=bell['audio']-proof['zero']+offset
    start=max(0,int((t-4)*12000))
    x=signal[start:int((t+8)*12000)]
    n=1<<(len(x)+len(src)).bit_length()
    corr=np.fft.irfft(np.fft.rfft(x,n)*np.conj(np.fft.rfft(src,n)),n)[:len(x)-len(src)+1]
    i=int(np.argmax(corr));part=x[i:i+len(src)]
    rows.append(dict(expected=t,observed=(start+i)/12000,correlation=float(corr[i]/(np.linalg.norm(src)*np.linalg.norm(part))),rmsDb=float(20*np.log10(rms(part)))))
out=dict(sampleRate=12000,peak=float(np.max(abs(signal))),events=rows)
print(json.dumps(out));(folder/('delivered.json' if delivery else 'signal.json')).write_text(json.dumps(out,indent=2))
assert len(rows)==2 and min(r['correlation'] for r in rows)>.25
assert all(abs(r['expected']-r['observed'])<.2 for r in rows)
