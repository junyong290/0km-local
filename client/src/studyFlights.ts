import type { Outfit } from './wardrobe'
import type { LoungeMessage } from './lounge'
import { api, ApiError, errorText } from './api'
import type { FlightRoute } from './components/destinations'

export type Passenger = {
  speaker: string; outfit?: Outfit
  nickname: string; avatar: string; seat?: string; readyMs?: number; seen: number
  candidate?: string; boardingStage?: 'seat'|'ticket'|'lounge'
  journeyState?: string; mine: boolean; host: boolean
}
export type Party = {
  id: string; name: string; zone: string; departure: number; arrival: number; revision: number
  admission?:'MEMBER'|'FULL'|'OPEN'|'CLOSED'|'ENDED'|'COUNTING_DOWN'
  scheduledMs?:number
  phase: 'SCHEDULED' | 'FLYING' | 'ARRIVED' | 'CANCELLED'; cutoff: number; serverMs: number
  route: FlightRoute & {studyTargetMinutes?:number}; count: number; capacity: number; host: boolean; people?: Passenger[]
  messages?: LoungeMessage[]
  mine?: { seat?: string; layoutVersion?: string; ticket?: string; readyMs?: number; journeyId?: string }
  journeyState?: string; focusedSeconds?: number
  joinCode?:string; crew?: {kind:string;nickname?:string}[]
  inviteToken?: string; inviteImage?: string; shareUrl?: string
}
export const path = (id: string) => '/study-flights/' + encodeURIComponent(id)
export const change = (room: Party, action: string, extra = {}) =>
  api<Party>(path(room.id) + '/' + action, 'POST', { revision: room.revision, ...extra })
export const departureText = (ms: number, zone: string) => new Intl.DateTimeFormat('ko-KR', {
  timeZone: zone, year:'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit'
}).format(ms)
export const dateText = (ms:number, zone:string) => departureText(ms,zone) + ' · ' + zone
export const phaseText = {SCHEDULED:'탑승 대기', FLYING:'비행 중', ARRIVED:'도착', CANCELLED:'취소됨'}
export function explain(e: unknown) {
  const messages: Record<string,string> = {
    NUMBER_INVALID:'코드가 맞지 않거나 만료됐어요. 친구에게 현재 코드를 확인해 주세요.',
    NUMBER_RATE:'시도 횟수를 초과했어요. 5분 후 다시 입력해 주세요.',
    DEVICE_MOVED:'다른 기기에서 이어서 공부하고 있어요.',
    CHAT_RATE:'잠시 후 다시 보내 주세요.',
    INVALID_DEPARTURE_STEP:'출발 시각은 5분 단위로 선택해 주세요.',
    INVALID_DEPARTURE:'앞으로 1년 안의 출발 시간을 골라 주세요. 서머타임 전환으로 중복되거나 없는 시각은 선택할 수 없어요.',
    INVITE_INVALID:'이 초대 주소는 유효하지 않아요. 이미 참여했다면 로그인하고, 새로 참여하려면 방장에게 최신 초대를 받아 주세요.',
    ROOM_CANCELLED:'방장이 취소한 비행이에요.',
    ALREADY_LEFT:'이미 중도 종료한 비행입니다. 내 기록에서 집중 요약을 확인하세요.',
    ALREADY_DEPARTED:'이미 출발했고 늦은 탑승 시간도 지났어요.',
    INVITE_EXPIRED:'비행이 끝나 초대가 만료되었어요.',
    SEAT_OCCUPIED:'방금 다른 여행자가 선택한 좌석이에요. 다른 좌석을 선택해 주세요.',
    TICKET_REVOKED:'좌석이 변경됐어요. 최신 탑승권을 확인해 주세요.',
    NOT_ALL_READY:'모든 여행자가 좌석을 선택하고 준비를 마쳐야 해요.',
    NEED_COMPANION:'동행이 입장하면 함께 출발할 수 있어요.',
    CHECK_BOARDING:'다른 여행자의 연결과 진행 중인 공부를 확인해 주세요.',
    COUNTING_DOWN:'공동 출발 카운트다운이 시작됐어요. 출발 직후 다시 확인해 주세요.',
    HOST_ONLY:'방장만 변경할 수 있어요.',
    INVITE_CLOSED:'이미 출발했거나 참여 시간이 지났어요. 대기실에서 일정을 확인해 주세요.',
    STUDY_FOCUS_CONFLICT:'진행 중이거나 쉬고 있는 집중이 있어요. 내 기록에서 직접 종료한 뒤 탑승해 주세요.',
    ACTIVE_JOURNEY_EXISTS:'진행 중인 비행을 마친 후에 탑승해 주세요.',
    ROOM_LEAVE_REQUIRED:'현재 공간에서 퇴장한 뒤 탑승해 주세요.',
    VERSION_CONFLICT:'일정이 바뀌었습니다. 대기실에서 새 출발 시각을 확인해 주세요.',
    ACCEPT_REQUIRED:'먼저 초대에 참여해 주세요.',
    ROOM_FULL:'현재 모든 자리가 찼어요.',
  }
  return (e instanceof ApiError && messages[e.code]) || errorText(e)
}

// The server supplies the only approved public origin, shared with OG tags.
export function inviteUrl(room:Party) {
  try {
    const u=new URL(room.shareUrl || '')
    const host=u.hostname.toLowerCase()
    if(u.protocol!=='https:' || u.username || u.password || u.hash || u.search ||
      !room.inviteToken || !/^[a-f0-9]{64}$/.test(room.inviteToken) || u.pathname!=='/api/v1/study-invites/'+room.inviteToken ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || /\.(local|lan|localhost|internal|test|invalid|example|home|arpa)$/.test(host)) return ''
    return u.href
  } catch {return ''}
}

export function calendar(r: Party) {
  const stamp=(n:number)=>new Date(n).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z/,'Z')
  const safe=r.name.replace(/([\\,;])/g,'\\$1').replace(/[\r\n]/g,' ')
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//0km//Study Flights//KO','BEGIN:VEVENT',
    'UID:'+r.id+'@0km','SEQUENCE:'+r.revision,'DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(r.departure),'DTEND:'+stamp(r.arrival),
    'SUMMARY:0km · '+safe+' · '+r.route.origin+' → '+r.route.arrivalAirport,
    ...(inviteUrl(r)?['URL:'+new URL('/#'+path(r.id),inviteUrl(r)).href]:[]),'BEGIN:VALARM','TRIGGER:-PT10M','ACTION:DISPLAY','DESCRIPTION:0km 탑승 준비',
    'END:VALARM','END:VEVENT','END:VCALENDAR','']
  const fold=(line:string)=>{
    let result='',size=0
    for(const c of line){const n=new TextEncoder().encode(c).length;if(size+n>75){result+='\r\n ';size=1}result+=c;size+=n}
    return result
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([lines.map(fold).join('\r\n')],{type:'text/calendar;charset=utf-8'}))
  a.download='0km-'+r.id+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}

export type PriorStudy = {
  name:string; count:number; host:boolean; close:boolean; otherDevice:boolean
  stamp:string; previous?:string; slug?:string; flying:boolean; seat?:string
  seconds:number; state:'FOCUS'|'PAUSED'|'WAITING'|'PRESENT'
}
// Consume only on the immediate route transition. Reloads and direct links
// revalidate against the server, including the active device.
let admitted: {room:Party; until:number}|undefined
export function handOff(room:Party){admitted={room,until:performance.now()+5000}}
export function takeAdmission(id:string){
  const current=admitted
  admitted=undefined
  if(current?.room.id===id&&current.until>=performance.now())return current.room
}
export function enter(room: Party, invite?:string, prior?:PriorStudy, close=false) {
  return api<{room:Party;conflict?:never}|{conflict:PriorStudy;room?:never}>(
    path(room.id)+'/enter','POST',{revision:room.revision,invite,confirm:prior?.stamp,close},undefined,10000)
}
