export interface AirportInfo {
  iata: string
  icao: string
  name: string
  latitude: number
  longitude: number
  elevationFt: number
  timeZone: string
  countryCode: string
}
export interface FlightRoute {
  id: string
  name: string
  origin: string
  arrivalAirport: string
  durationMinutes: number
  representativeDurationSeconds: number
  routeDurationMs: number
  destinationId: string
  arrivalCityId: string
  routeVersion: string
  flightNumber: string
  sourceUrl: string
  validFrom: string
  validUntil: string
  citySlug?: string
  countryName?: string
  countryCode?: string
  verifiedOn?: string
  sourcePublisher?: string
  originAirportInfo?: AirportInfo
  arrivalAirportInfo?: AirportInfo
  scheduledDepartureLocal?: string
  scheduledArrivalLocal?: string
  matchMinimumMinutes?: number
  matchPercent?: number
  durationMethod?: 'SINGLE' | 'MEAN'
  sampleCount?: number
  aggregation?: string
  operatingDays?: string
}
export function flightTime(minutes: number) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60
  return [hours && hours + '시간', rest && rest + '분'].filter(Boolean).join(' ') || '0분'
}

export type DurationBand = '' | 'short' | 'medium' | 'long' | 'overnight'
export interface RouteFilters {
  region?: '' | 'domestic' | 'international'
  country?: string
  duration?: DurationBand
}

export function filterRoutes(routes: FlightRoute[], filters: RouteFilters) {
  return routes.filter(r => {
    if (filters.region && (r.countryCode === 'KR') !== (filters.region === 'domestic')) return false
    if (filters.country && r.countryCode !== filters.country) return false
    const minutes = r.durationMinutes
    const band = minutes < 120 ? 'short' : minutes < 240 ? 'medium' : minutes < 480 ? 'long' : 'overnight'
    return !filters.duration || filters.duration === band
  })
}

export function recommendRoutes(routes: FlightRoute[], target: number, search = '') {
  const key = search.trim().toLowerCase()
  const rows = routes
    .filter(r => !key || [r.name, r.citySlug, r.countryName, r.arrivalAirport, r.origin,
      r.origin === 'GMP' ? '김포 서울' : '인천', r.arrivalAirportInfo?.name,
      r.originAirportInfo?.name, r.flightNumber].join(' ').toLowerCase().includes(key))
    .map(r => ({
      r,
      difference: r.durationMinutes - target,
      fits: Math.abs(r.durationMinutes - target) <= Math.max(r.matchMinimumMinutes ?? 15, target * (r.matchPercent ?? 10) / 100),
    }))
  const ranked: typeof rows = []
  const countries = new Set<string>(), cities = new Set<string>()
  while (rows.length) {
    rows.sort((a,b) => Math.abs(a.difference) - Math.abs(b.difference)
      || Number(countries.has(a.r.countryCode ?? '')) - Number(countries.has(b.r.countryCode ?? ''))
      || Number(cities.has(a.r.citySlug ?? '')) - Number(cities.has(b.r.citySlug ?? ''))
      || a.r.arrivalAirport.localeCompare(b.r.arrivalAirport))
    const row = rows.shift()!
    ranked.push(row)
    countries.add(row.r.countryCode ?? '')
    cities.add(row.r.citySlug ?? '')
  }
  return ranked
}
