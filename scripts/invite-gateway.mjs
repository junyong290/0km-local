// Loopback only. A pinned HTTPS connector or the isolated TLS test terminates TLS.
// No arbitrary reverse proxy, file listing, request URL logs or browser-supplied Spring cookies.
import {readPass,betaCookie,issuePass,betaRoute} from './beta-access.mjs'
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'client/dist')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const mime={js:'text/javascript',css:'text/css',json:'application/json',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',svg:'image/svg+xml',woff2:'font/woff2',woff:'font/woff',glb:'model/gltf-binary',ogg:'audio/ogg',mp3:'audio/mpeg',wav:'audio/wav',webm:'audio/webm',m4a:'audio/mp4',avif:'image/avif',ktx2:'image/ktx2',bin:'application/octet-stream',wasm:'application/wasm',task:'application/octet-stream',msi:'application/octet-stream',html:'text/html; charset=utf-8'}
const id=()=>randomBytes(32).toString('hex')
const deny=(res,status=403)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end('0km · 유효한 초대 링크로 다시 열어 주세요.')}
function asset(req,res,pathname,room,beta,enabled){
  if(pathname==='/'){
    const html=fs.readFileSync(path.join(dist,'index.html'),'utf8')
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.setHeader('Referrer-Policy','same-origin')
    const meta=beta?'<meta name="study-beta" content="1">':
      '<meta name="study-room" content="'+room+'">'+(enabled?'<meta name="beta-entry" content="1">':'')
    return res.end(html.replace(/<head>/i,'<head>'+meta))
  }
  const extra=beta && (/^\/(?:mate|hand-runtime)\/(?:[\w-]+\/)*[\w.-]+$/.test(pathname)||pathname==='/study-notices.js')
  if((!extra && !/^\/(?:(?:assets|art|models|maps|audio|media|fonts)\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*|(?:studio-icon|route-atlas)\.svg)$/.test(pathname)) ||
     /\/admin[-.]/i.test(pathname) || pathname.includes('..') || ['/audio/captain-ko.ogg','/audio/cabin-chime.mp3'].includes(pathname.toLowerCase()))return deny(res,404)
  const type=mime[path.extname(pathname).slice(1)]
  // The release bundle intentionally omits owner-supplied stills and films.
  // Keep the three home posters behind the same pass as their videos.
  const poster=beta && /^\/media\/(intro-flight|departure|cruise)\.jpg$/.test(pathname)
  const dir=poster?path.join(root,'client/public'):dist
  const file=path.join(dir,pathname)
  if((type===mime.html && pathname!=='/mate/experience.html') || (pathname.endsWith('.msi')&&!/^\/mate\/0km-MATE-[\d.]+-x64\.msi$/.test(pathname)))return deny(res,404)
  if(!type || !fs.existsSync(file) || !fs.realpathSync(file).startsWith(fs.realpathSync(dir)+path.sep))return deny(res,404)
  const stat=fs.statSync(file)
  if(!stat.isFile())return deny(res,404)
  res.setHeader('Content-Type',type)
  res.setHeader('Cache-Control',poster?'private, no-cache':'private, max-age=300')
  let stream=file
  // Only negotiate a sidecar after the original passed invitation and path checks.
  if(pathname.startsWith('/models/') && /\.(glb|bin)$/.test(pathname)){
    res.setHeader('Vary','Accept-Encoding')
    const gzip=(req.headers['accept-encoding']||'').split(',').some(t=>/^\s*gzip\s*(?:;\s*q=(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?\s*$/i.test(t))
    const packed=file+'.gz'
    if(gzip && fs.existsSync(packed) && fs.realpathSync(packed)===packed && fs.statSync(packed).mtimeMs>=stat.mtimeMs){
      stream=packed
      res.setHeader('Content-Encoding','gzip')
    }
  }
  const sent=stream===file?stat:fs.statSync(stream)
  if(poster||pathname.startsWith('/models/')){
    // Revalidate only after checking this invitation. Do not share validators
    // between gzip and identity or keep another copy of these buffers in RAM.
    const tag='W/"'+(stream===file?'raw':'gz')+'-'+sent.size+'-'+sent.mtimeMs+'"'
    res.setHeader('ETag',tag)
    if((req.headers['if-none-match']||'').split(',').some(v=>v.trim()===tag)){
      res.statusCode=304
      return res.end()
    }
  }
  res.setHeader('Content-Length',sent.size)
  if(req.method==='HEAD')return res.end()
  fs.createReadStream(stream).on('error',()=>res.destroy()).pipe(res)
}
function allowed(method,p,room){
  if(method==='GET')return ['/auth/kakao/status','/auth/kakao/callback','/auth/csrf','/me','/me/active-state','/me/wardrobe','/routes','/study-flights/'+room].includes(p)
    || /^\/journeys\/[0-9a-f-]{36}$/.test(p)
  if(method!=='POST')return false
  return ['/me/study-control','/auth/kakao/start','/auth/kakao/finish','/auth/login','/auth/signup','/auth/logout','/auth/recovery/issue'].includes(p)
    || /^\/focus-sessions\/[0-9a-f-]{36}\/(pause|resume|end)$/.test(p)
    || /^\/journeys\/[0-9a-f-]{36}\/exit$/.test(p)
    || p==='/break'
    || ['launch','enter','chat','standby','accept','presence','seat','ready','unready','leave','cabin'].some(a=>p==='/study-flights/'+room+'/'+a)
}
// The owner permits these three films and their web encodes for this flight's
// passengers. Never expose the media directory, archive path, audio or intro.
const movie=/^\/boarding-media\/([a-f0-9-]{36})\/(departure|cruise|landing)(-web)?\.mp4$/
async function passengerFilm(base,s,req,res,match,access){
  if(!match||!s?.auth||!s.cookie||(!access&&s.room!==match[1])||
     (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])))return deny(res)
  // Revalidate on every GET, HEAD and seek. A valid link or a stale login
  // alone cannot keep a stream open after leaving or cancelling.
  const permitted=async()=>{
    if(!s.auth || !s.cookie || s.until<=Date.now() || (access&&!access()))return false
    const up=await fetch(base+'/api/v1/study-flights/'+match[1],{
      headers:{cookie:s.cookie,'X-Study-Guest':'1'},redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!up.ok){await up.body?.cancel();return false}
    const room=await up.json()
    if(room.id!==match[1] || !room.mine?.ticket)return false
    if(room.phase==='SCHEDULED')return match[2]==='departure' && !!match[3]
    return room.phase==='FLYING' && (room.journeyState==='ACTIVE'||
      (!room.mine.journeyId && room.mine.readyMs && room.serverMs<=room.cutoff))
  }
  return playFilm(req,res,match[2]+(match[3]||''),permitted)
}

async function betaFilm(base,s,req,res,match,access){
  if(!match || (req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])))return deny(res)
  const [,scope,name]=match
  return playFilm(req,res,name,async()=>{
    if(!access())return false
    if(scope==='home')return name==='intro-flight'||name==='departure-web'
    if(!uuid.test(scope)||name==='intro-flight'||!s.auth||!s.cookie||s.until<=Date.now())return false
    const result=await fetch(base+'/api/v1/journeys/'+scope,{headers:{cookie:s.cookie,'X-Study-Guest':'1'},redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!result.ok){await result.body?.cancel();return false}
    const trip=await result.json()
    return trip.id===scope&&!trip.partyId&&trip.state==='ACTIVE'
  })
}
async function playFilm(req,res,name,permitted){
  if(!await permitted())return deny(res)
  const file=name==='cruise'?path.join(root,'assets/source-media/cruise-original.mp4'):
    path.join(root,'client/public/media',name+'.mp4')
  const stat=await fs.promises.lstat(file).catch(()=>null)
  if(!stat?.isFile()||!stat.size||await fs.promises.realpath(file)!==file)return deny(res,404)
  const size=stat.size, range=req.headers.range
  let start=0,end=size-1
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Accept-Ranges','bytes')
  const tag='"'+size+'-'+Math.floor(stat.mtimeMs)+'"'
  res.setHeader('Cache-Control','private, no-cache')
  res.setHeader('ETag',tag)
  if(!range && req.headers['if-none-match']===tag){res.statusCode=304;return res.end()}
  if(range){
    const r=/^bytes=(\d*)-(\d*)$/.exec(range)
    if(r){
      start=r[1]?Number(r[1]):Math.max(0,size-Number(r[2]))
      if(r[1] && r[2])end=Math.min(end,Number(r[2]))
    }
    end=Math.min(end,size-1)
    if(!r||(!r[1]&&!r[2])||!Number.isSafeInteger(start)||start>end){
      res.writeHead(416,{'Content-Range':'bytes */'+size})
      return res.end()
    }
    res.statusCode=206
    res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`)
  }
  res.setHeader('Content-Type','video/mp4')
  res.setHeader('Content-Length',end-start+1)
  if(req.method==='HEAD')return res.end()
  const stream=fs.createReadStream(file,{start,end})
  // Recheck long-lived transfers too. Never keep streaming a revoked ticket.
  let timer
  async function check(){
    if(res.destroyed || res.writableEnded)return
    if(!await permitted().catch(()=>false)){res.destroy();return}
    if(!res.destroyed && !res.writableEnded)timer=setTimeout(check,10000)
  }
  timer=setTimeout(check,10000)
  res.once('close',()=>{clearTimeout(timer);stream.destroy()})
  stream.on('error',()=>res.destroy()).pipe(res)
}
function codeScreen(res,error='',status=200,beta=false){
  const nonce=id()
  // A no-referrer form sends Origin: null. Keep same-site validation strict.
  res.setHeader('Referrer-Policy','same-origin')
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':
    "default-src 'none'; style-src 'nonce-"+nonce+"'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"})
  res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${beta?'비공개 베타':'참여 코드'} · 0km</title><style nonce="${nonce}">
    *{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;background:radial-gradient(ellipse at 25% 0,#ffb08a66,transparent 63%),#f3f0ea;color:#232329;font:16px/1.55 system-ui,sans-serif;word-break:keep-all}
    main{width:min(92vw,410px);padding:clamp(21px,7vw,38px);background:#fffc;border:1px solid #fff9;border-radius:25px;box-shadow:0 22px 58px #4b241019}b{font:italic 900 31px Georgia}small{letter-spacing:.18em;font-size:11px;font-weight:700}h1{font-size:27px;letter-spacing:-.05em;margin:29px 0 6px}p{margin:0 0 23px;font-size:14px}
    input,button{width:100%;border-radius:15px;border:1px solid #94898780;color:inherit;font:inherit}input{text-align:center;font:600 29px/2 monospace;letter-spacing:.15em;background:#8881}button{margin-top:14px;background:#ffb08a;color:#232329;font-weight:700;padding:14px;border:0;cursor:pointer}:focus-visible{outline:3px solid #ac5326;outline-offset:3px}
    [role=alert]{font-weight:650;margin:12px 0;color:#a7331c}@media(prefers-color-scheme:dark){body{background:radial-gradient(ellipse at top left,#51372d,transparent 67%),#16161b;color:#f3f0ea}main{background:#232329ea;border-color:#ffffff24}[role=alert]{color:#ffb08a}}
    .beta{font-size:clamp(15px,4vw,20px);letter-spacing:.04em;padding:8px}a{color:inherit;display:block;text-align:center;margin-top:18px;font-size:14px}
    </style><main><b>0km</b>　${beta?`<small>STUDY ATLAS</small><h1>비공개 베타 체험</h1>
    <p>받으신 체험 코드를 입력하세요. 이 브라우저에서 14일 동안 홈페이지를 이용할 수 있어요.</p>
    <form action="/beta" method="post"><input class="beta" name="beta" required aria-label="체험 코드" type="password" autocomplete="off" maxlength="22" placeholder="체험 코드 16자리">
    ${error?'<p role="alert">'+error+'</p>':''}<button>0km 시작하기　→</button></form>
    <a href="/join">비행 참여 코드 6자리로 입장</a>`:`<small>STUDY FLIGHT</small><h1>친구와 비행하기</h1>
    <p>친구가 알려 준 참여 코드 6자리를 입력하세요. 초대장을 확인한 뒤 탑승할 수 있어요.</p>
    <form action="/join" method="post"><input name="code" required aria-label="참여 코드" autocomplete="off" inputmode="numeric" placeholder="000 000" maxlength="9" pattern="[0-9]{3} ?[0-9]{3}">
    ${error?'<p role="alert">'+error+'</p>':''}<button>초대장 확인하기　→</button></form>`}</main></html>`)
}

export function gateway({origin,tls,proof}){
  const check=!!tls,port=check?18389:18387,base='http://127.0.0.1:'+port
  const fixed=!!proof && /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(origin)
  if(check?!/^https:\/\/localhost:\d+$/.test(origin):!fixed&&!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin))throw Error('Invalid gateway origin')
  const state=path.join(root,'server/.runtime',check?'check':'studio')
  const sessions=new Map(),rates=new Map(),sockets=new Map()
  const policy=()=>fixed||check?readPass(state):null
  const canBrowse=req=>betaCookie(req,policy())
  const ttl=12*3600000, host=new URL(origin).host
  const trusted=req=>req.headers.host===host && (check || (fixed && req.socket.remoteAddress==='127.0.0.1') || req.headers['x-forwarded-proto']==='https') &&
    (!req.headers.origin || req.headers.origin===origin)
  const client=req=>fixed?String(req.headers['x-forwarded-for']||'shared').split(',').at(-1).trim():req.headers['cf-connecting-ip']||'local'
  function limit(req,kind,max){
    const k=kind+':'+client(req)
    let r=rates.get(k)
    if(!r||r.until<Date.now()){r={until:Date.now()+(kind==='number'?300000:60000),n:0};rates.set(k,r)}
    return ++r.n<=max
  }
  const key=req=>/(?:^|; *)__Host-0km=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]
  function session(req){
    const s=sessions.get(key(req))
    if(!s||s.until<=Date.now())return null
    if(!s.room&&!canBrowse(req))return null
    s.seen=Date.now()
    return s
  }
  function grant(req,res,s){
    sessions.delete(key(req))
    const k=id()
    s.seen=Date.now();sessions.set(k,s)
    res.appendHeader('Set-Cookie','__Host-0km='+k+'; Path=/; Secure; HttpOnly; SameSite=Lax')
  }
  function openInvite(req,res,s,room,credentials){
    // Preserve the signed-in Spring session. Never carry a different room's
    // code proof into this one. Unauthenticated previews cannot mint a login.
    const login=s?.auth&&s.cookie?{auth:true,cookie:s.cookie,user:s.user}:{}
    const previous=login.auth&&s.room!==room?{room:s.room,invite:s.invite,proof:s.proof,until:s.until}:s?.previous
    grant(req,res,{...login,room,previous,...credentials,until:Date.now()+ttl})
  }
  async function handle(req,res){
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    if(!trusted(req))return deny(res)
    const [p,q]=req.url.split('?'),method=req.method,read=method==='GET'||method==='HEAD'
    if(!/^\/[a-zA-Z0-9_.\/-]*$/.test(p)||p.includes('..')||p.includes('//'))return deny(res)
    if(p==='/invite-health'&&read)return res.end('0km invite')
    if(fixed && p==='/invite-probe' && read)return res.end(proof)
    const callback=p==='/api/v1/auth/kakao/callback'
    const invite=/^\/api\/v1\/study-invites\/[0-9a-f]{64}$/.test(p)
    const art=/^\/api\/v1\/study-invites\/art\/[0-9a-f]{32}\.png$/.test(p)
    let s=session(req)
    const pass=policy(),beta=betaCookie(req,pass)
    if(pass?.enabled && (p==='/beta'||p==='/'&&read&&!beta&&!s)){
      if(beta){res.writeHead(303,{Location:'/'});return res.end()}
      if(read)return codeScreen(res,'',200,true)
      if(method!=='POST'||req.headers.origin!==origin||
          !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))return deny(res)
      if(!limit(req,'beta',8))return codeScreen(res,'1분 후 다시 시도해 주세요.',429,true)
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>96)return deny(res,413)}
      if(!issuePass(pass,new URLSearchParams(body).get('beta'),res))return codeScreen(res,'체험 코드를 확인해 주세요.',403,true)
      if(s||sessions.size<2000)grant(req,res,s||{until:Date.now()+ttl})
      else return deny(res,503)
      res.writeHead(303,{Location:'/'})
      return res.end()
    }
    if(beta&&!s&&read&&p==='/'){
      if(sessions.size>=2000)return deny(res,503)
      s={until:Date.now()+ttl}
      grant(req,res,s)
    }
    if(p==='/join'&&(fixed||check)){
      if(read)return codeScreen(res)
      if(method!=='POST'||req.headers.origin!==origin||
          !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))return deny(res)
      if(!limit(req,'number',6))return codeScreen(res,'시도 횟수를 초과했어요. 5분 후 다시 시도해 주세요.',429)
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>64)return deny(res,413)}
      const previous=new URLSearchParams(body).get('previous')
      if(previous&&uuid.test(previous)&&s?.auth){
        const room=await fetch(base+'/api/v1/study-flights/'+previous,{headers:{cookie:s.cookie,'X-Study-Guest':'1'},signal:AbortSignal.timeout(8000)})
        if(!room.ok||!(await room.json()).mine)return codeScreen(res,'기존 방은 원래 기기에서 이어가거나 해당 초대 링크를 다시 열어 주세요.',403)
        const old=s.previous?.room===previous&&s.previous.until>Date.now()?s.previous:{}
        openInvite(req,res,s,previous,{invite:old.invite,proof:old.proof})
        res.writeHead(303,{Location:'/#/study-flights/'+previous+'?action=join'})
        return res.end()
      }
      const code=new URLSearchParams(body).get('code')?.trim().replace(/ /g,'')
      if(!/^\d{6}$/.test(code||''))return codeScreen(res,'참여 코드 6자리를 확인해 주세요.',400)
      const lookup=await fetch(base+'/api/v1/study-invites/entry',{headers:{'X-Study-Guest':'1','X-Study-Number':code,
        'X-Study-Client':createHash('sha256').update(client(req)).digest('hex')},signal:AbortSignal.timeout(8000)}).catch(()=>null)
      if(!lookup||lookup.status>=500)return codeScreen(res,'연결이 잠시 끊겼어요. 다시 시도해 주세요.',503)
      if(lookup.status===429)return codeScreen(res,'시도 횟수를 초과했어요. 5분 후 다시 시도해 주세요.',429)
      if(!lookup.ok)return codeScreen(res,'코드가 변경되었거나 만료되었어요. 친구에게 새 코드를 확인해 주세요.',410)
      const hit=await lookup.json()
      if(!uuid.test(hit.id)||!/^\w{64}$/.test(hit.proof)||sessions.size>=2000)return deny(res,503)
      openInvite(req,res,s,hit.id,{proof:hit.proof})
      res.writeHead(303,{Location:'/#/study-flights/'+hit.id+'?action=join'})
      return res.end()
    }
    const remembered=/(?:^|; *)(__Host-0km-remember=[a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]
    // After browser/gateway restart, re-enter through the normal invitation
    // validator. The hint grants no session, room membership or seat.
    const hint=/(?:^|; *)__Host-0km-invite=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]
    if(!s && p==='/' && read && remembered && hint){
      res.writeHead(303,{Location:'/api/v1/study-invites/'+hint})
      return res.end()
    }
    if((invite||art)&&read){
      if(!limit(req,'card',90))return deny(res,429)
    }else{
      if(!s)return deny(res)
      if(beta&&read&&p.startsWith('/beta-media/')){
        if(!limit(req,'stream',480))return deny(res,429)
        return await betaFilm(base,s,req,res,/^\/beta-media\/(home|[a-f0-9-]{36})\/(intro-flight|(?:departure|cruise|landing)(?:-web)?)\.mp4$/.exec(p),()=>canBrowse(req))
      }
      if(read && p.startsWith('/boarding-media/')){
        if(!limit(req,'stream',180))return deny(res,429)
        return await passengerFilm(base,s,req,res,movie.exec(p),beta?()=>canBrowse(req):null)
      }
      if(!p.startsWith('/api/v1/'))return read?asset(req,res,p,s.room,beta,pass?.enabled):deny(res)
      if(!(beta?betaRoute(read?'GET':method,p.slice(7)):allowed(read?'GET':method,p.slice(7),s.room)))return deny(res)
      if(!read){
        const type=req.headers['content-type']||''
        const photo=beta && method==='PUT' && /^\/api\/v1\/me\/passport\/[\w-]+\/photo$/.test(p)
        if(req.headers.origin!==origin || !(photo?type==='image/jpeg':
            /^application\/json(?:;|$)/i.test(type)||method==='DELETE'&&!type))return deny(res)
      }
      if(p==='/api/v1/break' && !s.auth)return deny(res)
      const frequent=s.auth && (p==='/api/v1/break' || p.endsWith('/cabin'))
      if(frequent ? (!limit(req,'room',10500)||!limit(req,'member-'+key(req),1500))
        : !limit(req,'api',900))return deny(res,429)
      if(!read && p.startsWith('/api/v1/auth/')&&!limit(req,'auth',12))return deny(res,429)
    }
    const headers={'X-Study-Guest':'1'}
    let body,query=''
    if(!invite&&!art){
      if(!beta&&p==='/api/v1/break')headers['X-Study-Room']=s.room
      if(beta || (fixed && s.room))headers['X-Study-Access']='1'
      if(s.auth || req.headers['x-study-viewer']==='member')headers['X-Study-Viewer']='member'
      if(s.proof && p.startsWith('/api/v1/study-flights/'+s.room))headers['X-Study-Proof']=s.proof
      if(s.invite&&p==='/api/v1/study-flights/'+s.room&&!q)query='?invite='+s.invite.split('/').pop()
      headers.cookie=[s.cookie,remembered].filter(Boolean).join('; ')
      if(callback){
        if(method!=='GET'||!q||q.length>4096)return deny(res)
        const params=new URLSearchParams(q),clean=new URLSearchParams()
        for(const name of ['state','code','error'])if(params.has(name))clean.set(name,params.get(name))
        query='?'+clean
      }
      for(const h of ['x-csrf-token','idempotency-key'])if(req.headers[h])headers[h]=req.headers[h]
      if(beta&&q&&!callback){
        if(q.length>4096)return deny(res,414)
        query='?'+new URLSearchParams(q)
      }
      if(q && /^invite=[0-9a-f]{64}$/.test(q))query='?'+q
      if(!read){
        const photo=req.headers['content-type']==='image/jpeg'
        headers['Content-Type']=photo?'image/jpeg':'application/json'
        const chunks=[]
        let size=0
        for await(const part of req){if((size+=part.length)>(photo?4*1024*1024:beta&&p==='/api/v1/posts'&&method==='POST'?3*1024*1024:beta?128*1024:32768))return deny(res,413);chunks.push(part)}
        body=Buffer.concat(chunks)
        if(!beta&&/^\/api\/v1\/auth\/(login|signup|kakao\/(start|finish))$/.test(p)){
          const token=s.invite?.split('/').pop()
          const room=await fetch(base+'/api/v1/study-flights/'+s.room+(token?'?invite='+token:''),{
            headers:{'X-Study-Guest':'1',...(s.proof?{'X-Study-Proof':s.proof}:{})},redirect:'error',signal:AbortSignal.timeout(8000)})
          if(!room.ok)return deny(res,410)
          if(p.endsWith('/signup')||p.endsWith('/finish')){
            const details=await room.json()
            if(!['SCHEDULED','FLYING'].includes(details.phase)||details.serverMs>details.cutoff)return deny(res,410)
          }else await room.body?.cancel()
        }
      }
    }
    const sentCookie=s?.cookie
    const forward=()=>fetch(base+p+query,{method:read?'GET':method,headers,body,redirect:callback?'manual':'error',signal:AbortSignal.timeout(callback?22000:invite?6500:15000)})
    // Invitation documents are safe reads. Never replay a write or OAuth callback.
    const up=await forward().catch(e=>{
      if(!invite||!read||res.destroyed)throw e
      return forward()
    })
    const data=Buffer.from(await up.arrayBuffer())
    for(const h of ['content-type','content-security-policy'])if(up.headers.has(h))res.setHeader(h,up.headers.get(h))
    if(invite&&method==='GET'&&up.status===410&&s?.auth&&s.invite===p&&uuid.test(s.room)){
      const previous=await fetch(base+'/api/v1/study-flights/'+s.room,{
        headers:{cookie:s.cookie,'X-Study-Guest':'1'},signal:AbortSignal.timeout(8000)})
      if(previous.ok&&(await previous.json()).mine){
        s.invite=null
        res.writeHead(303,{Location:'/#/study-flights/'+s.room+'?action=enter'})
        return res.end()
      }
    }
    if(invite && up.ok && method==='GET'){
      const room=up.headers.get('x-study-room')
      if(!uuid.test(room)||sessions.size>=2000)return deny(res,503)
      openInvite(req,res,s,room,{invite:p})
    }else if(!invite&&!art){
      const cookie=up.headers.getSetCookie().findLast(v=>v.startsWith(check?'STUDIO_CHECK_SID=':'STUDIO_PRIVATE_SID='))
      // Never let an old anonymous fetch replace a newer login session.
      if(cookie && (s.cookie===sentCookie || callback))s.cookie=cookie.split(';')[0]
      for(const c of up.headers.getSetCookie())if(c.startsWith('__Host-0km-remember=')){
        res.appendHeader('Set-Cookie',c)
        const seconds=s.invite&&Math.min(2592000,Number(/Max-Age=(\d+)/i.exec(c)?.[1]||0))
        res.appendHeader('Set-Cookie','__Host-0km-invite='+(seconds?s.invite.split('/').pop():'')+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(seconds||0))
      }
      if(callback){
        const location=up.headers.get('location')||''
        if(up.status!==303||!/^\/#\/auth\?oauth=[a-zA-Z]+&next=[a-zA-Z0-9%._-]+$/.test(location))return deny(res,502)
        res.setHeader('Location',location)
        grant(req,res,s)
      }
      if(up.ok && (/^\/api\/v1\/auth\/(login|signup|kakao\/finish)$/.test(p)||p==='/api/v1/me')){
        const account=JSON.parse(data)
        if(!uuid.test(account.id)||account.canAdmin){sessions.delete(key(req));return deny(res)}
        if(!beta&&!fixed&&(p.endsWith('/signup')||p.endsWith('/finish')))fs.appendFileSync(path.join(state,'invite-members.txt'),account.id+'\n',{mode:0o600})
        if(!s.auth||p!=='/api/v1/me')grant(req,res,s)
        s.auth=true;s.user=account.id
      }
      if(up.status===401 && p==='/api/v1/me'){s.auth=false;s.user=null}
      if(up.ok && p.endsWith('/auth/logout')){s.auth=false;s.user=null;s.cookie='';grant(req,res,s)}
    }
    res.statusCode=up.status
    if(req.method==='HEAD')res.end()
    else res.end(data)
  }
  // Serialise only requests which can rotate the login cookie or mint a token.
  // This also prevents a remember-me bootstrap and a CSRF refresh racing.
  const listener=(req,res)=>{
    const s=session(req)
    const serial=s && /^\/api\/v1\/(me$|auth\/)/.test(req.url)
    const job=(serial&&s.queue||Promise.resolve()).then(()=>handle(req,res))
      .catch(()=>{
        if(res.destroyed||res.headersSent)return res.destroy()
        const requestId=id().slice(0,12)
        const invitation=/^\/api\/v1\/study-invites\/[a-f0-9]{64}$/.test(req.url)
        const stage=invitation?'invite':/\/(enter|seat|ready|presence|launch|accept)$/.exec(req.url)?.[1]||'gateway'
        try{fs.appendFileSync(path.join(state,'boarding-gateway.log'),new Date().toISOString()+' trace='+requestId+' stage='+stage+' status=502\n')}catch{}
        res.writeHead(502,{'Content-Type':invitation?'text/html; charset=utf-8':'application/json','Cache-Control':'no-store'})
        if(invitation)return res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>0km · 초대장</title><main><h1>0km</h1><p>초대장 연결이 지연되고 있어요.</p><p>오류 확인 번호 '+requestId+'</p><a href="">다시 시도</a> · <a href="/join">참여 코드로 입장</a></main></html>')
        res.end(JSON.stringify({code:'GATEWAY_TIMEOUT',requestId,message:'서버 연결이 지연되고 있어요. 다시 시도해 주세요.'}))
      })
    if(serial)s.queue=job
  }
  const server=check?https.createServer(tls,listener):http.createServer(listener)
  // Only the authenticated, room-specific notification socket may cross this boundary.
  // Validate the public Origin here, then originate a loopback handshake to Spring.
  server.on('upgrade',(req,client,head)=>{
    const s=session(req)
    const beta=canBrowse(req),space=req.url==='/ws'
    const route=beta?(space||req.url==='/ws/inbox'||/^\/ws\/study\/[a-f0-9-]{36}$/.test(req.url)):s?.room&&req.url==='/ws/study/'+s.room
    if(!trusted(req)||req.headers.origin!==origin||!s?.auth||!s.cookie||!route||
       req.headers.upgrade?.toLowerCase()!=='websocket'||!limit(req,'ws',30))return client.destroy()
    const out=http.request(base+req.url,{headers:{Connection:'Upgrade',Upgrade:'websocket',Origin:base,
      ...(space?{'Sec-WebSocket-Protocol':'v12.stomp'}:{}),
      'Sec-WebSocket-Key':req.headers['sec-websocket-key']||'','Sec-WebSocket-Version':'13',Cookie:s.cookie}})
    client.on('error',()=>client.destroy())
    out.on('error',()=>client.destroy()).on('response',r=>{r.resume();client.destroy()})
    out.on('upgrade',(r,up,extra)=>{
      up.on('error',()=>up.destroy())
      client.on('close',()=>up.destroy());up.on('close',()=>client.destroy())
      sockets.set(client,{s,beta,req,cookie:s.cookie})
      client.once('close',()=>sockets.delete(client))
      client.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+r.headers['sec-websocket-accept']+(space?'\r\nSec-WebSocket-Protocol: v12.stomp':'')+'\r\n\r\n')
      if(head.length)up.write(head)
      if(extra.length)client.write(extra)
      client.pipe(up).pipe(client)
    })
    out.end()
  })
  const status=setInterval(()=>{
    if(!fixed&&!check)return
    const users=new Set()
    for(const [socket,{s,beta,req,cookie}] of sockets){
      if(!s.auth||s.cookie!==cookie||s.until<=Date.now()||(beta&&!canBrowse(req)))socket.destroy()
      else users.add(s.user)
    }
    for(const s of sessions.values())if(s.auth&&s.seen>Date.now()-60000)users.add(s.user)
    if(fixed)try{
      fs.writeFileSync(path.join(state,'beta-status.json'),JSON.stringify({at:Date.now(),users:users.size,ws:sockets.size,enabled:!!policy()?.enabled}))
    }catch{}
  },5000)
  status.unref()
  server.on('close',()=>clearInterval(status))
  const cleanup=setInterval(()=>{
    for(const [k,s] of sessions)if(s.until<=Date.now())sessions.delete(k)
    for(const [k,r] of rates)if(r.until<=Date.now())rates.delete(k)
  },60000)
  cleanup.unref()
  server.on('close',()=>clearInterval(cleanup))
  return server
}
