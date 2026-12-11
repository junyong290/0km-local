const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict'),
  vm = require('vm')
const ts = require('../../client/node_modules/typescript')
const src = path.join(__dirname, '../../client/src')
function load(file) {
  const out = ts.transpileModule(fs.readFileSync(path.join(src, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const context = { exports: {} }
  vm.runInNewContext(out, context)
  return context.exports
}
const { greatCircle, flightMarker, validPoint } = load('routeGeometry.ts'),
  { instrument } = load('flightCues.ts')
const airports = {
  ICN: [37.4602, 126.4407],
  NRT: [35.7653, 140.3856],
  CDG: [49.0097, 2.5479],
  LAX: [33.9425, -118.4081],
  HNL: [21.3191, -157.9224],
}
const point = ([latitude, longitude]) => ({ latitude, longitude }),
  rows = []
for (const dest of ['NRT', 'CDG', 'LAX', 'HNL', 'ICN']) {
  const a = point(airports.ICN),
    b = point(airports[dest]),
    g = greatCircle(a, b)
  assert.ok(validPoint(a) && validPoint(b))
  const step = Math.max(...g.slice(1).map((p, i) => Math.abs(p.x - g[i].x)))
  assert.ok(step < 5)
  const m = flightMarker(g, 0.5),
    start = flightMarker(g, 0),
    end = flightMarker(g, 1)
  const lonEnd = (((end.x % 360) + 360) % 360) - 180
  assert.ok(Math.abs(lonEnd - b.longitude) < 1e-6 && Math.abs(90 - end.y - b.latitude) < 1e-6)
  assert.ok(Math.abs(start.x - 180 - a.longitude) < 1e-6 && start.y > 0)
  assert.ok(Number.isFinite(m.heading))
  if (dest === 'LAX' || dest === 'HNL') assert.ok(end.x > 360 && end.x - start.x < 140)
  rows.push({ dest, samples: g.length, maxLongitudeStep: step, midpoint: m, wrappedEnd: lonEnd })
}
assert.equal(validPoint({ latitude: null, longitude: 0 }), false)
assert.equal(instrument('DEPARTURE', 0, 23).speed, 0)
for (const sec of [0, 4, 10, 11.35, 12.49, 12.5])
  assert.equal(instrument('DEPARTURE', sec, 23).altitude, 23)
assert.ok(instrument('DEPARTURE', 12.6, 23).altitude > 23)
assert.equal(instrument('CRUISE', 0, 23).altitude, instrument('CRUISE', 63.87, 23).altitude)
assert.equal(instrument('LANDING', 8, 125).altitude, 125)
assert.equal(instrument('LANDING', 14, 125).speed, 0)
const gauges = ['DEPARTURE', 'CRUISE', 'LANDING'].map((p) => ({
  phase: p,
  examples: [0, 3.5, 7.75, 12.5, 18].map((s) => ({
    seconds: s,
    ...instrument(p, s, p === 'LANDING' ? 125 : 23),
  })),
}))
fs.writeFileSync(
  path.resolve(__dirname, '../evidence/v52/media/geometry-cues.json'),
  JSON.stringify(
    { computed: new Date().toISOString(), fixtureCoordinates: true, rows, gauges },
    null,
    2,
  ),
)
console.log('Five geodesic cases and source cue boundaries passed.')
