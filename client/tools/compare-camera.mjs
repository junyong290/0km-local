// Reproduce either revision in the existing working directory without a checkout.
import {createServer} from 'vite'
import {execFileSync,spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const mode=process.argv[2],old=mode==='baseline'
if(!['baseline','after','film'].includes(mode))throw Error('baseline, after or film')
const files=new Map()
if(old)for(const name of ['Room.vue','scene.ts','Flight.vue','FlightPlayer.vue','ModelView.vue','aircraftBackdrop.ts','aircraftSeats.ts','boardingScene.ts','cabinLight.ts','flightSound.ts','soundMix.ts','windowRanges.ts']){
 files.set('/src/'+name,execFileSync('git',['show','c8c1f43:client/src/'+name],{encoding:'utf8'}))
}
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:18446,strictPort:true,open:false,hmr:false},plugins:[{
 name:'review-local-revision',enforce:'pre',
 load(id){if(!id.includes('?'))return files.get(id.replaceAll('\\','/').slice(process.cwd().length))},
 configureServer(s){s.middlewares.use((req,res,next)=>{
   const file=req.url.split('?')[0]
   if(old&&file==='/models/hangang-sunset.glb'){
     const src=path.resolve('public/models/hangang-sunset.glb')
     res.setHeader('Content-Type','model/gltf-binary')
     res.setHeader('Content-Length',fs.statSync(src).size);return fs.createReadStream(src).pipe(res)
   }
   if(!old||!/^\/models\/aircraft-cabin-studio\.(json|glb)$/.test(file))return next()
   const src=path.resolve('../../final-review/original',path.basename(file))
   res.setHeader('Content-Type',file.endsWith('.json')?'application/json':'model/gltf-binary')
   res.setHeader('Content-Length',fs.statSync(src).size);fs.createReadStream(src).pipe(res)
 })}
}]})
try{
 await server.listen()
 const proc=spawn(process.execPath,[process.env.CAMERA_MOBILE==='1'?'tests/client/mobile-performance.cjs':'tests/client/final-camera.cjs',mode],{cwd:'..',env:{...process.env,CAMERA_ORIGIN:'http://127.0.0.1:18446'},stdio:'inherit',windowsHide:true})
 process.exitCode=await new Promise(resolve=>proc.on('exit',resolve))
}finally{await server.close()}
