export type ShareSDK = {
  isInitialized(): boolean
  init(key: string): void
  Share: { sendDefault(payload: object): unknown }
}

const env = import.meta.env
const key = env.VITE_KAKAO_JS_KEY?.trim()
const version = env.VITE_KAKAO_SDK_VERSION || '2.8.5'
const integrity = env.VITE_KAKAO_SDK_SRI || 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj'
export const kakaoConfigured = !!key && /^[a-f0-9]{32}$/i.test(key) && /^\d+\.\d+\.\d+$/.test(version) && /^sha(256|384|512)-[\w+/]+=*$/.test(integrity)
const sdk = () => (window as Window & {Kakao?: ShareSDK}).Kakao
let loading: Promise<ShareSDK> | undefined

export function loadKakao(): Promise<ShareSDK> {
  if (!kakaoConfigured) return Promise.reject(Error('KAKAO_CONFIG'))
  if (loading) return loading
  loading = new Promise<ShareSDK>((resolve,reject) => {
    const script = document.createElement('script')
    const timer = window.setTimeout(fail,12000)
    function fail() {
      clearTimeout(timer)
      script.remove()
      reject(Error('KAKAO_UNAVAILABLE'))
    }
    function ready() {
      clearTimeout(timer)
      try {
        const k = sdk()
        if (!k?.init || !k.isInitialized) return fail()
        if (!k.isInitialized()) k.init(key)
        if (!k.isInitialized() || !k.Share?.sendDefault) return fail()
        resolve(k)
      } catch {fail()}
    }
    if (sdk()) {ready();return}
    script.src = 'https://t1.kakaocdn.net/kakao_js_sdk/'+version+'/kakao.min.js'
    script.integrity = integrity
    script.crossOrigin = 'anonymous'
    script.referrerPolicy = 'no-referrer'
    script.onload = ready
    script.onerror = fail
    document.head.append(script)
  }).catch(e => {loading=undefined;throw e})
  return loading
}
