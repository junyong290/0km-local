import {ref,watch} from 'vue'
import type {useStudio} from './store'
type Studio=ReturnType<typeof useStudio>
const endpoint='http://127.0.0.1:18469'
export const connection=ref({device:'',last:'',online:false})

let pending=false
const storage=(user:string)=>'0km.mate.device.'+user
function saved(user:string){try{return JSON.parse(localStorage.getItem(storage(user))||'null')}catch{return null}}
async function request(path:string,body:object,token=''){
  const response=await fetch(endpoint+'/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(3500)})
  if(!response.ok)throw Error(response.status===403?'앱에서 연결 코드를 새로 발급하거나 다시 연결해 주세요.':'PC 연결 요청을 확인해 주세요.')
  return response.json()
}
export async function pairMate(s:Studio,code:string){
  if(!s.me)return
  const user=s.me.id
  const result=await request('pair',{user,code})
  if(s.me?.id!==user)return
  localStorage.setItem(storage(user),JSON.stringify({token:result.token,device:'',last:''}))
  await sync(s)
}
export async function forgetMate(s:Studio){
  if(!s.me)return
  const user=s.me.id,v=saved(user)
  if(v)await request('forget',{user},v.token)
  localStorage.removeItem(storage(user));connection.value={device:'',last:'',online:false}
}
async function sync(s:Studio){
  const user=s.me?.id,v=user&&saved(user)
  if(!user||!v){connection.value={device:'',last:'',online:false};return}
  if(pending)return
  pending=true
  try{
    const f=s.focus,running=f?.state==='FOCUS'
    const seconds=Math.round((f?.focusedSeconds||0)+(running?Math.max(0,Date.now()-s.focusReceived)/1000:0))
    const route=s.journey?.routeSnapshot as {arrivalAirport?:string,name?:string}|undefined
    const flight=route?.name||route?.arrivalAirport
    const ends=Number(s.journey?.endsMs)
    const remaining=Number.isFinite(ends)&&ends>0?Math.max(0,Math.ceil((ends-Date.now())/60000)):null
    const place=s.membership?(s.spaces.find(x=>x.roomId===s.membership?.roomId)?.name||'공부방'):s.journey?[flight||'비행',remaining===null?'':'도착까지 '+remaining+'분'].filter(Boolean).join(' · '):'공부 대기'
    const reply=await request('sync',{user,seconds,goal:f?.targetMinutes||0,running,place:place.slice(0,80)},v.token)
    if(s.me?.id!==user||saved(user)?.token!==v.token)return
    connection.value={device:reply.device,last:reply.last,online:true};localStorage.setItem(storage(user),JSON.stringify({...v,device:reply.device,last:reply.last}))
  }catch{if(s.me?.id===user)connection.value={device:v.device,last:v.last,online:false}}
  finally{pending=false}
}
export function startMateSync(s:Studio){
  const stop=watch(()=>[s.me?.id,s.focus?.id,s.focus?.state],()=>void sync(s),{immediate:true})
  const timer=window.setInterval(()=>void sync(s),25000)
  return ()=>{stop();clearInterval(timer)}
}
