import assert from 'node:assert/strict'
import test from 'node:test'
import { TearGesture } from '../../client/src/tear.ts'

test('slow continuous stroke finishes at 92%', () => {
  const g = new TearGesture()
  assert.ok(g.start(0, 0, 320))
  for (let y = 1; y <= 290; y++) assert.equal(g.move(0, y, 320), false)
  assert.equal(g.count, 29)
  assert.equal(g.move(0, 294, 320), false)
  assert.equal(g.move(22, 295, 320), true)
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
  assert.equal(g.move(-22, 120, 128), true)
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
