export const tracks = [
  ['engine', '기내 저음'],
  ['rain', '비'],
  ['wind', '바람'],
  ['water', '잔잔한 물'],
  ['waves', '파도'],
  ['forest', '숲'],
  ['white', '백색소음'],
  ['typing', '타자'],
] as const
export type Track = (typeof tracks)[number][0]
export interface Mix {
  master: number
  tracks: Record<Track, { on: boolean; volume: number }>
}
export function emptyMix(): Mix {
  return {
    master: 0.65,
    tracks: Object.fromEntries(
      tracks.map(([k]) => [k, { on: false, volume: 0.48 }]),
    ) as Mix['tracks'],
  }
}
export function cleanMix(raw: unknown): Mix {
  const mix = emptyMix(),
    data = raw as Partial<Mix> | null
  const clamp = (v: any, d: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d)
  mix.master = clamp(data?.master, mix.master)
  for (const [id] of tracks) {
    const v = data?.tracks?.[id]
    if (v) mix.tracks[id] = { on: v.on === true, volume: clamp(v.volume, 0.48) }
  }
  return mix
}
let ctx: AudioContext | undefined,
  bus: GainNode | undefined,
  limiter: DynamicsCompressorNode | undefined
const buffers = new Map<Track, Promise<AudioBuffer>>()
const voices = new Map<Track, { source: AudioBufferSourceNode; gain: GainNode }>()
export const soundIntention = new Set<string>()
let engineDuck = 1
export function duckEngine(on: boolean) {
  engineDuck = on ? 0.58 : 1
  const voice = voices.get('engine')
  if (voice && ctx) voice.gain.gain.setTargetAtTime(engineLevel * engineScale * engineDuck, ctx.currentTime, on ? .06 : .38)
}
let engineScale = 1,
  engineLevel = 0
export function setEngineScale(value: number) {
  engineScale = Math.max(0.3, Math.min(1, value))
  const v = voices.get('engine')
  if (v && ctx) v.gain.gain.setTargetAtTime(engineLevel * engineScale * engineDuck, ctx.currentTime, 0.85)
}
let lease = 0,
  revision = 0,
  idleTimer = 0
function silence(id: Track) {
  const v = voices.get(id)
  if (!v || !ctx) return
  voices.delete(id)
  if (typeof v.gain.gain.cancelAndHoldAtTime === 'function')
    v.gain.gain.cancelAndHoldAtTime(ctx.currentTime)
  else {
    v.gain.gain.cancelScheduledValues(ctx.currentTime)
    v.gain.gain.setValueAtTime(v.gain.gain.value, ctx.currentTime)
  }
  v.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.12)
  v.source.onended = () => {
    v.source.disconnect()
    v.gain.disconnect()
  }
  v.source.stop(ctx.currentTime + 0.14)
}
export function acquireAudio() {
  clearTimeout(idleTimer)
  revision++
  return ++lease
}
export function sharedAudioOutput() {
  if (!ctx || ctx.state === 'closed') {
    ctx = new AudioContext()
    bus = ctx.createGain()
    bus.gain.value = 0
    limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -9
    limiter.ratio.value = 8
    bus.connect(limiter).connect(ctx.destination)
  }
  return { audio: ctx, output: limiter! }
}
export async function unlockAudio(owner: number) {
  if (owner !== lease) return false
  const { audio } = sharedAudioOutput()
  await audio.resume()
  return audio.state === 'running' && owner === lease
}
// Match the sample value at the wrap without changing the loop period or pitch.
function softenWrap(buffer: AudioBuffer) {
  const n=Math.min(buffer.length>>1, Math.ceil(buffer.sampleRate*.012))
  for(let c=0;c<buffer.numberOfChannels;c++){
    const a=buffer.getChannelData(c), last=a.length-1
    const offset=(a[0]-a[last])/2
    for(let i=0;i<n;i++){
      const weight=.5+.5*Math.cos(Math.PI*i/n)
      a[i]-=offset*weight
      a[last-i]+=offset*weight
    }
  }
  return buffer
}
export function warmEngine() {
  const {audio}=sharedAudioOutput()
  if(!buffers.has('engine')) {
    const task=fetch('/audio/engine.ogg').then(r=>{if(!r.ok)throw Error('engine');return r.arrayBuffer()})
      .then(data=>audio.decodeAudioData(data)).then(softenWrap)
    buffers.set('engine',task)
    void task.catch(()=>buffers.delete('engine'))
  }
}
export async function applyMix(owner: number, mix: Mix, audible: boolean, duck=1, fade=.035) {
  if (owner !== lease || !ctx || !bus) return
  const version = ++revision,
    audio = ctx
  const selectedGain = tracks.reduce(
    (total, [id]) => total + (mix.tracks[id].on ? mix.tracks[id].volume : 0),
    0,
  )
  // Preserve output headroom even when every track is at its maximum.
  const masterGain = audible ? (mix.master * 0.68) / Math.max(1, selectedGain) : 0
  bus.gain.setTargetAtTime(masterGain*duck, audio.currentTime, audible?fade:.006)
  await Promise.all(
    tracks.map(async ([id]) => {
      const setting = mix.tracks[id]
      if (!audible || !setting.on) {
        silence(id)
        return
      }
      let voice = voices.get(id)
      if (!voice) {
        let loading = buffers.get(id)
        if (!loading) {
          loading = fetch('/audio/' + id + '.ogg')
            .then((r) => {
              if (!r.ok) throw Error(id)
              return r.arrayBuffer()
            })
            .then((ab) => audio.decodeAudioData(ab))
            .then(buf=>id==='engine'?softenWrap(buf):buf)
            .catch((e) => {
              buffers.delete(id)
              throw e
            })
          buffers.set(id, loading)
        }
        const buf = await loading
        if (owner !== lease || version !== revision) return
        const source = audio.createBufferSource(),
          gain = audio.createGain()
        gain.gain.value = 0
        source.buffer = buf
        source.loop = true
        source.loopStart = 0
        source.loopEnd = buf.duration
        source.connect(gain).connect(bus!)
        source.start()
        voice = { source, gain }
        voices.set(id, voice)
      }
      if (id === 'engine') engineLevel = setting.volume
      voice.gain.gain.setTargetAtTime(
        setting.volume * (id === 'engine' ? engineScale * engineDuck : 1),
        audio.currentTime,
        id === 'engine' ? 0.35 : 0.045,
      )
    }),
  )
}
export function audioState() {
  return ctx?.state ?? 'suspended'
}
export function releaseAudio(owner: number) {
  if (owner !== lease) return
  revision++
  lease++
  for (const id of voices.keys()) silence(id)
  idleTimer = window.setTimeout(() => {
    if (!voices.size && ctx?.state === 'running') void ctx.suspend().catch(() => {})
  }, 300)
}
