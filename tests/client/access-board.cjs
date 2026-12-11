// Only sanitized layers from the isolated -Check review. Never serve a workspace directory.
const fs=require('fs'),http=require('http'),path=require('path')
const out=path.resolve('../access-sky')
const pic=(file,type)=>'data:image/'+type+';base64,'+fs.readFileSync(file).toString('base64')
const sky=pic('client/public/media/cabin-sky.jpg','jpeg')
const layer=name=>{
 let s=fs.readFileSync(path.join(out,name+'.html'),'utf8')
 s=s.replaceAll(/http:\/\/127\.0\.0\.1:18390\/media\/cabin-sky.jpg/g,'/sky.jpg')
   .replaceAll(/url\((?![^)]*\/sky.jpg)[^)]*\)/g,'none')
   .replaceAll('z-index: -1','z-index: 0')
   .replaceAll('width: 19px; height: 19px; margin: 0px;','width: 19px; height: 19px; margin: 0px; border:1px solid #666;border-radius:3px;background:white;')
 if(/<script|[a-f0-9]{64}|@test\.invalid|https?:\/\/(?!www.w3.org)/i.test(s))throw Error('Review exported layer '+name)
 return s
}
const card=(label,s)=>'<article><h2>'+label+'</h2>'+s+'</article>'
const board='<!doctype html><html lang="ko"><meta charset="utf-8"><title>0km · 계정과 동행</title><style>body{margin:0;padding:56px;background:#f3f0ea;color:#232329;font:16px "Malgun Gothic",sans-serif;width:1550px}header{font:bold 48px Georgia;padding-bottom:25px}h2{font-size:19px;margin:0 0 18px}article{margin-bottom:42px}main{display:flex;gap:38px;align-items:flex-start}section{isolation:isolate}aside{width:350px;padding:25px;background:white;border-radius:22px;line-height:1.7}button{border:none;border-radius:12px;padding:16px;width:100%;background:#232329;color:white;font:600 16px sans-serif}</style><header>0km　 /　 Study Airways</header>'+
 card('01　로그인 · 개인 기기에서만 유지',layer('access/login'))+
 '<main>'+card('02　모바일 로그인',layer('access/mobile'))+card('03　인증 취소와 재시도',layer('access/cancel'))+
 '<div>'+card('04　계정 연결',layer('access/account'))+
 card('상태 설계 · 본인 확인 중','<aside>기존 계정의 공부 기록과 아바타를 그대로 사용합니다.<p>현재 비밀번호</p><button>연결 중…</button></aside>')+
 card('상태 설계 · 필수 정보','<aside><h2>처음 오셨네요</h2>닉네임<p>□　이용 조건과 정보 저장에 동의합니다 (필수)</p><button>가입하고 계속하기</button></aside>')+'</div></main>'+
 card('05　동행 대기실과 초대 탑승권',layer('party/card-preview'))+
 '<main>'+card('06　초대 미리보기',layer('party/invite-mobile'))+card('07　로그인 후 수락',layer('party/accept-mobile'))+card('08　같은 방에 입장',layer('party/accepted-mobile'))+'</main>'+
 card('공유 카드 · 격리된 예시 노선','<img width="720" height="378" src="/ticket.png">')+'</html>'
const ticket=fs.readFileSync(path.join(out,'gateway/ticket.png'))
fs.writeFileSync(path.join(out,'layers.html'),board.replaceAll('/sky.jpg',sky).replace('/ticket.png',pic(path.join(out,'gateway/ticket.png'),'png')))
if(process.argv.includes('--serve')){
 const server=http.createServer((req,res)=>{
  if(req.url==='/sky.jpg'){res.setHeader('Content-Type','image/jpeg');return res.end(Buffer.from(sky.split(',')[1],'base64'))}
  if(req.url==='/ticket.png'){res.setHeader('Content-Type','image/png');return res.end(ticket)}
  if(req.url!=='/'){res.statusCode=404;return res.end()}
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.end(board.replace('</html>','<script src="https://mcp.figma.com/mcp/html-to-design/capture.js"></script></html>'))
 })
 server.listen(18448,'127.0.0.1')
 setTimeout(()=>server.close(),300000)
}
