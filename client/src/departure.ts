const step=300_000
const day=86_400_000
export const pad=(n:number)=>String(n).padStart(2,'0')
export const isoDay=(t:number)=>new Date(t).toISOString().slice(0,10)
export const shiftDay=(d:string,n:number)=>isoDay(Date.parse(d)+n*day)
export const weekday=(d:string)=>new Date(d).getUTCDay()
export const shortDate=(d:string)=>Number(d.slice(5,7))+'월 '+Number(d.slice(8,10))+'일 ('+'일월화수목금토'[weekday(d)]+')'
const formats=new Map<string,Intl.DateTimeFormat>()
export function wall(ms:number,zone:string,precise=false){
  if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat('en-CA',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  }))
  const p=Object.fromEntries(formats.get(zone)!.formatToParts(ms).map(v=>[v.type,v.value]))
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+(precise&&p.second!=='00'?':'+p.second:'')
}

// Use UTC only for arithmetic on calendar labels. Round-trip the offsets on
// either side of a transition to reject skipped and repeated wall times.
function offset(ms:number,zone:string){
  return Date.parse(wall(ms,zone)+'Z')-ms
}
export function daySlots(date:string,zone:string){
  const start=Date.parse(date)
  const offsets=[...new Set([-1,0,1,2].map(i=>offset(start+i*day,zone)))]
  return Array.from({length:288},(_,i)=>{
    const ms=start+i*step
    if(offsets.length===1)return ms-offsets[0]
    const valid=offsets.map(o=>ms-o).filter(t=>t+offset(t,zone)===ms)
    return valid.length===1?valid[0]:NaN
  })
}
export function slotIndex(local:string){
  return Number(local.slice(11,13))*12+Number(local.slice(14,16))/5
}
export function instant(local:string,zone:string){
  if(!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5][05]$/.test(local))return NaN
  const t=daySlots(local.slice(0,10),zone)[slotIndex(local)]
  return Number.isFinite(t)&&wall(t,zone)===local?t:NaN
}
export function nextSlot(now:number,zone:string,minutes=0){
  let t=Math.ceil((now+(minutes?minutes*60_000:1))/step)*step
  for(let i=0;i<288;i++,t+=step){
    const value=wall(t,zone)
    if(instant(value,zone)===t)return value
  }
  throw new RangeError('No valid departure')
}
export function countdown(ms:number){
  const sec=Math.max(0,Math.ceil(ms/1000))
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(pad).join(':')
}
