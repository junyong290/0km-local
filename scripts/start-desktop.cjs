// Personal Windows shortcut. Reuse the existing installation only.
// No initialization, migrations, package installs, process termination or elevation.
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const {execFileSync, spawn} = require('node:child_process')
const {once} = require('node:events')
const wait = require('node:timers/promises').setTimeout
const start = require('./start-worker.cjs')
const root = path.resolve(__dirname, '..')
const server = path.join(root, 'server'), client = path.join(root, 'client')
const state = path.join(server, '.runtime', 'studio')
const mysql = process.env.ZKM_V5_MYSQL_HOME || path.join(server,'.runtime','mysql-tools')
const db = path.join(state,'mysql')
const host = '127.0.0.1', api = 'http://127.0.0.1:18387', web = 'http://127.0.0.1:18388'
const read = file => fs.readFileSync(path.join(state,file),'utf8').trim()
const log = message => {
  console.log(message)
  if (fs.existsSync(state)) fs.appendFileSync(path.join(state,'startup.log'),new Date().toISOString()+' '+message+'\r\n')
}
const env = {...process.env, ZKM_V5_RUNTIME:state,ZKM_V5_DB_PORT:'13387',ZKM_V5_SERVER_PORT:'18387',
  ZERO_CLIENT_PORT:'18388',ZERO_API_ORIGIN:api,SERVER_SERVLET_SESSION_COOKIE_NAME:'STUDIO_PRIVATE_SID',
  ZKM_V5_CATALOG:path.join(root,'data','catalog.json'),ZKM_V5_DATA_ROOT:path.join(root,'data'),
  ZKM_V5_MODELS:path.join(client,'public','models'),ZKM_V5_TEST_EVIDENCE:path.join(state,'evidence')}
delete env.ZKM_V5_DB_PASSWORD
delete env.ZKM_V5_LIVE_TEST
delete env.MYSQL_PWD

const repair=process.argv.includes('--repair')
const monitor=path.join(state,'watch.enabled')
function listener(port) {
  const rows = execFileSync(path.join(process.env.SystemRoot,'System32','netstat.exe'),['-ano','-p','tcp'],
    {windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024})
  for (const line of rows.split('\n')) {
    const [proto,local,remote,,pid] = line.trim().split(/\s+/)
    if (proto !== 'TCP' || remote !== '0.0.0.0:0') continue
    if (local === '0.0.0.0:'+port) throw Error('Wildcard port conflict on '+port)
    if (local === host+':'+port) return Number(pid)
  }
  return 0
}
async function ensure(name,port,launch,verify) {
  let proc
  const owner = listener(port)
  if (owner) {
    // MySQL may spawn a child listener. Verify its exact data directory in SQL.
    if (name !== 'mysql' && (!fs.existsSync(path.join(state,name+'.pid')) || +read(name+'.pid') !== owner))
      throw Error('Port '+port+' belongs to another process (PID '+owner+'). It was left running.')
    log('Checking existing '+name+' on '+port+' (PID '+owner+')')
    await verify()
  } else {
    if(repair&&!fs.existsSync(monitor))throw Error('Shutdown requested')
    log('Starting '+name+' on '+port)
    proc = await launch()
    const deadline = Date.now()+150000
    for (;;) {
      if (proc.exitCode !== null || proc.signalCode) throw Error(name+' exited. Check '+name+'.err and '+name+'.log')
      try { await verify(); break } catch (e) {
        if (Date.now()>deadline) throw Error(name+' readiness timeout. '+e.message)
        await wait(700)
      }
    }
  }
  const pid = listener(port)
  if (!pid || (name !== 'mysql' && pid !== +read(name+'.pid'))) throw Error('Unexpected listener on '+port)
  log(name+' ready on '+host+':'+port+' (PID '+pid+')')
}
async function get(url,json=true) {
  const r=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'})
  if(!r.ok)throw Error(url+' HTTP '+r.status)
  return json?r.json():r.text()
}
async function health(base) {
  const h=await get(base+'/api/v1/health')
  if(h.status!=='UP'||h.database!=='zkm_v5_studio')throw Error('Unexpected database at '+base)
  const landmarks=await get(base+'/api/v1/landmarks')
  if(!Array.isArray(landmarks)||!landmarks.length)throw Error('Landmarks unavailable at '+base)
  const spaces=await get(base+'/api/v1/spaces')
  if(!JSON.stringify(spaces).includes('hangang-sunset'))throw Error('Studio spaces unavailable at '+base)
}
async function main(){
  log('Starting existing Studio at '+root+' with '+process.execPath)
  const lock=net.createServer()
  lock.listen('\\\\.\\pipe\\0km-studio-desktop-18388')
  await once(lock,'listening')
  try {
    for(const f of [path.join(db,'mysql'),path.join(db,'zkm_v5_studio'),path.join(db,'ibdata1'),
      path.join(client,'node_modules/vite/bin/vite.js'),path.join(client,'public/models/aircraft-cabin-studio.glb')])
      if(!fs.existsSync(f))throw Error('Missing existing file or folder: '+f)
    const password=read('app.pass')
    if(!password||read('provisioned')!=='zkm_v5_studio'||read('zkm-v5-native-runtime')!=='zkm-v5-native-runtime/1')
      throw Error('Existing database metadata is incomplete. No database was created.')
    const expected=JSON.parse(fs.readFileSync(path.join(client,'public/models/aircraft-cabin-studio.json'),'utf8'))
    const mysqlBin=path.join(mysql,'bin')
    await ensure('mysql',13387,()=>start('mysql',path.join(mysqlBin,'mysqld.exe'),[
      '--no-defaults','--basedir='+mysql,'--datadir='+db,'--port=13387','--bind-address='+host,'--mysqlx=OFF',
      '--innodb-buffer-pool-size=64M','--table-open-cache=256','--table-definition-cache=400','--temptable-max-ram=32M',
      '--performance-schema-max-table-instances=512','--performance-schema-max-table-handles=512',
      '--default-time-zone=+00:00','--log-error='+path.join(state,'mysql.log')
    ],server,env),()=>{
      const dir=execFileSync(path.join(mysqlBin,'mysql.exe'),['--no-defaults','--protocol=TCP','--connect-timeout=3',
        '--host='+host,'--port=13387','--user=zkm_v5_app','-N','-B','-r','zkm_v5_studio','-e','SELECT @@datadir'],
        {encoding:'utf8',windowsHide:true,timeout:7000,env:{...env,MYSQL_PWD:password},stdio:['ignore','pipe','pipe']}).trim()
      if(fs.realpathSync(dir).toLowerCase()!==fs.realpathSync(db).toLowerCase())throw Error('Unexpected MySQL data directory')
    })
    await ensure('api',18387,()=>{
      const jar=path.join(state,'studio-api.jar'),built=path.join(server,'target','studio-api-0.1.0.jar')
      if(fs.existsSync(built))fs.copyFileSync(built,jar)
      if(!fs.existsSync(jar))throw Error('Existing API jar missing')
      return start('api','java.exe',['-Xms48m','-Xmx256m','-XX:ActiveProcessorCount=4','-XX:+UseG1GC',
        '-XX:G1PeriodicGCInterval=30000','-Dfile.encoding=UTF-8','-jar',jar],server,{...env,ZKM_V5_DB_PASSWORD:password})
    },()=>health(api))
    await ensure('web',18388,()=>start('web',process.execPath,['node_modules/vite/bin/vite.js','--host',host,
      '--port','18388','--strictPort'],client,{...env,CI:'true'}),async()=>{
      await health(web)
      if(!(await get(web+'/',false)).includes('id="app"'))throw Error('Studio homepage missing')
      await get(web+'/src/main.ts',false)
      const cabin=await get(web+'/models/aircraft-cabin-studio.json')
      if(cabin.assetVersion!==expected.assetVersion||cabin.seats.length!==expected.seats.length)throw Error('Wrong cabin asset')
    })
    log('Ready '+web+'/#/  Cabin '+expected.assetVersion+' ('+expected.seats.length+' seats)')
    if(repair)return
    fs.writeFileSync(monitor,'studio')
    const guard=spawn(process.execPath,[path.join(__dirname,'studio-watch.cjs')],{
      cwd:root,env,windowsHide:true,stdio:'ignore',detached:true})
    await once(guard,'spawn')
    guard.unref()
    if(fs.existsSync(path.join(state,'fixed-invite.txt'))&&!listener(18440)){
      const service=spawn(process.execPath,[path.join(root,'scripts/fixed-invite.mjs'),'serve'],{
        cwd:root,env,windowsHide:true,stdio:'ignore',detached:true})
      await once(service,'spawn');service.unref()
      log('Invitation check started. See fixed-invite.log for public HTTPS readiness.')
    }
    if(!process.argv.includes('--no-browser')){
      const chrome=[env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA].filter(Boolean)
        .map(dir=>path.join(dir,'Google','Chrome','Application','chrome.exe')).find(fs.existsSync)
      if(!chrome)throw Error('Chrome missing. Open '+web+'/#/ manually.')
      const browser=spawn(chrome,[web+'/#/'],{stdio:'ignore',detached:true})
      await once(browser,'spawn')
      browser.unref()
      log('Opened Chrome homepage')
    }
  }finally{lock.close()}
}
main().catch(e=>{
  if(e.code==='EADDRINUSE' && e.syscall==='listen'){log('A Studio launch is already in progress.');return}
  log('FAILED '+e.message)
  console.error('See '+state+' for startup.log and the server logs.')
  process.exitCode=1
})
