// A single per-machine loopback guard. The desktop launcher still checks
// datadir, process ownership and the complete API before reusing any port.
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const os = require('node:os')
const {spawn} = require('node:child_process')
const {once} = require('node:events')
const wait = require('node:timers/promises').setTimeout
const state = path.resolve(__dirname,'../server/.runtime/studio')
const enabled = () => fs.existsSync(path.join(state,'watch.enabled'))
const log = s => fs.appendFileSync(path.join(state,'startup.log'),new Date().toISOString()+' monitor '+s+'\r\n')

async function healthy() {
  try {
    const r = await fetch('http://127.0.0.1:18388/api/v1/health',{
      signal:AbortSignal.timeout(4500),redirect:'error'})
    const data = await r.json()
    return r.ok && data.status==='UP' && data.database==='zkm_v5_studio'
  } catch { return false }
}
async function watch() {
  const lock=net.createServer(socket=>socket.end())
  lock.listen('\\\\.\\pipe\\0km-studio-monitor-18388')
  await once(lock,'listening')
  let failures=0, attempts=0
  try {
    log('started '+process.pid)
    while(enabled()) {
      await wait(12000)
      if(!enabled())break
      if(await healthy()) { failures=attempts=0; continue }
      if(++failures<2 || !enabled())continue
      failures=0
      if(os.freemem()<1024*1024*1100) {log('recovery deferred, low RAM');continue}
      if(++attempts>3) {log('recovery paused. Relaunch Studio after checking the logs.');break}
      log('checking stopped services, attempt '+attempts)
      const p=spawn(process.execPath,[path.join(__dirname,'start-desktop.cjs'),'--repair','--no-browser'],
        {cwd:path.resolve(__dirname,'..'),windowsHide:true,stdio:'ignore'})
      const [code]=await once(p,'exit')
      log('launcher exit '+code)
    }
  } finally {lock.close()}
}
watch().catch(e=>{if(e.code!=='EADDRINUSE'){log('stopped '+e.name);process.exitCode=1}})
