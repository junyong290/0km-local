import { api, ApiError } from './api'
import { change, path, type Party } from './studyFlights'

export function transient(e: unknown) {
  return e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.code === 'UNAVAILABLE' && e.status === 200)
}

// A timeout can occur after commit. Never infer success from a public invitation
// card, a different passenger's booking, an old ticket or just the requested seat.
export async function issueSeat(room: Party, seat: string, layoutVersion: string) {
  const speaker = room.people?.find(p => p.mine)?.speaker
  const matches = (r: Party) => r.id === room.id && r.revision === room.revision &&
    !!speaker && r.people?.some(p => p.mine && p.speaker === speaker) &&
    r.mine?.seat === seat && !!r.mine.ticket && r.mine.layoutVersion === layoutVersion &&
    r.phase !== 'CANCELLED' && r.phase !== 'ARRIVED'
  try {
    const result = await change(room, 'seat', { seat, layoutVersion })
    if (!matches(result)) throw new ApiError(200, 'UNAVAILABLE', '')
    return result
  } catch (e) {
    if (transient(e)) {
      const result = await api<Party>(path(room.id), 'GET', undefined, undefined, 8000).catch(() => null)
      if (result && matches(result)) return result
    }
    throw e
  }
}

const reason: Record<string, string> = {
  CSRF_STALE: '로그인 연결이 바뀌었어요. 초대장을 다시 열어 주세요.',
  ACCOUNT_CHANGED: '로그인 계정이 바뀌었어요. 초대장을 다시 열어 주세요.',
  AUTH_REQUIRED: '로그인 시간이 만료됐어요. 다시 로그인해 주세요.',
  ACCEPT_REQUIRED: '참여 기록을 찾지 못했어요. 초대장에서 다시 참여해 주세요.',
  DEVICE_MOVED: '다른 기기에서 공부하고 있어요. 이 기기에서 이어갈지 확인해 주세요.',
  SEAT_OCCUPIED: '방금 다른 여행자가 선택한 좌석이에요. 다른 좌석을 골라 주세요.',
  VERSION_CONFLICT: '일정이 바뀌었어요. 새 출발 시각을 확인해 주세요.',
  TICKET_REVOKED: '좌석이 바뀌었어요. 최신 탑승권을 확인해 주세요.',
  COUNTING_DOWN: '이미 출발 준비에 들어가 좌석을 바꿀 수 없어요.',
  INVITE_CLOSED: '탑승 가능 시간이 지났어요. 새 초대를 요청해 주세요.',
  INVITE_INVALID: '초대장이 변경되었어요. 최신 초대장을 확인해 주세요.',
  INVITE_EXPIRED: '초대가 만료됐어요. 새 초대장을 요청해 주세요.',
  ROOM_CANCELLED: '방장이 취소한 비행이에요.',
  ALREADY_DEPARTED: '이미 탑승 시간이 지났어요.',
}
export function seatProblem(e: unknown, stage: 'read'|'presence'|'seat'|'ready') {
  const err = e instanceof ApiError ? e : undefined
  const status = err?.status
  const message = reason[err?.code || ''] || (
    status === 401 ? reason.AUTH_REQUIRED :
    status === 403 ? '이 비행의 참여 상태를 확인하지 못했어요. 원래 초대장을 다시 열어 주세요.' :
    status === 404 || status === 410 ? reason.INVITE_EXPIRED :
    status === 409 ? '좌석 정보가 변경됐어요. 다시 확인해 주세요.' :
    status === 429 ? '요청이 많아요. 잠시 후 다시 시도해 주세요.' :
    transient(e) ? '연결이 끊겼어요. 다시 시도해 좌석을 확인해 주세요.' :
    '좌석을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
  const id = err?.requestId
  const code = err && Object.prototype.hasOwnProperty.call(reason, err.code) ? err.code : 'REQUEST_FAILED'
  const build = document.querySelector<HTMLMetaElement>('meta[name="studio-build"]')?.content
  const details = [new Date().toISOString(), build, stage, status, code, id].filter(v => v != null).join(' · ')
  return { message, id, details, stage, code, reconnect: status === 401 || status === 403 }
}
