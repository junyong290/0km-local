import { watch } from 'vue'
import { sharedAudioOutput } from './soundMix'
import { clip } from './interactionAudio'
import recording from './perforated-ticket.mp3'
import { Perforations } from './tear'

// "Perforated Tear" by everythingsounds, CC BY 4.0. See docs/ticket-audio.md.
// Times in the edited mono recording. Keep the final fibre separate from the moving edge.
const cuts = [[93,139],[138,172],[174,199],[198,240],[244,277],[279,302],[299,345],[486,562]]
let bank: AudioBuffer[] | undefined
let loading: Promise<void> | undefined

function slice(audio: AudioContext, raw: AudioBuffer, a: number, b: number) {
  const rate = raw.sampleRate, start = Math.round(a * rate / 1000)
  const input = raw.getChannelData(0).subarray(start, Math.round(b * rate / 1000))
  const result = audio.createBuffer(1, input.length, rate)
  const out = result.getChannelData(0)
  let energy = 0, peak = 0
  for (let i = 0; i < out.length; i++) {
    const envelope = Math.min(1, i / (rate * .0013), (out.length - 1 - i) / (rate * .004))
    out[i] = input[i] * envelope
    energy += out[i] ** 2
    peak = Math.max(peak, Math.abs(out[i]))
  }
  const scale = Math.min(6, .86 / peak, .085 / Math.sqrt(energy / out.length))
  for (let i = 0; i < out.length; i++) out[i] *= scale
  return result
}

function preload(audio: AudioContext) {
  loading ??= fetch(recording, { signal: AbortSignal.timeout(6000) })
    .then(r => { if (!r.ok) throw Error('ticket'); return r.arrayBuffer() })
    .then(data => audio.decodeAudioData(data))
    .then(raw => { bank = cuts.map(([a,b]) => slice(audio, raw, a, b)) })
    .catch(() => { loading = undefined }) // Next ticket can retry. Never replay missed events.
}

export function usePaperFoley(volume: () => number) {
  const perforations = new Perforations()
  const active = new Map<AudioBufferSourceNode, GainNode>()
  let gain: GainNode | undefined
  let previous = -1
  let lastFinish = ''
  let epoch = 0
  function release(node: AudioBufferSourceNode) {
    node.onended = null
    try { node.stop() } catch {}
    node.disconnect()
    active.get(node)?.disconnect()
    active.delete(node)
  }
  function stop() {
    epoch++
    for (const node of active.keys()) release(node)
    gain?.disconnect()
    gain = undefined
  }
  watch(volume, value => {
    if (!value) stop()
    else if (gain) gain.gain.setTargetAtTime(value, gain.context.currentTime, .008)
  }, {flush:'sync'})

  function warm() {
    if (!volume()) return
    try {
      const { audio } = sharedAudioOutput()
      preload(audio)
      clip(audio, 'tear') // existing local fallback if the file cannot be decoded
    } catch {}
  }
  function begin(progress: number) {
    perforations.start(progress, performance.now())
    if (!volume()) return
    warm()
    try {
      const { audio } = sharedAudioOutput()
      if (audio.state !== 'running') void audio.resume().catch(() => {})
    } catch {}
  }
  function hit(speed: number, accent: boolean, final = false) {
    if (!volume() || document.hidden) return
    try {
      const { audio, output } = sharedAudioOutput()
      if (audio.state !== 'running') return
      if (!gain) {
        gain = audio.createGain()
        gain.gain.value = volume()
        gain.connect(output)
      }
      // Short grains decay even while the pointer remains down. No queued tail on a stall.
      const index = final ? cuts.length - 1 : (previous + 1 + Math.floor(Math.random() * (cuts.length - 2))) % (cuts.length - 1)
      previous = index
      const source = audio.createBufferSource()
      source.buffer = bank?.[index] ?? clip(audio, 'tear')
      source.playbackRate.value = final ? .96 : .925 + speed * .11 + Math.random() * .046
      const envelope = audio.createGain()
      const t = audio.currentTime
      const duration = bank ? source.buffer.duration / source.playbackRate.value : final ? .085 : .035
      const level = final ? 1.23 : (.63 + .28 * speed) * (accent ? 1 : .46) * (.86 + .24 * Math.random())
      envelope.gain.setValueAtTime(0,t)
      envelope.gain.linearRampToValueAtTime(level,t+.001)
      envelope.gain.setValueAtTime(level,t+duration*.66)
      envelope.gain.linearRampToValueAtTime(0,t+duration)
      source.connect(envelope).connect(gain)
      source.onended = () => release(source)
      const oldest = active.keys().next().value
      if (oldest && active.size >= 5) release(oldest)
      source.start(t,0,Math.min(source.buffer.duration, duration * source.playbackRate.value))
      active.set(source, envelope)
    } catch { /* The visual and the flight never depend on an audio device. */ }
  }
  return {
    warm, begin, stop,
    move(progress: number) {
      const grain = perforations.advance(progress, performance.now())
      if (grain) hit(grain.speed, grain.accent)
    },
    finish(ticket: string) {
      if (!ticket || lastFinish === ticket) return
      lastFinish = ticket
      if (!volume()) return
      const at = performance.now(), generation = epoch
      try {
        const { audio } = sharedAudioOutput()
        if (audio.state === 'running') hit(1,true,true)
        else void audio.resume().then(() => {
          if (epoch === generation && ticket === lastFinish && performance.now() - at < 120) hit(1,true,true)
        }).catch(() => {})
      } catch {}
    },
  }
}
