"""Measure the three selected movie soundtracks with the Blender audio decoder."""
from pathlib import Path
import json,math,sys,wave
import numpy as np
import bpy
ROOT=Path(__file__).resolve().parents[2]
scratch=Path(sys.argv[sys.argv.index('--')+1]);scratch.mkdir(exist_ok=True,parents=True)
source=Path(sys.argv[sys.argv.index('--')+2])
report=[]
for role,original in [('departure','이륙영상.mp4'),('cruise','상공영상.mp4'),('landing','착륙영상.mp4')]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.fps=30
    track=scene.sequence_editor_create().strips.new_sound(role,str(source/original),channel=1,frame_start=1)
    scene.frame_start=1;scene.frame_end=track.frame_duration
    wav=scratch/(role+'.wav')
    bpy.ops.sound.mixdown(filepath=str(wav),container='WAV',codec='PCM',format='S16',accuracy=1024)
    with wave.open(str(wav),'rb') as f:
        assert f.getsampwidth()==2
        signal=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(float)/32768
        peak=np.max(np.abs(signal));rms=math.sqrt(float(np.mean(signal**2)))
        report.append(dict(role=role,channels=f.getnchannels(),hz=f.getframerate(),rmsDbFS=round(20*math.log10(max(1e-12,rms)),2),
                           peakDbFS=round(20*math.log10(max(1e-12,peak)),2),fullScaleSamples=int(np.sum(np.abs(signal)>=32767/32768))))
(ROOT/'tests/evidence/blender/media/audio-levels.json').write_text(json.dumps(report,indent=2))
