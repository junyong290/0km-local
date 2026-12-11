import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {recommendRoutes} from '../client/src/components/destinations.ts'

const origin = process.env.ZERO_ROUTE_TEST_ORIGIN ?? 'http://127.0.0.1:18385'
if (!['http://127.0.0.1:18385','http://127.0.0.1:18387','http://127.0.0.1:18389'].includes(origin)) throw Error('Local test API required')
async function api(path) {
  const response = await fetch(origin+'/api/v1'+path)
  assert.equal(response.status,200,path)
  return response.json()
}
const routes=await api('/routes'), opposite=await api('/routes?origin=CDG')
const source=JSON.parse(readFileSync(new URL('../data/routes.json',import.meta.url)))
const checked=routes.map(r=>{
  const raw=source.find(s=>s.flightNumber===r.flightNumber)
  assert.ok(raw)
  assert.equal(r.routeDurationMs,Date.parse(raw.scheduledArrivalLocal)-Date.parse(raw.scheduledDepartureLocal))
  assert.equal(r.routeDurationMs,raw.representativeDurationSeconds*1000)
  assert.equal(r.originAirportInfo.iata,r.origin)
  assert.equal(r.origin,r.countryCode==='KR'?'GMP':'ICN')
  assert.equal(r.arrivalAirportInfo.iata,r.arrivalAirport)
  assert.ok(Number.isFinite(r.arrivalAirportInfo.elevationFt))
  assert.ok(r.arrivalAirportInfo.city.geonamesId>0)
  return [r.flightNumber,r.arrivalAirport,r.durationMinutes,r.countryCode]
})
assert.equal(new Set(routes.map(r=>r.arrivalAirport)).size,routes.length)
const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10)
assert.equal(routes.length,source.filter(r=>r.validFrom<=today && today<=r.validUntil).length)
for (const code of ['GMP','ICN']) {
  const filtered=await api('/routes?origin='+code)
  assert.deepEqual(filtered.map(r=>r.id),routes.filter(r=>r.origin===code).map(r=>r.id))
}
const jeju=routes.find(r=>r.arrivalAirport==='CJU')
assert.equal(jeju.origin,'GMP')
assert.equal(jeju.routePath.kind,'PUBLISHED')
assert.equal(jeju.routeDurationMs,4500000)
assert.equal(jeju.sampleCount,8)
assert.deepEqual(opposite,[])
const tokyo=routes.filter(r=>r.citySlug==='tokyo')
assert.deepEqual(tokyo.map(r=>r.arrivalAirport).sort(),['HND','NRT'])
assert.equal(tokyo[0].arrivalCityId,tokyo[1].arrivalCityId)
assert.notEqual(tokyo[0].destinationId,tokyo[1].destinationId)
const nrt=tokyo.find(r=>r.arrivalAirport==='NRT')
assert.deepEqual(await api('/destinations/'+nrt.destinationId+'/spaces'),[])
assert.ok((await api('/destinations/'+routes.find(r=>r.arrivalAirport==='CDG').destinationId+'/spaces')).length>0)
const ranked=recommendRoutes(routes,90)
assert.equal(ranked[0].r.arrivalAirport,'FUK')
assert.equal(ranked[0].difference,-5)
assert.ok(ranked.every((r,i)=>i===0||Math.abs(r.difference)>=Math.abs(ranked[i-1].difference)))
assert.equal(recommendRoutes(routes,25).filter(x=>x.fits).length,0)
const combined=recommendRoutes(routes,90+25)
assert.ok(combined[0].difference===0)
assert.equal(recommendRoutes(routes,90,'도쿄').length,2)
const boundary=r=>recommendRoutes([r],100)[0].fits
assert.ok(boundary({...nrt,durationMinutes:115}))
assert.equal(boundary({...nrt,durationMinutes:116}),false)
assert.equal(boundary({...nrt,durationMinutes:115,matchMinimumMinutes:5,matchPercent:1}),false)
const tie=recommendRoutes([
  {...nrt,arrivalAirport:'AAA',countryCode:'AA',citySlug:'a',durationMinutes:100},
  {...nrt,arrivalAirport:'AAB',countryCode:'AA',citySlug:'a',durationMinutes:100},
  {...nrt,arrivalAirport:'BBB',countryCode:'BB',citySlug:'b',durationMinutes:100},
],100)
assert.deepEqual(tie.map(x=>x.r.arrivalAirport),['AAA','BBB','AAB'])
const night=routes.find(r=>r.arrivalAirport==='CRK'),west=routes.find(r=>r.arrivalAirport==='LAX')
assert.equal(night.scheduledArrivalLocal.slice(0,10),'2026-12-04')
assert.equal(night.durationMinutes,235)
assert.equal(west.durationMinutes,670)
console.log(JSON.stringify({checkedAt:new Date().toISOString(),origin,checked,reverseOriginCount:opposite.length,
  tokyoAirportCount:tokyo.length,tokyoSpaces:0,shortStudyMatches:0,goal90:ranked.slice(0,3).map(x=>[x.r.arrivalAirport,x.difference]),goalWithExplicitBreak115:combined[0].r.arrivalAirport,
  nextDay:night.scheduledArrivalLocal,westArrival:west.scheduledArrivalLocal,configurableThresholdBoundary:true,equalDistanceCountryDiversity:true,pass:true},null,2))
