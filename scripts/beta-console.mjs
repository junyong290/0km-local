import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {readPass,setPass} from './beta-access.mjs'

const state=fileURLToPath(new URL('../server/.runtime/studio/',import.meta.url))
const mode=process.argv[2]
const origin=readFileSync(state+'fixed-invite.txt','utf8').trim()
if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(origin))throw Error('먼저 Start-Fixed로 고정 주소를 확인하세요.')
if(mode==='stop'){
  setPass(state,'stop')
  console.log('전체 체험을 종료하고 체험 인증을 해제했습니다. 기존 비행 초대와 로컬 서버는 유지합니다.')
  process.exit()
}
if(mode==='start'){
  execFileSync(process.execPath,['scripts/start-desktop.cjs','--no-browser'],{windowsHide:true,stdio:'inherit'})
  // Reuse the dedicated persistent mapping. Do not replace any other site.
  const config=JSON.parse(execFileSync('tailscale.exe',['funnel','status','--json'],{encoding:'utf8',windowsHide:true}))
  const target=new URL(origin).hostname+':443'
  const web=config.Web?.[target]
  if(!config.TCP?.[443]&&!web){
    execFileSync('tailscale.exe',['funnel','--bg','--https=443','http://127.0.0.1:18440'],{windowsHide:true})
  }else if(web?.Handlers?.['/']?.Proxy!=='http://127.0.0.1:18440'||!config.AllowFunnel?.[target]){
    throw Error('기존 443 연결이 이 초대 서버와 다릅니다. 연결 설정은 변경하지 않았습니다.')
  }
  setPass(state,'start')
  await delay(6000)
}
if(mode==='rotate'){
  if(!readPass(state)?.enabled)throw Error('베타를 먼저 시작하세요.')
  setPass(state,'rotate')
  console.log('이전 체험 코드는 만료되었습니다.')
}
if(mode==='show'||mode==='rotate'){
  const pass=readPass(state)
  if(!pass?.enabled)throw Error('베타를 먼저 시작하세요.')
  if(!process.stdout.isTTY)throw Error('체험 코드는 로컬 터미널에서만 확인할 수 있습니다.')
  console.log('개인 베타 체험 코드  '+pass.code.match(/.{4}/g).join('-'))
  console.log('비행 참여 코드와 다릅니다. 신뢰하는 친구에게만 알려 주세요.')
  process.exit()
}
if(mode==='open'){
  const p=spawn('rundll32.exe',['url.dll,FileProtocolHandler',origin+'/'],{windowsHide:true,detached:true,stdio:'ignore'})
  p.unref()
  process.exit()
}
if(!['status','start'].includes(mode))throw Error('start | status | show | rotate | open | stop')
const get=async url=>fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'}).catch(()=>null)
let status={}
try{status=JSON.parse(readFileSync(state+'beta-status.json','utf8'))}catch{}
const [health,remote]=await Promise.all([get('http://127.0.0.1:18388/api/v1/health'),get(origin+'/')])
const api=await health?.json().catch(()=>null)
const ready=remote?.ok&&(await remote.text()).includes('name="beta"')
const fresh=Date.now()-status.at<20000
const active=!!(ready&&fresh&&status.enabled)
console.log('0km STUDY ATLAS   '+origin+'/')
console.log('개인 웹·API',api?.status==='UP'?'정상':'연결 확인 필요',' / DB',api?.database==='zkm_v5_studio'?'정상':'확인 필요')
console.log('고정 HTTPS',remote?'응답':'확인 필요',' / 비공개 베타',active?'운영 중':'꺼짐 또는 연결 확인 필요')
console.log('외부 로그인 사용자(최근 1분 또는 연결 중)',fresh?status.users:'확인 중',' / WebSocket 연결',fresh?status.ws:'확인 중')
if(active)console.log('Beta-Code.cmd로 16자리 체험 코드를 확인하세요.')
if(mode==='start'&&!active)process.exitCode=1
