// A private site pass is independent of the account session and any boarding code.
import fs from 'node:fs'
import path from 'node:path'
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'

const passFile=dir=>path.join(dir,'beta-pass.json')
export function readPass(dir){
  try{
    const pass=JSON.parse(fs.readFileSync(passFile(dir),'utf8'))
    if(/^[A-F0-9]{16}$/.test(pass.code)&&/^[a-f0-9]{64}$/.test(pass.key))return pass
  }catch{}
}
export function setPass(dir,mode){
  const current=readPass(dir)
  const pass={code:current&&mode!=='rotate'?current.code:randomBytes(8).toString('hex').toUpperCase(),
    key:current&&mode==='start'?current.key:randomBytes(32).toString('hex'),enabled:mode!=='stop'}
  const target=passFile(dir)
  fs.writeFileSync(target+'.new',JSON.stringify(pass),{mode:0o600})
  fs.renameSync(target+'.new',target)
}
function sign(pass,body){
  return createHmac('sha256',pass.key).update(body).digest('hex')
}
export function betaCookie(req,pass){
  if(!pass?.enabled)return false
  const hit=/(?:^|; *)__Host-0km-beta=(\d{13}\.[a-f0-9]{32})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')
  return !!hit && Number(hit[1].split('.')[0])>Date.now() && timingSafeEqual(Buffer.from(hit[2]),Buffer.from(sign(pass,hit[1])))
}
export function issuePass(pass,input,res){
  const code=input?.replace(/[ -]/g,'').toUpperCase()
  if(!/^[A-F0-9]{16}$/.test(code||'')||!timingSafeEqual(Buffer.from(code),Buffer.from(pass.code)))return false
  const seconds=14*86400
  const body=(Date.now()+seconds*1000)+'.'+randomBytes(16).toString('hex')
  res.appendHeader('Set-Cookie','__Host-0km-beta='+body+'.'+sign(pass,body)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+seconds)
  return true
}

// Exact user-facing routes only. Internal endpoints, even read-only ones,
// are deliberately not inherited by new server controllers.
const routes={
  GET:[
    /^\/(?:me\/(?:notices|friends(?:\/[a-f0-9-]{36})?|offers)|community\/listings|posts\/[a-f0-9-]{36}\/art)$/,
    /^\/(?:features|routes|me|auth\/(?:csrf|kakao\/status|kakao\/callback)|study-alarms|study-flights(?:\/(?:clock|[a-f0-9-]{36}))?)$/,
    /^\/me\/(?:active-state|favorites|plans(?:\/[\w-]+)?|diary(?:\/tasks)?|focus-records|travel-records|passport(?:\/[\w-]+\/photo)?|wardrobe)$/,
    /^\/(?:spaces|landmarks|destinations)(?:\/[\w-]+(?:\/(?:provenance|spaces|reviews))?)?$/,
    /^\/(?:members\/[\w-]+(?:\/(?:following|followers))?|posts(?:\/[\w-]+(?:\/comments)?)?)$/,
    /^\/(?:rooms\/[\w-]+\/(?:summary|messages|snapshot)|(?:journeys|focus-sessions|tickets|trip-drafts)\/[\w-]+)$/,
  ],
  POST:[
    /^\/(?:me\/(?:notices\/read|friends|presence|offers(?:\/decline)?)|community\/(?:listings|flags)|posts\/[a-f0-9-]{36}\/heart)$/,
    /^\/(?:auth\/(?:login|logout|signup|kakao\/(?:start|finish)|recovery\/(?:issue|email|reset))|session-control\/takeover|break|study-codes\/resolve|study-alarms\/(?:push|read))$/,
    /^\/me\/(?:favorites|plans(?:\/[\w-]+\/items)?|study-control|diary\/tasks)$/,
    /^\/study-flights(?:\/[a-f0-9-]{36}\/(?:enter|accept|presence|seat|ready|unready|standby|cabin|launch|chat|cancel|reschedule|number|rotate|leave))?$/,
    /^\/(?:spaces\/[\w-]+\/reviews|rooms\/[\w-]+\/(?:join|leave)|posts(?:\/[\w-]+\/comments)?|focus-sessions(?:\/[\w-]+\/(?:pause|resume|end))?)$/,
    /^\/(?:journeys\/[\w-]+\/(?:cancel|exit)|trip-drafts(?:\/[\w-]+\/(?:ticket|board-and-start))?)$/,
  ],
  PUT:[/^\/(?:me\/(?:diary\/(?:selection|\d{4}-\d\d-\d\d)|passport\/[\w-]+\/(?:memo|photo)|wardrobe)|(?:trip-drafts|rooms)\/[\w-]+\/seat|members\/[\w-]+\/follow)$/],
  PATCH:[/^\/(?:me\/profile|(?:me\/plan-items|me\/plans|posts|comments|reviews|trip-drafts)\/[\w-]+)$/],
  DELETE:[/^\/community\/listings\/[a-f0-9-]{36}$/,/^\/(?:me\/favorites\/[\w-]+\/[\w-]+|(?:me\/plan-items|me\/plans|me\/diary\/selection|comments|reviews|posts)\/[\w-]+|rooms\/[\w-]+\/seat|members\/[\w-]+\/follow)$/]
}
export function betaRoute(method,p){
  return Object.hasOwn(routes,method)&&routes[method].some(rule=>rule.test(p))
}
