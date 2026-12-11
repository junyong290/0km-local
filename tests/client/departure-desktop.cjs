// Compare the real Chrome window against the unmodified sources without
// changing any checkout. Browser traffic stays on loopback and the check DB.
const { execFileSync, spawn } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const repo=path.resolve(__dirname,'../..')
const root=path.join(repo,'client')
const out=path.resolve(repo,'../departure-fps/desktop')
const files=['Flight.vue','FlightPlayer.vue','RouteMap.vue','boardingScene.ts',
  'boardingTicket.ts','flight-player.css','main.ts']
async function run(version,mode) {
  const {createServer,normalizePath}=await import('../../client/node_modules/vite/dist/node/index.js')
  const originals=new Map()
  if(version==='base')for(const file of files){
    const name='client/src/'+file
    originals.set(normalizePath(path.join(repo,name)),execFileSync('git',['show','b0b6f6f:'+name],{cwd:repo,encoding:'utf8'}))
  }
  const seen=new Set()
  process.chdir(root)
  process.env.ZERO_API_ORIGIN='http://127.0.0.1:18389'
  const server=await createServer({
    root,cacheDir:path.join(repo,'work','departure-vite-cache'),
    logLevel:'error',server:{host:'127.0.0.1',port:18391,strictPort:true,hmr:false,
      headers:{'X-Departure-Version':version}},
    plugins:[{name:'compare-checkout',enforce:'pre',load(id){
      // Vue imports external styles with ?vue&type=style&src=true.
      const file=id.includes('.css?') ? id.split('?')[0] : id
      if(originals.has(file)){seen.add(file);return originals.get(file)}
    }}]
  })
  const dir=path.join(out,version)
  fs.mkdirSync(dir,{recursive:true})
  try{
    await server.listen()
    const log=fs.openSync(path.join(dir,mode+'.log'),'w')
    try{
      const child=spawn(process.execPath,[path.join(__dirname,'departure.cjs'),mode],{
        cwd:repo,stdio:['ignore',log,log],
        env:{...process.env,SHOW_CHROME:'1',DEPARTURE_PAIR:version,DEPARTURE_OUT:dir}
      })
      const code=await new Promise((resolve,reject)=>{child.on('exit',resolve);child.on('error',reject)})
      if(code!==0)throw Error(version+' '+mode+' failed. See '+dir)
      if(seen.size!==originals.size)throw Error('Incomplete baseline '+JSON.stringify([...seen]))
      console.log('PASS',version,mode)
    }finally{fs.closeSync(log)}
  }finally{await server.close()}
}
async function main(){
  for(const i of process.argv.slice(2)){
    const versions=process.env.DEPARTURE_TUNED_ONLY ? ['tuned'] :
      Number(i)%2?['base','tuned']:['tuned','base']
    for(const v of versions)await run(v,'sample'+i)
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
