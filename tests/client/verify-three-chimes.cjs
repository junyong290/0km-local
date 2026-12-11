// From the Studio root: node tests/client/verify-three-chimes.cjs <capture> <ffmpeg>
// Match the supplied MP3 across the entire recorded app bus, independently of event logs.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const {execFileSync:run}=require('child_process')
const root=path.resolve(process.argv[2]),ff=process.argv[3]||'ffmpeg',file=f=>path.join(root,f)
const proof=JSON.parse(fs.readFileSync(file('proof.json')))
function samples(input){
 const b=run(ff,['-loglevel','error','-i',input,'-ac','1','-ar','2000','-f','f32le','-'],{maxBuffer:8e6})
 return new Float32Array(b.buffer,b.byteOffset,b.length/4)
}
const ref=samples('client/public/audio/cabin-chime.mp3'),mix=samples(file('flight.webm'))
function score(offset,stride=1){
 let xx=0,xy=0,yy=0
 for(let i=0;i<ref.length;i+=stride){
  const a=ref[i],b=mix[offset+i];xx+=a*a;xy+=a*b;yy+=b*b
 }
 return xx>0 && yy>0 ? xy/Math.sqrt(xx*yy) : 0
}
const peaks=[]
for(let i=0;i+ref.length<=mix.length;i++){
 if(score(i,37)<.42)continue
 const r=score(i)
 if(r<.45)continue
 const last=peaks.at(-1)
 if(last&&i-last.index<ref.length){if(r>last.r)Object.assign(last,{index:i,r})}
 else peaks.push({index:i,r})
}
console.log('Recorded matches',peaks)
assert.equal(peaks.length,3)
const matches=peaks.map(({index,r},i)=>{
 const stage=['departure','cruise','landing'][i],bell=proof.bells[i]
 const film=proof.films.find(f=>f.src.includes(stage))
 const delayMs=bell.at-film.at
 const fromAudioStart=index/2000
 assert(Math.abs(fromAudioStart-(bell.audio-proof.zero))<.35)
 return {stage,delayMs,mediaTime:bell.mediaTime,fromAudioStart,correlation:r}
})
fs.writeFileSync(file('matches.json'),JSON.stringify(matches,null,2))
console.log(matches)
if(process.argv.includes('--audio-only'))process.exit(0)
const take=fs.readdirSync(root).filter(x=>x.startsWith('take-')).sort().at(-1)
const shift=Number(fs.readFileSync(file(take+'/offset.txt')))
assert(Number.isFinite(shift))
run(ff,['-loglevel','error','-y','-threads','2','-f','concat','-safe','0','-i',file(take+'/frames.txt'),
 '-itsoffset',String(shift),'-i',file('flight.webm'),'-map','0:v','-map','1:a','-vf','fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2',
 '-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',file('three-chimes.mp4')],{stdio:'inherit'})
