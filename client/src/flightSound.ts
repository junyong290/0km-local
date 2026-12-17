import {guestRoom,privateBeta} from './guest'
import { reactive, ref, watch } from 'vue'
import {
  acquireAudio,
  duckEngine,
  releaseAudio,
  applyMix,
  cleanMix,
  sharedAudioOutput,
  warmEngine,
} from './soundMix'
import type { FlightPhase } from './flightMedia'
import { clip } from './interactionAudio'

// One local flight at a time. Never replicate preferences through the party API.
function read(k: string) {
  try {
    return JSON.parse(localStorage.getItem(k) || 'null')
  } catch {
    return null
  }
}
function save(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* private browsing */
  }
}
const level = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d
export const sound = reactive({ enabled: true, mix: cleanMix(null), chime: 0.5, fx: 0.65 })
export const blockedSound = ref(false), soundNote = ref('')
let key = '', base = '', owner = 0, epoch = 0
type Effect = 'fx' | 'chime'
const effects = new Map<AudioBufferSourceNode, { gain: GainNode; kind: Effect }>()
const heard = new Set<string>()
let bell: Promise<AudioBuffer> | undefined
let pending: { token: number; expires: number; buffer: AudioBuffer; mark: string } | undefined

// Decode the supplied file once. Never trim, loop, resample for an effect,
// or change playbackRate. Web Audio handles the output device sample rate.
// The invitation build does not redistribute the local preview recording.
// Play the same two-note cue through the existing volume, ducking and once-per-phase bus.
function boardingBell(audio:BaseAudioContext){
  const buffer=audio.createBuffer(1,Math.floor(audio.sampleRate*1.55),audio.sampleRate)
  const data=buffer.getChannelData(0)
  for(const [start,hz] of [[0,784],[.38,622.25]]){
    for(let i=Math.floor(start*audio.sampleRate);i<data.length;i++){
      const t=Math.max(0,i/audio.sampleRate-start), a=t*hz*2*Math.PI
      data[i]+=.34*(Math.sin(a)+.18*Math.sin(2.01*a))*Math.min(t*140,1)*Math.exp(-4.6*t)
    }
  }
  return buffer
}
function loadChime() {
  if (!bell) {
    const { audio } = sharedAudioOutput()
    bell = guestRoom || privateBeta ? Promise.resolve(boardingBell(audio)) : fetch('/audio/cabin-chime.mp3')
      .then(r => {
        if (!r.ok) throw Error('chime')
        return r.arrayBuffer()
      })
      .then(bytes => audio.decodeAudioData(bytes))
      .catch(error => { bell = undefined; throw error })
  }
  return bell
}
export function prepareSound(user: string, legacyVolume?: number) {
  const next = '0km:sound:5.2:' + user
  if (next !== base) {
    stopSound()
    key = ''
    base = next
    const saved = read(base + ':flight'),
      old = read(base + ':mix'),
      effects = read('0km:effects:5.2:' + user)
    const mix = cleanMix(saved?.mix ?? old)
    if (!saved && !old) {
      mix.master = level(legacyVolume, 0.45)
      mix.tracks.engine = { on: true, volume: 0.82 }
    }
    Object.assign(sound, {
      mix,
      enabled:
        saved?.enabled ?? (mix.master > 0 && (!old || Object.values(mix.tracks).some((t) => t.on))),
      // Respect an explicit zero on the old combined chime/tear control.
      chime: level(saved?.chime, saved?.fx === 0 ? 0 : 0.5),
      fx: level(saved?.fx, effects?.enabled === false ? 0 : level(effects?.volume, 0.65)),
    })
    key = base + ':flight'
  }
  try {
    warmEngine()
    clip(sharedAudioOutput().audio, 'tear')
    void loadChime().catch(() => {}) // Retry at the cue if preloading failed.
  } catch {
    blockedSound.value = true
  }
}
export function preset(store: boolean) {
  if (store) save(base + ':preset', sound.mix)
  else if (read(base + ':preset')) sound.mix = cleanMix(read(base + ':preset'))
  else soundNote.value = '저장한 프리셋이 없습니다.'
}
function cancelEffects() {
  epoch++
  pending = undefined
  for (const [node, v] of effects) {
    v.gain.disconnect()
    node.onended = null
    node.stop()
    node.disconnect()
  }
  effects.clear()
  duckEngine(false)
}
function sync(fade = 0.035) {
  if (!sound.enabled || !sound.mix.master) cancelEffects()
  for (const [node, { gain, kind }] of effects)
    gain.gain.setTargetAtTime(sound.mix.master * sound[kind], node.context.currentTime, 0.008)
  if (owner)
    void applyMix(
      owner,
      sound.mix,
      sound.enabled && !blockedSound.value && sound.mix.master > 0,
      1,
      fade,
    ).catch(() => {
      soundNote.value = '환경음 파일을 확인해 주세요. 트랙을 다시 켜서 재시도할 수 있습니다.'
    })
}
watch(
  sound,
  () => {
    if (key) {
      save(key, sound)
      sync()
    }
  },
  { flush: 'sync' },
)
function check() {
  blockedSound.value = sharedAudioOutput().audio.state !== 'running'
  if (!blockedSound.value) flushChime()
  sync(0.22)
}
export function unlockSound() {
  if (!sound.enabled) return
  try {
    const { audio } = sharedAudioOutput()
    void loadChime().catch(() => {})
    audio.removeEventListener('statechange', check)
    audio.addEventListener('statechange', check)
    blockedSound.value = audio.state !== 'running'
    void audio.resume().then(check, () => {
      blockedSound.value = true
    })
  } catch {
    blockedSound.value = true
  }
}
export function toggleSound() {
  if (sound.enabled && !blockedSound.value) {
    sound.enabled = false
    return
  }
  sound.enabled = true
  if (!sound.mix.master) sound.mix.master = 0.45
  unlockSound()
}
function play(buffer: AudioBuffer, kind: Effect, at: number) {
  const { audio, output } = sharedAudioOutput()
  const node = audio.createBufferSource(),
    gain = audio.createGain()
  node.buffer = buffer
  gain.gain.value = sound.mix.master * sound[kind]
  node.connect(gain).connect(output)
  effects.set(node, { gain, kind })
  if (kind === 'chime') duckEngine(true)
  node.onended = () => {
    effects.delete(node)
    if (kind === 'chime' && ![...effects.values()].some(e => e.kind === 'chime')) duckEngine(false)
    node.disconnect()
    gain.disconnect()
  }
  node.start(at)
}
export function rip() {
  if (!sound.enabled || !sound.fx || !sound.mix.master) return
  try {
    const { audio } = sharedAudioOutput(),
      token = epoch,
      at = performance.now()
    const fire = () => {
      if (token === epoch && sound.enabled && audio.state === 'running' && performance.now() - at < 180)
        play(clip(audio, 'tear'), 'fx', audio.currentTime)
    }
    if (audio.state === 'running') fire()
    else
      void audio.resume().then(fire, () => {
        blockedSound.value = true
      })
  } catch {
    blockedSound.value = true
  }
}
function flushChime() {
  if (!pending) return
  const { audio } = sharedAudioOutput()
  if (audio.state !== 'running') return
  const cue = pending
  pending = undefined
  if (owner && cue.token === epoch && performance.now() <= cue.expires &&
      sound.enabled && sound.mix.master && sound.chime)
    claimCue(cue.mark, () => {
      if (!owner || cue.token !== epoch || performance.now() > cue.expires ||
          audio.state !== 'running' || !sound.enabled || !sound.mix.master || !sound.chime) return
      play(cue.buffer, 'chime', audio.currentTime)
    })
}

// A unique IndexedDB write is atomic across Chrome renderer processes, even
// if the second tab hasn't seen the other tab's localStorage update yet.
function firstOnDevice(mark:string):Promise<boolean>{
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('0km-flight-cues',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('played')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result, tx=db.transaction('played','readwrite')
      const add=tx.objectStore('played').add(Date.now(),mark)
      tx.oncomplete=()=>resolve(true)
      tx.onabort=()=>add.error?.name==='ConstraintError'?resolve(false):reject(tx.error)
      db.close()
    }
  })
}

// Acquire only a short lease while the video buffers. No mark is written
// until playback. Other tabs recheck the durable marker under the same lock.
const leases=new Map<string,Promise<(() => void) | undefined>>()
export function warmCue(id:string,phase:FlightPhase){
  const mark=base+':chime:'+id+':'+phase
  if(!navigator.locks || read(mark) || leases.has(mark))return
  const token=epoch
  // Register the request synchronously. A fast playing event must not
  // enqueue a second request behind our own still-pending lock.
  const ready=new Promise<(() => void) | undefined>(accept=>{
    void navigator.locks.request(mark,{ifAvailable:true},lock=>{
      if(!lock || token!==epoch){accept(undefined);return}
      return new Promise<void>(resolve=>{
        const timer=setTimeout(()=>release(),3000)
        const release=()=>{clearTimeout(timer);leases.delete(mark);resolve()}
        accept(release)
      })
    }).then(()=>leases.delete(mark),()=>{leases.delete(mark);accept(undefined)})
  })
  leases.set(mark,ready)
}
async function claimCue(mark:string, fire:()=>void) {
  const claim = async (locked=false) => {
    if (heard.has(mark) || read(mark)) return
    heard.add(mark)
    save(mark,true)
    if ((!locked || !read(mark)) && !await firstOnDevice(mark).catch(()=>true)) return
    fire()
  }
  const release=await leases.get(mark)
  if(release){void claim(true).finally(release)}
  else if (navigator.locks) void navigator.locks.request(mark,()=>claim(true)).catch(()=>claim())
  else void claim()
}

// A muted or missed boundary is consumed, so later changes to volume,
// camera, fullscreen or playback never queue an old ding-dong.
export function presentSound(id: string, phase: FlightPhase, live: boolean) {
  if (!owner) {
    owner = acquireAudio()
    try { check() } catch { blockedSound.value = true }
  }
  if (!live) return
  const mark = base + ':chime:' + id + ':' + phase
  if (heard.has(mark)) return
  const token = epoch
  const audible=!!(sound.enabled && sound.mix.master && sound.chime)
  if (!audible) { claimCue(mark,()=>{}); return }
  const expires=performance.now()+4000
  try {
    if (sharedAudioOutput().audio.state !== 'running') unlockSound()
    void loadChime().then(buffer=>{
      if (!owner || token!==epoch || performance.now()>expires) return
      pending={token,expires,buffer,mark}
      flushChime()
    }).catch(()=>{if(token===epoch)soundNote.value='기내 차임을 불러오지 못했습니다.'})
  } catch { blockedSound.value=true }
}
export function stopSound() {
  for(const lease of leases.values())void lease.then(release=>release?.())
  cancelEffects()
  if (owner) releaseAudio(owner)
  owner = 0
  if (base)
    try {
      sharedAudioOutput().audio.removeEventListener('statechange', check)
    } catch {}
  blockedSound.value = false
  soundNote.value = ''
}
