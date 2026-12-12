// Run on an operator's interactive terminal. Only the hash crosses the CLI.
import {randomBytes,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {existsSync} from 'node:fs'
const [host,cli,config]=process.argv.slice(2)
if(!process.stdout.isTTY||!/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host)||!cli||!existsSync(cli)||!config||!existsSync(config)){
  throw Error('Use an interactive terminal: node invite.mjs <worker hostname> <wrangler/bin/wrangler.js> <local config>')
}
const code=randomBytes(32).toString('base64url')
const hash=createHash('sha256').update(code).digest('hex')
const sql="INSERT INTO invites(uid,expires) VALUES('"+hash+"',"+(Date.now()+604800000)+")"
const call=spawnSync(process.execPath,[resolve(cli),'d1','execute','mate-trial','--remote','--config',resolve(config),'--command',sql,'--yes'],{stdio:'inherit'})
if(call.status!==0)throw Error('Invitation was not confirmed')
process.stdout.write(host+'#'+code+'\n')
