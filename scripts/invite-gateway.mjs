// Loopback only. A pinned HTTPS connector or the isolated TLS test terminates TLS.
// No arbitrary reverse proxy, file listing, request URL logs or browser-supplied Spring cookies.
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'client/dist')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const mime={js:'text/javascript',css:'text/css',json:'application/json',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',svg:'image/svg+xml',woff2:'font/woff2',woff:'font/woff',glb:'model/gltf-binary',ogg:'audio/ogg',mp3:'audio/mpeg',wav:'audio/wav',webm:'audio/webm',m4a:'audio/mp4',avif:'image/avif',ktx2:'image/ktx2',bin:'application/octet-stream'}
const id=()=>randomBytes(32).toString('hex')
const deny=(res,status=403)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end('0km · 유효한 초대 링크로 다시 열어 주세요.')}
function asset(req,res,pathname,room){
  if(pathname==='/'){
    const html=fs.readFileSync(path.join(dist,'index.html'),'utf8')
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.end(html.replace(/<head>/i,'<head><meta name="study-room" content="'+room+'">'))
  }
  if(!/^\/(?:(?:assets|art|models|maps|audio|media|fonts)\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*|(?:studio-icon|route-atlas)\.svg)$/.test(pathname) ||
     /\/admin[-.]/i.test(pathname) || pathname.includes('..') || pathname.toLowerCase()==='/audio/captain-ko.ogg')return deny(res,404)
  const type=mime[path.extname(pathname).slice(1)]
  const file=path.join(dist,pathname)
  if(!type || !fs.existsSync(file) || !fs.realpathSync(file).startsWith(fs.realpathSync(dist)+path.sep))return deny(res,404)
  const stat=fs.statSync(file)
  if(!stat.isFile())return deny(res,404)
  res.setHeader('Content-Type',type)
  res.setHeader('Cache-Control','private, max-age=300')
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
  if(pathname.startsWith('/models/')){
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
  return ['/auth/kakao/start','/auth/kakao/finish','/auth/login','/auth/signup','/auth/logout','/auth/recovery/issue'].includes(p)
    || /^\/focus-sessions\/[0-9a-f-]{36}\/(pause|resume|end)$/.test(p)
    || /^\/journeys\/[0-9a-f-]{36}\/exit$/.test(p)
    || ['accept','presence','seat','ready','unready','leave','cabin'].some(a=>p==='/study-flights/'+room+'/'+a)
}
export function gateway({origin,tls,proof}){
  const check=!!tls,port=check?18389:18387,base='http://127.0.0.1:'+port
  const fixed=!!proof && /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(origin)
  if(check?!/^https:\/\/localhost:\d+$/.test(origin):!fixed&&!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin))throw Error('Invalid gateway origin')
  const state=path.join(root,'server/.runtime',check?'check':'studio')
  const sessions=new Map(),rates=new Map()
  const ttl=12*3600000, host=new URL(origin).host
  const trusted=req=>req.headers.host===host && (check || (fixed && req.socket.remoteAddress==='127.0.0.1') || req.headers['x-forwarded-proto']==='https') &&
    (!req.headers.origin || req.headers.origin===origin)
  function limit(req,kind,max){
    const k=kind+':'+(fixed?String(req.headers['x-forwarded-for']||'shared').split(',').at(-1).trim():req.headers['cf-connecting-ip']||'local')
    let r=rates.get(k)
    if(!r||r.until<Date.now()){r={until:Date.now()+60000,n:0};rates.set(k,r)}
    return ++r.n<=max
  }
  const key=req=>/(?:^|; *)__Host-0km=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]
  function session(req){
    const s=sessions.get(key(req))
    return s?.until>Date.now()?s:null
  }
  function grant(req,res,s){
    sessions.delete(key(req))
    const k=id()
    sessions.set(k,s)
    res.appendHeader('Set-Cookie','__Host-0km='+k+'; Path=/; Secure; HttpOnly; SameSite=Lax')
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
    const s=session(req)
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
      if(!p.startsWith('/api/v1/'))return read?asset(req,res,p,s.room):deny(res)
      if(!allowed(read?'GET':method,p.slice(7),s.room))return deny(res)
      if(!read && (req.headers.origin!==origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')))return deny(res)
      if(!limit(req,'api',900))return deny(res,429)
      if(!read && p.startsWith('/api/v1/auth/')&&!limit(req,'auth',12))return deny(res,429)
    }
    const headers={'X-Study-Guest':'1'}
    let body,query=''
    if(!invite&&!art){
      headers.cookie=[s.cookie,remembered].filter(Boolean).join('; ')
      if(callback){
        if(method!=='GET'||!q||q.length>4096)return deny(res)
        const params=new URLSearchParams(q),clean=new URLSearchParams()
        for(const name of ['state','code','error'])if(params.has(name))clean.set(name,params.get(name))
        query='?'+clean
      }
      for(const h of ['x-csrf-token','idempotency-key'])if(req.headers[h])headers[h]=req.headers[h]
      if(q && /^invite=[0-9a-f]{64}$/.test(q))query='?'+q
      if(!read){
        headers['Content-Type']='application/json'
        const chunks=[]
        let size=0
        for await(const part of req){if((size+=part.length)>32768)return deny(res,413);chunks.push(part)}
        body=Buffer.concat(chunks)
        if(/^\/api\/v1\/auth\/(login|signup|kakao\/(start|finish))$/.test(p)){
          const valid=await fetch(base+s.invite,{redirect:'error',signal:AbortSignal.timeout(5000)})
          await valid.body?.cancel()
          if(!valid.ok||valid.headers.get('x-study-room')!==s.room)return deny(res,410)
          if(p.endsWith('/signup')||p.endsWith('/finish')){
            const token=s.invite.split('/').pop()
            const room=await fetch(base+'/api/v1/study-flights/'+s.room+'?invite='+token,{redirect:'error',signal:AbortSignal.timeout(5000)})
            if(!room.ok)return deny(res,410)
            const details=await room.json()
            if(!['SCHEDULED','FLYING'].includes(details.phase)||details.serverMs>details.cutoff)return deny(res,410)
          }
        }
      }
    }
    const up=await fetch(base+p+query,{method:read?'GET':'POST',headers,body,redirect:callback?'manual':'error',signal:AbortSignal.timeout(callback?22000:15000)})
    const data=Buffer.from(await up.arrayBuffer())
    for(const h of ['content-type','content-security-policy'])if(up.headers.has(h))res.setHeader(h,up.headers.get(h))
    if(invite && up.ok && method==='GET'){
      const room=up.headers.get('x-study-room')
      if(!uuid.test(room)||sessions.size>=2000)return deny(res,503)
      grant(req,res,{room,invite:p,until:Date.now()+ttl})
    }else if(!invite&&!art){
      const cookie=up.headers.getSetCookie().findLast(v=>v.startsWith(check?'STUDIO_CHECK_SID=':'STUDIO_PRIVATE_SID='))
      if(cookie)s.cookie=cookie.split(';')[0]
      for(const c of up.headers.getSetCookie())if(c.startsWith('__Host-0km-remember=')){
        res.appendHeader('Set-Cookie',c)
        const seconds=Math.min(2592000,Number(/Max-Age=(\d+)/i.exec(c)?.[1]||0))
        res.appendHeader('Set-Cookie','__Host-0km-invite='+(seconds?s.invite.split('/').pop():'')+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+seconds)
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
        if(p.endsWith('/signup')||p.endsWith('/finish'))fs.appendFileSync(path.join(state,'invite-members.txt'),account.id+'\n',{mode:0o600})
        if(!s.auth||p!=='/api/v1/me')grant(req,res,s)
        s.auth=true
      }
      if(up.ok && p.endsWith('/auth/logout')){s.auth=false;s.cookie='';grant(req,res,s)}
    }
    res.statusCode=up.status
    res.end(data)
  }
  const listener=(req,res)=>handle(req,res).catch(()=>res.headersSent?res.destroy():deny(res,502))
  const server=check?https.createServer(tls,listener):http.createServer(listener)
  // Only the authenticated, room-specific notification socket may cross this boundary.
  // Validate the public Origin here, then originate a loopback handshake to Spring.
  server.on('upgrade',(req,client,head)=>{
    const s=session(req)
    if(!trusted(req)||req.headers.origin!==origin||!s?.auth||!s.cookie||req.url!=='/ws/study/'+s.room||
       req.headers.upgrade?.toLowerCase()!=='websocket'||!limit(req,'ws',30))return client.destroy()
    const out=http.request(base+req.url,{headers:{Connection:'Upgrade',Upgrade:'websocket',Origin:base,
      'Sec-WebSocket-Key':req.headers['sec-websocket-key']||'','Sec-WebSocket-Version':'13',Cookie:s.cookie}})
    client.on('error',()=>client.destroy())
    out.on('error',()=>client.destroy()).on('response',r=>{r.resume();client.destroy()})
    out.on('upgrade',(r,up,extra)=>{
      up.on('error',()=>up.destroy())
      client.on('close',()=>up.destroy());up.on('close',()=>client.destroy())
      client.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+r.headers['sec-websocket-accept']+'\r\n\r\n')
      if(head.length)up.write(head)
      if(extra.length)client.write(extra)
      client.pipe(up).pipe(client)
    })
    out.end()
  })
  const cleanup=setInterval(()=>{
    for(const [k,s] of sessions)if(s.until<=Date.now())sessions.delete(k)
    for(const [k,r] of rates)if(r.until<=Date.now())rates.delete(k)
  },60000)
  cleanup.unref()
  server.on('close',()=>clearInterval(cleanup))
  return server
}
