import { computed, reactive } from 'vue'
import { useStudio } from './store'
import { sharedAudioOutput } from './soundMix'
import manifest from './interaction-audio-manifest.json'

type Effect = 'ui' | 'door' | 'tear' | 'shutter'
interface Settings { enabled: boolean; volume: number; explicit: boolean }
const accounts = new Map<string, Settings>()
const buffers = new WeakMap<AudioContext, Map<Effect, AudioBuffer>>()
const voices = new Set<{ identity: string; audio: AudioContext; gain: GainNode }>()

function settings(id: string) {
  let prefs = accounts.get(id)
  if (!prefs) {
    let saved: Partial<Settings> = {}
    try { saved = JSON.parse(localStorage.getItem(id) || '{}') || {} } catch { /* private mode */ }
    prefs = reactive({
      explicit: typeof saved.enabled === 'boolean',
      enabled: saved.enabled === true,
      volume: Number.isFinite(saved.volume) ? Math.max(0, Math.min(1, saved.volume!)) : 0.45,
    })
    accounts.set(id, prefs)
  }
  return prefs
}

// Original synthetic UI tick, booth latch, shutter and paper tear. No network audio or microphone.
export function clip(audio: AudioContext, kind: Effect) {
  let bank = buffers.get(audio)
  if (!bank) { bank = new Map(); buffers.set(audio, bank) }
  const cached = bank.get(kind)
  if (cached) return cached
  const duration = manifest.durationsSeconds[kind]
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate)
  const samples = buffer.getChannelData(0)
  let seed = 7957, smooth = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / audio.sampleRate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = seed / 2147483648 - 1
    smooth += 0.21 * (noise - smooth)
    const onset = Math.min(1, t / 0.004)
    const release = Math.min(1, (samples.length - 1 - i) / (audio.sampleRate * 0.014))
    let sample: number
    if (kind === 'ui') sample = 0.11 * Math.sin(2 * Math.PI * 740 * t) * Math.exp(-78 * t)
    else if (kind === 'shutter') {
      const u = t < .049 ? t : t - .049
      const click = .28 * (noise - smooth) + .09 * Math.sin(2 * Math.PI * 920 * u)
      sample = click * Math.exp(-96 * u) * (t < .049 ? 1 : .65)
    }
    else if (kind === 'door')
      sample = (0.30 * smooth + 0.12 * Math.sin(2 * Math.PI * 148 * t)) * Math.exp(-36 * t)
    else
      sample = 0.19 * (noise - smooth) * (0.20 + 0.80 * Math.sin(t * 116) ** 2) * Math.exp(-8 * t)
    samples[i] = sample * onset * release
  }
  bank.set(kind, buffer)
  return buffer
}

export function useInteractionAudio() {
  const store = useStudio()
  const identity = () => '0km:effects:5.2:' + (store.me?.id || 'guest')
  const prefs = computed(() => settings(identity()))
  function save() {
    const id = identity(), value = prefs.value
    try { localStorage.setItem(id, JSON.stringify(value)) } catch { /* session settings stay usable */ }
    for (const voice of voices) {
      const target = value.enabled && voice.identity === id ? value.volume : 0
      voice.gain.gain.setTargetAtTime(target, voice.audio.currentTime, 0.008)
    }
  }
  async function enable(enabled: boolean) {
    const id = identity()
    if (enabled) {
      try {
        const { audio } = sharedAudioOutput()
        await audio.resume()
        if (audio.state !== 'running' || id !== identity()) return false
      } catch { return false }
    }
    prefs.value.explicit = true
    prefs.value.enabled = enabled
    save()
    return true
  }
  function volume(value: number) {
    if (!Number.isFinite(value)) return
    prefs.value.volume = Math.max(0, Math.min(1, value))
    save()
  }
  async function play(kind: Effect, stillCurrent: () => boolean = () => true) {
    const id = identity(), start = performance.now()
    if (!prefs.value.enabled || !prefs.value.volume || document.hidden) return
    try {
      const { audio, output } = sharedAudioOutput()
      if (audio.state !== 'running') await audio.resume()
      if (!prefs.value.enabled || !prefs.value.volume || audio.state !== 'running' ||
        id !== identity() || document.hidden || !stillCurrent() || performance.now() - start > 250) return
      const source = audio.createBufferSource(), gain = audio.createGain()
      const voice = { identity: id, audio, gain }
      source.buffer = clip(audio, kind)
      gain.gain.value = prefs.value.volume
      source.connect(gain).connect(output)
      source.onended = () => { voices.delete(voice); source.disconnect(); gain.disconnect() }
      voices.add(voice)
      source.start()
    } catch { /* An unavailable output never changes the completed action. */ }
  }
  return { prefs, enable, volume, play }
}
