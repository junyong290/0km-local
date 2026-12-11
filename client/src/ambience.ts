// Original low-frequency ambient sound. The context is created only after a volume gesture.
export function createAmbience(space: string) {
  let context: AudioContext | undefined,
    level: GainNode | undefined,
    source: AudioBufferSourceNode | undefined
  async function volume(value: number) {
    if (!value && !context) return
    if (!context) {
      context = new AudioContext()
      const seconds = 6,
        rate = context.sampleRate,
        buffer = context.createBuffer(1, rate * seconds, rate),
        data = buffer.getChannelData(0)
      let sample = 0
      for (let i = 0; i < data.length; i++) {
        sample = (sample + 0.018 * (Math.random() * 2 - 1)) / 1.02
        data[i] = sample * 0.8
      }
      // Blend the last 100 ms into the beginning so the loop boundary is quiet.
      const fade = Math.round(rate * 0.1)
      for (let i = 0; i < fade; i++) {
        const t = i / fade
        data[data.length - fade + i] = data[data.length - fade + i] * (1 - t) + data[i] * t
      }
      source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = 0.1
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value =
        space === 'gwangalli-ocean' ? 980 : space === 'louvre-secret-study' ? 340 : 620
      level = context.createGain()
      level.gain.value = 0
      source.connect(filter).connect(level).connect(context.destination)
      source.start()
    }
    await context.resume()
    level?.gain.setTargetAtTime(Math.max(0, Math.min(1, value)) * 0.42, context.currentTime, 0.07)
  }
  function close() {
    source?.stop()
    if (context) void context.close().catch(() => {})
    context = undefined
  }
  return { volume, close }
}
