export interface AirportPoint {
  latitude: number
  longitude: number
  elevationFt?: number | null
  timeZone?: string | null
  iata?: string
}
export interface RouteAtlasData {
  routePath?: {
    kind: 'GREAT_CIRCLE' | 'PUBLISHED'
    sourceUrl?: string
    name?: string
    via?: AirportPoint[]
  }
  origin?: string
  arrivalAirport?: string
  originAirportInfo?: AirportPoint | null
  arrivalAirportInfo?: AirportPoint | null
}
const rad = Math.PI / 180
type Vector = [number, number, number]
function sphere(p: AirportPoint): Vector {
  const a = p.latitude * rad,
    b = p.longitude * rad
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]
}
function dot(a: Vector, b: Vector) {
  return a.reduce((n, x, i) => n + x * b[i], 0)
}
export function validPoint(a?: AirportPoint | null): a is AirportPoint {
  return (
    !!a &&
    Number.isFinite(a.latitude) &&
    Math.abs(a.latitude) <= 90 &&
    Number.isFinite(a.longitude) &&
    Math.abs(a.longitude) <= 180
  )
}
export function greatCircle(a: AirportPoint, b: AirportPoint) {
  const u = sphere(a),
    v = sphere(b),
    cosine = Math.min(1, Math.max(-1, dot(u, v))),
    angle = Math.acos(cosine)
  let tangent = v.map((v, i) => v - cosine * u[i]) as Vector
  if (Math.hypot(...tangent) < 1e-9) {
    const axis: Vector = Math.abs(u[2]) < 0.8 ? [0, 0, 1] : [0, 1, 0]
    tangent = axis.map((x, i) => x - dot(u, axis) * u[i]) as Vector
  }
  const len = Math.hypot(...tangent)
  let prev = a.longitude
  return Array.from({ length: 193 }, (_, i) => {
    const f = i / 192
    const p = u.map((x, k) => Math.cos(angle * f) * x + (Math.sin(angle * f) * tangent[k]) / len)
    let lon = i === 192 ? b.longitude : Math.atan2(p[1], p[0]) / rad
    while (lon - prev > 180) lon -= 360
    while (lon - prev < -180) lon += 360
    prev = lon
    return {
      x: lon + 180,
      y: 90 - (i === 192 ? b.latitude : Math.asin(Math.max(-1, Math.min(1, p[2]))) / rad),
    }
  })
}
type ChartPoint = {x:number; y:number; fraction?:number}
export function chartRoute(route?:RouteAtlasData | null) {
  const a=route?.originAirportInfo, b=route?.arrivalAirportInfo, path=route?.routePath
  if (!validPoint(a) || !validPoint(b)) return {points:[], published:false, km:null}
  const direct=()=>({points:greatCircle(a,b),published:false,
    km:6371*Math.acos(Math.min(1,Math.max(-1,dot(sphere(a),sphere(b)))))})
  const via=path?.via
  if (path?.kind!=='PUBLISHED' || !path.sourceUrl?.startsWith('https://') ||
      !via?.length || !via.every(validPoint)) return direct()
  // The published fixes cover the en-route portion only. Interpolate each connector
  // along a great circle, weighting progress by distance instead of waypoint count.
  const stops=[a,...via,b], points:ChartPoint[]=[]
  let distance=0
  for(let j=1;j<stops.length;j++){
    const start=stops[j-1], end=stops[j]
    const length=Math.acos(Math.min(1,Math.max(-1,dot(sphere(start),sphere(end)))))
    if(length<1e-8) continue
    const segment=greatCircle(start,end)
    const shift=points.length ? 360*Math.round((points[points.length-1].x-segment[0].x)/360) : 0
    const stride=length<.1 ? 16 : 1
    for(let k=points.length?stride:0;k<segment.length;k+=stride){
      points.push({x:segment[k].x+shift,y:segment[k].y,fraction:distance+length*k/(segment.length-1)})
    }
    distance+=length
  }
  if (!distance) return direct()
  points.forEach(p=>p.fraction=p.fraction!/distance)
  return {points,published:true,km:distance*6371}
}
export function flightMarker(points: ChartPoint[], fraction: number) {
  const t=Math.max(0,Math.min(1,fraction)), index=t*(points.length-1)
  let i=Math.min(points.length-2,Math.floor(index))
  if (points[0].fraction!==undefined) {
    let low=0,high=points.length-1
    while(high-low>1){
      const mid=(low+high)>>1
      if(points[mid].fraction!<=t) low=mid
      else high=mid
    }
    i=low
  }
  const
    a = points[i],
    b = points[i + 1],
    f = a.fraction===undefined ? index-i : (t-a.fraction)/(b.fraction!-a.fraction)
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    heading: Math.atan2(b.y - a.y, b.x - a.x) / rad,
  }
}
