import assert from 'node:assert/strict'
import test from 'node:test'
import { Perforations, TearGesture } from '../../client/src/tear.ts'

test('slow continuous stroke finishes at 96%', () => {
  const g = new TearGesture()
  assert.ok(g.start(0, 0, 320))
  for (let y = 1; y <= 290; y++) assert.equal(g.move(0, y, 320), false)
  assert.equal(g.count, 29)
  assert.equal(g.move(0, 307, 320), false)
  assert.equal(g.move(22, 308, 320), true)
  g.stop()
  assert.equal(g.move(0, 320, 320), false)
})

test('a fast continuous stroke interpolates covered segments', () => {
  const g = new TearGesture()
  assert.ok(g.start(0, 0, 320))
  assert.equal(g.move(0, 320, 320), true)
  assert.equal(g.count, 32)
})

test('endpoint-only clicks and skipping unfinished checkpoints after lifting fail', () => {
  const g = new TearGesture()
  assert.equal(g.start(0, 320, 320), false)
  assert.equal(g.move(0, 320, 320), false)
  assert.ok(g.start(0, 0, 320))
  assert.equal(g.move(0, 280, 320), false)
  g.stop()
  assert.equal(g.start(0, 320, 320), false)
  assert.equal(g.count, 28)
})

test('backtracking and an out-of-corridor hop cannot add segments', () => {
  const g = new TearGesture()
  assert.ok(g.start(0, 0, 320))
  assert.equal(g.move(0, 150, 320), false)
  for (const y of [90, 150, 90, 150]) assert.equal(g.move(0, y, 320), false)
  assert.equal(g.count, 15)
  assert.equal(g.move(100, 150, 320), false)
  assert.equal(g.move(100, 320, 320), false)
  assert.equal(g.start(0, 240, 320), false)
  assert.equal(g.count, 15)
  assert.ok(g.start(0, 150, 320))
  assert.ok(g.move(0, 320, 320))
})

test('a short projected ticket can finish inside the full 44px target', () => {
  const g = new TearGesture()
  assert.ok(g.start(0, 0, 128))
  assert.equal(g.move(0, 116, 128), false)
  assert.equal(g.count, 29)
  assert.equal(g.move(0, 116, 128), false)
  g.stop()
  assert.ok(g.start(0, 116, 128))
  assert.equal(g.move(-22, 123, 128), true)
})

test('an invalid projection never starts a gesture', () => {
  for (const len of [0, -30, NaN, Infinity]) {
    const g = new TearGesture()
    assert.equal(g.start(0, 0, len), false)
  }
})

test('overshoot, cancellation and resuming from behind after resize', () => {
  const g = new TearGesture()
  g.start(0, 0, 200)
  g.move(12, 100, 200)
  g.stop()
  assert.equal(g.move(0, 230, 200), false)
  assert.ok(g.start(-32, 45, 160))
  assert.ok(g.move(31, 280, 160))
})

test('paper only responds to newly exposed fibres, never catches up on a pause', () => {
  const p = new Perforations()
  p.start(0, 0)
  assert.equal(p.advance(0, 100), undefined)
  assert.equal(p.advance(.005, 120), undefined)
  const slow = p.advance(.035, 250)
  assert.ok(slow.accent)
  assert.equal(p.advance(.04, 255), undefined)
  assert.equal(p.advance(.035, 800), undefined)
  assert.equal(p.advance(.01, 900), undefined)
  p.start(.035, 1100)
  assert.equal(p.advance(.035, 1200), undefined)
  assert.equal(p.advance(.052, 1300).accent, false)
  const fast = p.advance(.96, 1320)
  assert.ok(fast.accent && fast.speed > slow.speed && fast.speed <= 1)
  assert.equal(p.advance(.96, 1900), undefined)
})

test('pointer bursts are bounded and never schedule an audio queue', () => {
  const p = new Perforations()
  p.start(0, 0)
  const events = []
  for (let ms=0; ms<=200; ms++) if (p.advance(ms/200, ms)) events.push(ms)
  assert.ok(events.length > 1 && events.length <= 13)
  assert.equal(p.advance(NaN, 500), undefined)
  assert.equal(p.advance(0, 600), undefined)
})
