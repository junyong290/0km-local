// CSS pixels on the projected seam. Only the continuous, downward frontier counts.
export class TearGesture {
  progress = 0
  get count() {
    return Math.floor(this.progress * 32)
  }
  set count(n: number) {
    this.progress = n / 32
  }
  private tracking = false
  private x = 0
  private y = 0
  start(x: number, y: number, length: number) {
    this.stop()
    if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(x + y)) return false
    const edge = this.progress * length
    if (Math.abs(x) > 36 || y < -24 || y > edge + Math.min(20, length * 0.1)) return false
    this.x = x
    this.y = Math.min(y, edge)
    return (this.tracking = true)
  }
  move(x: number, y: number, length: number) {
    if (!this.tracking || !Number.isFinite(x + y + length) || length <= 0) return false
    const ax = this.x,
      ay = this.y
    this.x = x
    this.y = y
    if (y <= ay) return false
    // Clip even a single fast sample to the strip. Returning far below a gap
    // cannot bridge it, but backtracking to the torn edge always works.
    const dx = x - ax
    if (!dx && Math.abs(x) > 40) return false
    const a = dx ? (-40 - ax) / dx : 0,
      b = dx ? (40 - ax) / dx : 1
    const lo = Math.max(0, Math.min(a, b)),
      hi = Math.min(1, Math.max(a, b))
    if (hi <= lo || ay + lo * (y - ay) > this.progress * length + 3) return false
    this.progress = Math.max(this.progress, Math.min(1, (ay + hi * (y - ay)) / length))
    return this.progress >= 0.92
  }
  stop() {
    this.tracking = false
  }
}
