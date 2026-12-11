// Keep standard streams independent of the launching terminal. Node's detached
// Windows process gets its own process group. Only loopback services use this.
const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {once} = require('node:events')

module.exports = async function start(name, program, args, cwd, env) {
  const file = ext => path.join(env.ZKM_V5_RUNTIME, name + '.' + ext)
  const out = fs.openSync(file(name === 'mysql' ? 'stdout' : 'log'), 'a')
  let err
  try {
    err = fs.openSync(file('err'), 'a')
    const proc = spawn(program, args, {
      cwd, env, detached:true, windowsHide:true, stdio:['ignore',out,err],
    })
    await once(proc, 'spawn')
    proc.unref()
    fs.writeFileSync(file('pid'), String(proc.pid))
    return proc
  } finally {
    fs.closeSync(out)
    if (err !== undefined) fs.closeSync(err)
  }
}
