import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {filterRoutes,recommendRoutes} from '../client/src/components/destinations.ts'
import {chartRoute,flightMarker} from '../client/src/routeGeometry.ts'

const read=name=>JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8').replace(/^\uFEFF/,''))
const airports=read('route-geography').airports
const all=read('routes')
const day='2026-12-08'
const routes=all.filter(r=>r.validFrom<=day && day<=r.validUntil).map(r=>({
  ...r,originAirportInfo:airports[r.origin],arrivalAirportInfo:airports[r.arrivalAirport],
  countryCode:airports[r.arrivalAirport].countryCode
}))
assert.equal(routes.length,38)
assert.equal(new Set(routes.map(r=>r.origin+r.arrivalAirport)).size,routes.length)
assert.deepEqual(filterRoutes(routes,{region:'domestic'}).map(r=>r.arrivalAirport).sort(),['CJU','PUS','USN'])
assert.equal(filterRoutes(routes,{region:'international'}).length,35)
assert.equal(filterRoutes(routes,{country:'KR',duration:'medium'}).length,0)
assert.equal(recommendRoutes(routes,30).some(x=>x.fits),false)
assert.equal(recommendRoutes(routes,30)[0].difference,30)
assert.equal(recommendRoutes(routes,75,'김포')[0].r.arrivalAirport,'CJU')
assert.equal(recommendRoutes(routes,90,'도쿄').length,2)
for(const r of routes) {
  assert.equal(r.origin,r.countryCode==='KR'?'GMP':'ICN')
  const samples=r.samples || [r]
  assert.equal(samples.length,r.sampleCount??1)
  assert.equal(new Set(samples.map(x=>x.flightNumber)).size,samples.length)
  const mean=samples.reduce((n,x)=>n+Date.parse(x.scheduledArrivalLocal)-Date.parse(x.scheduledDepartureLocal),0)/samples.length
  assert.equal(mean,r.representativeDurationSeconds*1000)
  assert.equal(r.durationMinutes,Math.ceil(mean/60000))
  const chart=chartRoute(r)
  assert.equal(chart.published,r.arrivalAirport==='CJU')
  const start=flightMarker(chart.points,0), end=flightMarker(chart.points,1)
  assert.ok(Math.abs(start.y-(90-r.originAirportInfo.latitude))<1e-7)
  assert.ok(Math.abs(end.y-(90-r.arrivalAirportInfo.latitude))<1e-7)
  for(let i=0;i<=100;i++) assert.ok(Number.isFinite(flightMarker(chart.points,i/100).heading))
}
const jeju=routes.find(r=>r.arrivalAirport==='CJU')
assert.equal(jeju.durationMinutes,75)
assert.equal(jeju.sampleCount,8)
const points=chartRoute(jeju).points
assert.equal(points.length,121)
assert.ok(points.slice(1).every((p,i)=>p.fraction>points[i].fraction))
assert.ok(points[12].fraction>points[24].fraction-points[12].fraction)
assert.deepEqual(flightMarker(points,0.37),flightMarker(chartRoute(JSON.parse(JSON.stringify(jeju))).points,0.37))
assert.equal(chartRoute({...jeju,routePath:{...jeju.routePath,via:[{latitude:91,longitude:0}]}}).published,false)
console.log(JSON.stringify({day,active:routes.length,domestic:3,international:35,jejuMinutes:75,jejuSample:8,jejuPath:jeju.routePath.name,
  recommendations:[30,60,90,120,180,240].map(goal=>{const {r,difference,fits}=recommendRoutes(routes,goal)[0];return {goal,route:r.origin+'-'+r.arrivalAirport,difference,fits}})},null,2))
