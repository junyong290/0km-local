"""Render original looping soundscapes. Run with Python 3 and ffmpeg on PATH."""
import argparse, array, hashlib, json, math, random, subprocess, tempfile, wave
from pathlib import Path

parser=argparse.ArgumentParser()
parser.add_argument('--ffmpeg', default='ffmpeg')
args=parser.parse_args()
out=Path(__file__).resolve().parents[1]/'client/public/audio'
out.mkdir(exist_ok=True)
rate=24000
seconds=16
fade=rate
tracks=['engine','rain','wind','water','waves','forest','white','typing']
rows=[]
for index,name in enumerate(tracks):
    rng=random.Random(5200+index)
    buf=[]; low=mid=prev=0; event=0; pitch=1
    for i in range(rate*seconds+fade):
        t=i/rate
        n=rng.uniform(-1,1)
        low+=.012*(n-low); mid+=.19*(n-mid)
        if name=='engine':
            x=low*.7+.05*math.sin(2*math.pi*55*t)+.025*math.sin(2*math.pi*111*t)
        elif name=='rain':
            if rng.random()<.0008: event=rng.uniform(.05,.25);pitch=rng.uniform(840,2000)
            event*=.991
            x=.22*mid+.10*(n-prev)+event*math.sin(2*math.pi*pitch*t)
        elif name=='wind':
            x=low*(.65+.32*math.sin(t*.9)+.17*math.sin(t*1.53))
        elif name=='water':
            if rng.random()<.0006: event=rng.uniform(.05,.21);pitch=rng.uniform(550,1150)
            event*=.9975
            x=.22*mid+event*math.sin(2*math.pi*pitch*t+3*math.sin(22*t))
        elif name=='waves':
            swell=(.5-.5*math.cos(t*2*math.pi/8))**1.9
            x=(1.1*low+.35*mid)*(.16+swell)
        elif name=='forest':
            pulse=max(0,math.sin(2.75*t))**14*max(0,math.cos(.66*t))**2
            x=.4*low+.08*pulse*math.sin(2*math.pi*2050*t+45*math.sin(19*t))
        elif name=='typing':
            if event<.0001 and rng.random()<.00018: event=rng.uniform(.26,.78); pitch=rng.uniform(560,950)
            event*=.991
            x=event*(.65*n+.35*math.sin(2*math.pi*pitch*t))
        else: x=n*.25
        prev=n;buf.append(x)
    # First second is preroll. End crossfades into its exact phase before frame zero.
    clip=buf[fade:]
    for i in range(fade):
        a=.5-.5*math.cos(math.pi*i/(fade-1))
        clip[-fade+i]=(1-a)*clip[-fade+i]+a*buf[i]
    rms=math.sqrt(sum(v*v for v in clip)/len(clip)); gain=min(.12/max(.00001,rms),.71/max(map(abs,clip)))
    pcm=array.array('h',(round(v*gain*32767) for v in clip))
    with tempfile.TemporaryDirectory() as tmp:
        wav=Path(tmp)/'source.wav'
        with wave.open(str(wav),'wb') as f:
            f.setparams((1,2,rate,len(pcm),'NONE','not compressed'));f.writeframes(pcm.tobytes())
        path=out/(name+'.ogg')
        subprocess.run([args.ffmpeg,'-nostdin','-loglevel','error','-y','-i',str(wav),'-c:a','libvorbis','-q:a','3',str(path)],check=True)
    rows.append(dict(id=name,file='/audio/'+name+'.ogg',sampleRate=rate,channels=1,durationSeconds=seconds,loopStart=0,loopEnd=seconds,pcmRms=round(gain*rms,5),pcmPeak=max(map(abs,pcm))/32768,pcmBoundaryStep=abs(pcm[-1]-pcm[0])/32768,sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
(out/'manifest.json').write_text(json.dumps(dict(version='5.2',source='Original procedural synthesis by 0km, scripts/build-ambience.py; no field recordings or user audio',usage='Project-owned; local and web distribution permitted',tracks=rows),indent=2),encoding='utf8')
