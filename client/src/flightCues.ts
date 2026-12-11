import type { FlightPhase } from './flightMedia'
// Seconds of actual video, simulated ground speed (km/h), feet above the airport datum.
// "cut" starts a new shot. Do not interpolate a discontinuity across an edit.
type Cue = readonly [number, string, number, number, boolean?]
export const profiles: Record<FlightPhase, readonly Cue[]> = {
  DEPARTURE: [
    [0, '격납고 대기', 0, 0],
    [3.45, '계류장 이동', 8, 0, true],
    [5.9, '활주', 40, 0, true],
    [10, '활주 가속', 198, 0],
    [11.35, '기수 들기', 255, 0],
    [12.5, '이륙', 269, 0],
    [13.65, '초기 상승', 295, 65],
    [16.75, '상승', 325, 170],
    [17.25, '상승 · 장면 전환', 465, 4400, true],
    [19.3, '상승', 472, 4520],
  ],
  CRUISE: [
    [0, '순항', 842, 35000],
    [15, '순항', 846, 35000],
    [31, '순항', 848, 35000],
    [47, '순항', 844, 35000],
    [63.9, '순항', 842, 35000],
  ],
  LANDING: [
    [0, '접근', 263, 1280],
    [3.7, '최종 접근', 254, 740],
    [6.85, '하강', 246, 160],
    [7.75, '접지 · 장면 전환', 223, 0, true],
    [9.8, '착륙 활주', 146, 0],
    [10.25, '계류장 이동', 21, 0, true],
    [12.8, '감속', 8, 0],
    [13.75, '도착', 0, 0],
  ],
}
export function instrument(phase: FlightPhase, sec: number, elevation?: number | null) {
  const rows = profiles[phase],
    time = Number.isFinite(sec) ? Math.max(0, sec) : 0
  let i = 0
  while (i + 1 < rows.length && rows[i + 1][0] <= time) i++
  const a = rows[i],
    b = rows[Math.min(i + 1, rows.length - 1)],
    f = b[4] || b === a ? 0 : Math.min(1, (time - a[0]) / (b[0] - a[0]))
  const field = typeof elevation === 'number' && Number.isFinite(elevation)
  const altitude = a[3] + (b[3] - a[3]) * f
  return {
    height: Math.round(altitude),
    stage: a[1],
    speed: Math.round(a[2] + (b[2] - a[2]) * f),
    altitude: Math.round(altitude + (field && phase !== 'CRUISE' ? elevation : 0)),
    datum: field || phase === 'CRUISE' ? 'MSL' : '공항 기준',
  }
}
