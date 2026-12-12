// Optional six-hour demo. Only a reviewed release and isolated gateway are exposed.
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {createReadStream,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createGateway} from './gateway.mjs'
if(process.argv[2]!=='--publish-for-6h')throw Error('Explicit --publish-for-6h required')
const root=fileURLToPath(new URL('../../',import.meta.url))
const state=join(root,'server/.runtime/mate-demo')
mkdirSync(state,{recursive:true})
const dir=join(root,'client/public/mate')
const meta=JSON.parse(readFileSync(join(dir,'release.json'),'utf8'))
const exe='0km-MATE-4.2.0-x64.msi'
const msi=join(dir,exe)
if(meta.version!=='4.2.0'||meta.url!=='/mate/'+exe||createHash('sha256').update(readFileSync(msi)).digest('hex')!==meta.sha256)throw Error('Unexpected release')
const gateway=createGateway(process.env.MATE_DB||join(state,'trial.sqlite'))
const api=gateway.server.listeners('request')[0]
const files=new Map([['/mate/'+exe,'application/octet-stream'],['/mate/release.json','application/json'],['/mate/hodu-approved.webp','image/webp']])
const page='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>0km MATE · 호두와 첫 신청서</title><style>body{margin:0;color:#232329;background:#f3f0ea;font:16px/1.7 Inter,"Malgun Gothic",sans-serif}main{max-width:760px;margin:7vh auto;padding:26px}img{float:right;width:36%}h1{line-height:1.3;font-size:clamp(26px,4vw,40px);letter-spacing:-.06em}a{background:#ffb08a;color:inherit;display:inline-block;padding:14px 23px;font-weight:bold;border-radius:32px;text-decoration:none}article{clear:both;background:white;border-radius:18px;padding:20px;margin:32px 0}code{overflow-wrap:anywhere}small{display:block;margin:10px 0}</style><main><b>0km &nbsp; MATE &nbsp; / &nbsp; 호두의 항공 우편</b><img src="/mate/hodu-approved.webp" alt="호두"><h1>호두와 첫 신청서를<br>작성해 보세요.</h1><p>빈 PDF에 내 정보와 서명을 넣고 PC에 저장해요.<br>로그인이나 메일 연결 없이 시작할 수 있어요.</p><a href="/mate/'+exe+'" download>Windows 앱 다운로드</a><small>4.2.0 · Windows 10/11 x64 · 코드 서명 없음</small><article><b>처음이라면 예제로 바로 체험</b><ol><li>설치 후 시작 메뉴에서 0km MATE를 열어요.</li><li>예제로 바로 체험을 선택하고 가상 정보를 확인해요.</li><li>원하면 본인 서명 탭에서 예제 서명을 적용해요.</li><li>작성한 PDF 미리보기에서 PC에 저장을 눌러요.</li></ol>내 파일로 시작하면 실제 정보를 입력할 수 있어요. 이 체험 페이지는 로컬 작성용이에요. 온라인 AI는 별도 초대가 필요해요.</article><details><summary>설치 파일 SHA-256</summary><code>'+meta.sha256+'</code></details></main></html>'
const site=createServer({requestTimeout:15000,maxHeaderSize:4096},(req,res)=>{
  if(req.url.startsWith('/mate-ai/v1/'))return api(req,res)
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  res.setHeader('Referrer-Policy','no-referrer')
  if(['GET','HEAD'].includes(req.method)){
    if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});return res.end(page)}
    if(files.has(req.url)){
      if(req.url===meta.url){
        res.setHeader('Content-Disposition','attachment; filename="'+exe+'"')
        res.setHeader('Content-Length',meta.bytes)
      }
      res.writeHead(200,{'Content-Type':files.get(req.url)})
      if(req.method==='HEAD')return res.end()
      const stream=createReadStream(join(dir,req.url.slice(6)))
      stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy())
      return stream.pipe(res)
    }
  }
  res.writeHead(404);res.end()
})
site.listen(18472,'127.0.0.1',()=>{
  const cli=process.env.CLOUDFLARED||join(root,'server/.runtime/cloudflared.exe')
  const tunnel=spawn(cli,['tunnel','--no-autoupdate','--protocol','http2','--url','http://127.0.0.1:18472'],{
    stdio:['ignore','ignore','pipe'],windowsHide:true,
    env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,USERPROFILE:state,HOME:state}
  })
  const expires=Date.now()+6*60*60*1000
  let buffer='',ready=false
  tunnel.stderr.on('data',bytes=>{
    buffer=(buffer+bytes.toString()).slice(-4096)
    const match=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s)/)
    if(!ready&&match){
      ready=true
      writeFileSync(join(state,'address.json'),JSON.stringify({url:match[0],expires:new Date(expires).toISOString()}))
      console.log('Trial URL',match[0])
    }
  })
  const stop=()=>{tunnel.kill();site.close();gateway.close();process.exit()}
  tunnel.once('exit',()=>process.exit(ready?0:1))
  setTimeout(stop,6*60*60*1000)
  setTimeout(()=>{if(!ready)stop()},120000)
  process.on('SIGINT',stop);process.on('SIGTERM',stop)
})
