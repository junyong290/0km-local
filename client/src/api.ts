type SessionToken = { token: string; account: string }
let csrf: SessionToken | undefined
let renewing: Promise<SessionToken> | undefined
let signedIn = ''
const studyWrite = (path: string) => path === '/me/study-control' ||
  /^\/study-flights\/[0-9a-f-]{36}\/(enter|accept|presence|seat|ready|standby|unready|launch|chat|cabin)$/.test(path)

async function renewStudyToken(stale: SessionToken) {
  // A login in another tab can rotate the session between two seat updates.
  // Never replay the former passenger's write under a different account.
  if (csrf === stale) {
    const current = await (renewing ??= (async()=>{
      // Only /me may restore a remembered login. Verify before retrying a write.
      const me=await api<{id:string}>('/me','GET',undefined,undefined,6000)
      if (!stale.account || me.id!==stale.account) throw new ApiError(403,'ACCOUNT_CHANGED','계정이 변경됐어요.')
      return api<SessionToken>('/auth/csrf','GET',undefined,undefined,6000)
    })()
      .finally(() => { renewing = undefined }))
    if (!current.account) throw new ApiError(401, 'AUTH_REQUIRED', '로그인이 만료됐어요.')
    if (!stale.account || current.account !== stale.account || current.account !== signedIn)
      throw new ApiError(403, 'ACCOUNT_CHANGED', '로그인 계정이 바뀌었어요. 초대를 다시 열어 주세요.')
    if (csrf === stale) csrf = current
  }
  if (!csrf || !signedIn || csrf.account !== stale.account || csrf.account !== signedIn)
    throw new ApiError(403, 'ACCOUNT_CHANGED', '계정을 확인하고 초대를 다시 열어 주세요.')
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
  ) {
    super(message)
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  key?: string,
  timeout = method === 'GET' ? 30000 : 12000,
  retried = false,
): Promise<T> {
  if (method !== 'GET' && (!csrf || (studyWrite(path) && signedIn && csrf.account!==signedIn))) await refreshCsrf()
  const token = csrf
  const guarded = method !== 'GET' && studyWrite(path)
  if (guarded && signedIn && token?.account !== signedIn)
    throw new ApiError(403, 'ACCOUNT_CHANGED', '로그인 정보를 다시 확인해 주세요.')
  let response: Response
  let data: string
  try {
    response = await fetch('/api/v1' + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(signedIn && method==='GET' && path.startsWith('/study-flights/') ? {'X-Study-Viewer':'member'} : {}),
        ...(body === undefined ? {} : { 'Content-Type': body instanceof Blob ? body.type : 'application/json' }),
        ...(method === 'GET' ? {} : { 'X-CSRF-TOKEN': token!.token }),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    })
    data = await response.text()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError')
      throw new ApiError(0, 'TIMEOUT', '응답이 늦어지고 있습니다. 잠시 후 다시 시도해 주세요.')
    throw new ApiError(
      0,
      'OFFLINE',
      '서버에 연결할 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.',
    )
  }
  if (response.status === 204) return undefined as T
  let result
  try {
    result = data ? JSON.parse(data) : null
  } catch {
    throw new ApiError(response.status, 'UNAVAILABLE', '서비스 연결을 확인해 주세요.')
  }
  const trace = /^[a-f0-9]{12}$/.test(result?.requestId) ? result.requestId as string : undefined
  if (guarded && !retried && token && response.status === 403 && result?.code === 'CSRF_STALE') {
    try { await renewStudyToken(token) }
    catch (e) {
      if (e instanceof ApiError) e.requestId ??= trace
      throw e
    }
    return api<T>(path, method, body, key, timeout, true)
  }
  if (response.status===401 && path==='/me'){signedIn='';csrf=undefined}
  if (!response.ok && result?.code==='DEVICE_MOVED') window.dispatchEvent(new Event('study-controller'))
  if (!response.ok)
    throw new ApiError(
      response.status,
      result?.code ?? 'UNAVAILABLE',
      result?.message ?? '서비스 연결을 확인해 주세요.',
      trace,
    )
  if (path === '/me' || path === '/auth/login' || path === '/auth/signup') signedIn = result?.id || ''
  if (path === '/auth/logout') signedIn = ''
  return result as T
}
export async function refreshCsrf() {
  csrf = await api<SessionToken>('/auth/csrf')
}
const navigation = performance.getEntriesByType('navigation')[0] as
  | PerformanceNavigationTiming
  | undefined
export const tabId =
  (navigation?.type !== 'navigate' && sessionStorage.getItem('zerokm-v5-tab')) ||
  crypto.randomUUID()
sessionStorage.setItem('zerokm-v5-tab', tabId)
const recovery: Record<string, string> = {
  KAKAO_CONFIG:'서버에 카카오 로그인 설정이 필요합니다.',
  KAKAO_EXPIRED:'가입 시간이 지났습니다. 카카오 로그인을 다시 시작해 주세요.',
  KAKAO_DUPLICATE:'이미 사용 중인 닉네임이거나 연결된 계정입니다. 닉네임을 바꾸거나 다시 로그인해 주세요.',
  TERMS_REQUIRED:'가입하려면 필수 이용 조건을 확인해 주세요.',
  INVALID_RECOVERY: '가입 이메일과 복구 코드를 확인해 주세요.',
  SAME_PASSWORD: '이전과 다른 비밀번호를 입력해 주세요.',
  AUTH_REQUIRED: '로그인 후 다시 시도해 주세요.',
  INVALID_CREDENTIALS: '이메일과 비밀번호를 확인해 주세요.',
  CSRF_STALE: '로그인 연결이 갱신됐어요. 화면을 다시 열어 주세요.',
  ACCOUNT_CHANGED: '로그인 계정이 바뀌었어요. 초대를 다시 열어 주세요.',
  FORBIDDEN: '이 작업을 수행할 권한이 없습니다.',
  VALIDATION_FAILED: '입력값과 길이를 확인해 주세요.',
  VERSION_CONFLICT: '다른 곳에서 상태가 변경되었습니다. 최신 상태를 확인해 주세요.',
  CONTROL_REVOKED: '다른 탭에 제어권이 있습니다. 이 탭에서 제어권을 인수할 수 있습니다.',
  ROOM_FULL: '방이 가득 찼습니다. 다른 공간을 선택해 주세요.',
  SEAT_OCCUPIED: '다른 회원이 이 자리에 먼저 앉았습니다. 다른 좌석을 골라 주세요.',
  VISIT_REQUIRED: '입장해 본 공간에 리뷰를 작성할 수 있습니다.',
  SEAT_TOO_FAR: '좌석의 상호작용 위치에 더 가까이 이동해 주세요.',
  ROUTE_UNAVAILABLE: '해당 노선을 현재 이용할 수 없습니다.',
  LANDMARK_UNVERIFIED: '원천 검증이 필요한 공간입니다.',
}
export const errorText = (e: unknown) =>
  e instanceof ApiError && recovery[e.code]
    ? recovery[e.code]
    : e instanceof Error
      ? e.message
      : '요청을 완료하지 못했습니다.'
