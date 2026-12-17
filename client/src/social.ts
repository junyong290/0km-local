import {ref,shallowRef} from 'vue'
export type Traveler={id:string;nickname:string;avatar:string;activity?:string;bio?:string;relation:string;requestId?:string;outfit?:string}
export type Trip={id:string;mode:'FLIGHT'|'SPACE';name:string;status:string;slug?:string;origin?:string;airport?:string;destination?:string;departure:number;arrival:number;count:number;capacity:number;aboard?:string[];sent?:string[]}
export type Notice={id:number;kind:string;seen:boolean;actor:string;nickname:string;avatar:string;atMs:number;target:string;detail:string;title?:string;snippet?:string;phase?:string;departure?:number;trip?:Trip;pending?:boolean;offerState?:string}
export const profile=shallowRef<{id:string;flight?:string;anchor:DOMRect;source?:HTMLElement}>()
export const picker=ref<{mode:Trip['mode'];id:string;friend?:string}>()
export const panel=ref<'friends'|'notices'>()
export const visible=ref(false)
export function traveler(id:string|undefined,e:Event,flight?:string){
  if(!id)return
  const source=e.currentTarget as HTMLElement
  const anchor=source instanceof HTMLElement && !source.closest('canvas')?source.getBoundingClientRect():
    new DOMRect((e as MouseEvent).clientX,(e as MouseEvent).clientY,0,0)
  profile.value={id,flight,anchor,source}
}
export function invite(mode:Trip['mode'],id:string,friend?:string){
  panel.value=undefined;profile.value=undefined
  picker.value={mode,id,friend}
}
export const when=(time:number)=>new Date(time).toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
export const span=(trip:Trip)=>Math.round((trip.arrival-trip.departure)/60000)+'분'
export function ago(ms:number,now=Date.now()){
  const n=Math.floor((now-ms)/60000)
  return n<1?'방금 전':n<60?n+'분 전':n<1440?Math.floor(n/60)+'시간 전':Math.floor(n/1440)+'일 전'
}
export const label:Record<string,string>={REQUEST:'님이 친구 요청을 보냈어요.',FRIEND:'님과 여행 친구가 되었어요.',FLIGHT:'님이 비행에 초대했어요.',SPACE:'님이 공간에 초대했어요.',LIKE:'님이 좋아요를 눌렀어요.',COMMENT:'님이 댓글을 남겼어요.',FULL:'모집이 마감됐어요.',JOIN:'님이 비행에 합류했어요.',VISIT:'님이 공간에 합류했어요.',CANCEL:'님이 비행을 취소했어요.',CHANGE:'님이 일정을 변경했어요.',ALARM:'출발 10분 전이에요.'}
export const statusText:Record<string,string>={JOINED:'이미 참여한 초대',DECLINED:'거절한 초대',FULL:'정원 마감',ENDED:'종료된 초대',CANCELLED:'취소된 비행',REVOKED:'만료된 초대',OPEN:'모집 중'}
