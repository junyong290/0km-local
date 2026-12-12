// Operator workstation only. No HTTP listener, admin endpoint, or provider credential.
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {resolve,join,relative,isAbsolute,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync} from 'node:fs'
import {createInterface} from 'node:readline/promises'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const [wrangler,settings,directory,action='menu',...args]=process.argv.slice(2)
const cli=resolve(wrangler||''),cfg=resolve(settings||''),output=resolve(directory||'')
const host='zero-km-mate-ai.jyp0831.workers.dev'
const day=86400000
const kst=stamp=>new Date(Number(stamp)+9*3600000).toISOString().slice(0,16).replace('T',' ')
function check(ok,msg){if(!ok)throw new Error(msg)}
function time(s){
  check(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s),'시각은 2026-12-23 00:00 형식으로 입력하세요.')
  const n=Date.parse(s.replace(' ','T')+'+09:00')
  check(Number.isFinite(n)&&kst(n)===s,'시각이나 날짜를 확인하세요.')
  return n
}
function batchName(id){
  check(/^[a-zA-Z0-9_-]{2,35}$/.test(id),'묶음 이름은 영문·숫자·하이픈·밑줄 2~35자예요.')
  return id
}
function number(n,max){
  check(Number.isInteger(+n)&&+n>=1&&+n<=max,'1~'+max+' 사이 정수만 입력하세요.')
  return +n
}
function sql(statement){
  const result=spawnSync(process.execPath,[cli,'d1','execute','mate-trial','--config',cfg,'--remote','--yes','--json','--command',statement],
    {encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024,
     env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'}})
  check(result.status===0,'서버 확인 실패. Wrangler 로그인과 네트워크를 확인한 후 조회하세요. 자동 재발급하지 않습니다.')
  let data
  try{data=JSON.parse(result.stdout)}catch{throw new Error('D1 결과를 확인할 수 없어요. 현황을 먼저 확인하세요.')}
  check(data.length&&data.every(row=>row.success),'D1 처리 실패')
  return data.at(-1).results
}
function statuses(filter=''){
  const rows=sql('SELECT r.batch,r.ordinal,r.starts,r.max_uses,i.expires,r.revoked,COUNT(j.job) used FROM invite_rules r JOIN invites i USING(uid) LEFT JOIN jobs j USING(uid) '+
    (filter?"WHERE r.batch='"+batchName(filter)+"' ":"")+'GROUP BY r.uid ORDER BY r.batch,r.ordinal')
  return rows.map(r=>{
    const status=r.revoked!=null?'폐기':Date.now()>=r.expires?'만료':Date.now()<r.starts?'시작 전':r.used>=r.max_uses?'소진':'사용 가능'
    return {'묶음':r.batch,'번호':r.ordinal,'시작 KST':kst(r.starts),'종료 KST (미포함)':kst(r.expires),'한도':r.max_uses,'사용':r.used,'잔여':Math.max(0,r.max_uses-r.used),'상태':status}
  })
}
function report(batch=''){
  const rows=statuses(batch)
  console.table(rows)
  const header=['묶음','번호','시작 KST','종료 KST (미포함)','한도','사용','잔여','상태']
  const text=[header,...rows.map(r=>Object.values(r))].map(a=>a.join('\t')).join('\r\n')
  writeFileSync(join(output,'잔여횟수.tsv'),'\ufeff'+text+'\r\n')
  return rows
}
function usage(){
  const now=Date.now(),since=Math.floor(now/day)*day
  const [d]=sql("SELECT COUNT(*) requests, SUM(CASE WHEN prompt IS NOT NULL THEN charge ELSE 0 END) resolved,SUM(CASE WHEN prompt IS NULL THEN charge ELSE 0 END) pending, SUM(prompt) input, SUM(completion) output, (SELECT COUNT(*) FROM pauses WHERE day="+since+") paused FROM jobs WHERE created>="+since)
  const reserve=((d.resolved||0)+(d.pending||0))/1000
  const lim=JSON.parse(readFileSync(cfg,'utf8').replace(/^\uFEFF/,'')).vars
  const limit=Math.min(8000,Number(lim.DAILY_NEURONS))
  const jobs=Math.max(0,Math.min(60,Number(lim.DAILY_JOBS))-d.requests)
  const room=Math.max(0,limit-reserve)
  // 12k input and 1024 generated tokens at the configured Llama 3.1 rates.
  const available=d.paused||lim.FREE_AI_ENABLED!=='yes'?0:Math.min(jobs,Math.floor(room/85.134))
  console.log('0km MATE · 하루 집계 · 한국 시간 매일 09:00 초기화')
  console.log('오늘 분석 '+d.requests+'/'+lim.DAILY_JOBS+'건  |  토큰 입력 '+(d.input||0)+' · 출력 '+(d.output||0))
  console.log('추정 '+(d.resolved||0)/1000+' + 예약 '+(d.pending||0)/1000+' = '+reserve+' / '+limit+' Neurons')
  console.log('다른 앱 사용 전 기준 · 최대 '+available+'건, 3회씩 '+Math.floor(available/3)+'명 · 서버 동시 처리 '+lim.PARALLEL+'건')
  if(d.paused)console.log('오늘 무료량 차단 중입니다. 로컬 작성과 저장을 이용하세요.')
  const path=join(output,'계정사용량.json')
  if(existsSync(path)){
    const snap=JSON.parse(readFileSync(path,'utf8'))
    console.log('계정 전체 · 대시보드에서 직접 확인한 값 ('+kst(snap.time)+' KST) '+snap.used+'/10000 Neurons · 당시 잔여 '+(10000-snap.used).toFixed(2)+(snap.time<since?' · 이전 집계일':' · 현재 값은 대시보드 확인'))
  }
  console.log('계정 전체 실시간 수치는 Cloudflare → AI → Workers AI에서 확인하세요. 0km 밖의 사용량도 합산됩니다.')
}
function account(value,when){
  const used=Number(value)
  check(value!==''&&Number.isFinite(used)&&used>=0&&used<=10000,'0~10000을 입력하세요.')
  const stamp=when?time(when):Date.now()
  check(stamp<=Date.now(),'확인한 시각을 입력하세요.')
  writeFileSync(join(output,'계정사용량.json'),JSON.stringify({time:stamp,used}))
}
function issue(batch,count,uses,from,to){
  batch=batchName(batch);count=number(count,30);uses=number(uses,3)
  const starts=time(from),expires=time(to)
  check(starts<expires&&expires>Date.now(),'유효한 시작과 종료를 지정하세요.')
  const file=join(output,batch+'-개인별-초대.txt')
  check(!existsSync(file)&&!existsSync(file+'.pending')&&!statuses(batch).length,'기존 묶음은 덮어쓰지 않습니다. 추가 발급은 다른 묶음 이름으로 진행하세요.')
  const lines=['0km MATE   /   발표자 전용 · 공개 게시 금지','참가자에게 해당 코드 한 줄만 전달하세요.',from+' ~ '+to+' 직전 (한국 시간) · 개인당 '+uses+'회 · 일일 전체 한도 별도']
  // One D1 statement inserts the rules through a trigger-free batch of hash-only inserts.
  const keys=[],policies=[]
  for(let ordinal=1;ordinal<=count;ordinal++){
    const key=randomBytes(32).toString('base64url')
    const id=createHash('sha256').update(key).digest('hex')
    keys.push("('"+id+"',"+expires+")")
    policies.push("('"+id+"','"+batch+"',"+ordinal+","+starts+","+uses+")")
    lines.push('','참가자 '+String(ordinal).padStart(2,'0'),host+'#'+key)
  }
  writeFileSync(file+'.pending','\ufeff'+lines.join('\r\n')+'\r\n',{flag:'wx',mode:0o600})
  // Inactive until the complete policy set has been inserted. A failed batch grants nothing.
  sql('INSERT INTO invites(uid,expires) VALUES '+keys.map(s=>s.replace(/,\d+\)$/,',0)')).join(',')+';'+
      'INSERT INTO invite_rules(uid,batch,ordinal,starts,max_uses) VALUES '+policies.join(',')+';'+
      'UPDATE invites SET expires='+expires+" WHERE uid IN (SELECT uid FROM invite_rules WHERE batch='"+batch+"' AND revoked IS NULL)")
  const rows=statuses(batch)
  check(rows.length===count&&rows.every(r=>r['종료 KST (미포함)']===to&&r['시작 KST']===from&&r['한도']===uses),'등록 확인 실패. 발급을 중단합니다.')
  renameSync(file+'.pending',file)
  console.log('발급 완료 · '+batch+' · '+count+'명 × '+uses+'회 · '+from+' ~ '+to+' 직전 KST')
  console.log('개별 코드 파일은 운영자 폴더에만 저장했습니다.')
}
function modify(batch,ordinal,end){
  batch=batchName(batch);ordinal=number(ordinal,30)
  const row=statuses(batch).find(v=>v['번호']===ordinal)
  check(row&&row['상태']!=='폐기','존재하지 않거나 이미 폐기한 번호예요.')
  const where="batch='"+batch+"' AND ordinal="+ordinal+" AND revoked IS NULL"
  if(end){
    const expires=time(end)
    check(expires>time(row['시작 KST']),'시작 시각보다 뒤로 지정하세요.')
    sql("UPDATE invites SET expires="+expires+" WHERE uid IN (SELECT uid FROM invite_rules WHERE "+where+")")
  }else sql("UPDATE invite_rules SET revoked="+Date.now()+" WHERE "+where)
  return report(batch)
}
function dashboard(){
  spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai'"],{windowsHide:true})
}
async function menu(){
  const io=createInterface({input:process.stdin,output:process.stdout})
  const ask=async(label,value='')=>(await io.question(label+(value?' ['+value+']':'')+'  ')).trim()||value
  try{
    for(;;){
      console.log('\n0km MATE · 발표자 관리   /   모든 시각은 한국 시간')
      console.log('1 개인별 현황   2 묶음 추가 발급   3 만료 변경   4 개인 코드 폐기')
      console.log('5 오늘 사용량   6 계정 대시보드 열기   7 계정 수치 기록   8 코드 폴더 열기   0 종료')
      try{
        const n=await ask('번호')
        if(n==='0')break
        if(n==='1')report()
        if(n==='2')issue(await ask('새 묶음 이름','dec24-'+Date.now().toString().slice(-6)),await ask('인원 1~30','20'),await ask('개인 한도 1~3','3'),await ask('시작','2026-12-23 00:00'),await ask('종료 직전까지 유효','2026-12-26 00:00'))
        if(n==='3'||n==='4'){
          const batch=await ask('묶음 이름'),ordinal=await ask('참가자 번호')
          if(n==='3')modify(batch,ordinal,await ask('새 만료 시각 예) 2026-12-26 00:00'))
          else if(await ask('취소할 수 없습니다. 폐기하려면 폐기 입력')==='폐기')modify(batch,ordinal)
        }
        if(n==='5')usage()
        if(n==='6')dashboard()
        if(n==='7'){account(await ask('계정 전체 오늘 사용한 Neurons'));usage()}
        if(n==='8')spawnSync('explorer.exe',[output],{windowsHide:true})
      }catch(e){console.log('처리 보류 · '+e.message)}
    }
  }finally{io.close()}
}
try{
  check(existsSync(cli)&&existsSync(cfg)&&directory,'실행 경로를 확인하세요.')
  check(relative(root,output).startsWith('..')||isAbsolute(relative(root,output)),'코드 파일은 저장소 밖에 보관하세요.')
  mkdirSync(output,{recursive:true})
  if(action==='menu')await menu()
  else if(action==='issue')issue(...args)
  else if(action==='status')report(...args)
  else if(action==='usage')usage()
  else if(action==='snapshot')account(...args)
  else if(action==='expire')modify(...args)
  else if(action==='revoke')modify(args[0],args[1])
  else throw new Error('관리 명령을 확인하세요.')
}catch(e){console.error(e.message);process.exitCode=1}
