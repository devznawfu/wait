// node --test web/tests/*.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, reduce, headline, when, length, percent } from '../public/status.mjs'

const T = Date.parse('2027-01-01T20:00:00+08:00'), MIN = 60000
const data = (status, at = T, more = {}) => ({ status, since: '2027-01-01T19:00:00+08:00', checkedAt: new Date(at).toISOString(), stage: status === 'DOWN' ? 'http' : null, ...more })
const run = (...events) => events.reduce(reduce, initial)
const got = (d, now = T, random = .5) => ({ type: 'status', data: d, now, random })
const start = { type: 'start', now: T }

test('nothing happens before START', () => {
  assert.equal(run(got(data('UP'))).phase, 'idle')
  assert.equal(run(got(data('UP')), { type: 'tick', now: T + 9e9 }).phase, 'idle')
})
test('already up at START celebrates at once', () => assert.equal(run(got(data('UP')), start).phase, 'celebrating'))
test('coming up later is staggered', () => {
  let s = run(got(data('DOWN')), start, got(data('UP', T + MIN), T + MIN))
  assert.equal(s.phase, 'waiting')
  assert.doesNotMatch(headline(s, T + MIN), /is up/)
  s = reduce(s, { type: 'tick', now: T + MIN + 14000 })
  assert.equal(s.phase, 'waiting')
  s = reduce(s, { type: 'tick', now: T + MIN + 15000 })
  assert.equal(s.phase, 'celebrating')
})
test('the delay stays within 0 to 30 seconds', () => {
  for (const r of [0, .999999]) {
    const s = run(got(data('DOWN')), start, got(data('UP'), T, r))
    assert.ok(reduce(s, { type: 'tick', now: T + 30000 }).phase === 'celebrating')
  }
})
test('going down during the delay cancels it', () => {
  const s = run(got(data('DOWN')), start, got(data('UP')), got(data('DOWN', T + 1000), T + 1000), { type: 'tick', now: T + 40000 })
  assert.equal(s.phase, 'waiting')
})
test('going down after celebrating restarts the wait', () => {
  const later = T + 3 * 60 * MIN
  const s = run(got(data('UP')), start, got(data('DOWN', later), later))
  assert.deepEqual([s.phase, s.mood], ['waiting', 'wait'])
})
test('a second UP is celebrated again', () => {
  const s = run(got(data('UP')), start, got(data('DOWN')), got(data('UP', T, { since: 'other' }), T, 0))
  assert.equal(s.phase, 'celebrating')
})
test('sighs once per new failed check', () => {
  const s = run(got(data('DOWN')), start, got(data('DOWN')), got(data('DOWN', T + MIN), T + MIN), got(data('DOWN', T + MIN), T + MIN))
  assert.equal(s.sighs, 1)
  assert.equal(reduce(s, got(data('DOWN', T + 2 * MIN, { stage: null }), T + 2 * MIN)).sighs, 1)
})
test('old, unknown or missing data is asleep, and it wakes up', () => {
  assert.equal(run(start).phase, 'asleep')
  assert.equal(run(got(data('UNKNOWN')), start).phase, 'asleep')
  const s = run(got(data('DOWN')), start, { type: 'tick', now: T + 3 * MIN + 1 })
  assert.equal(s.phase, 'asleep')
  assert.equal(reduce(s, got(data('DOWN', T + 4 * MIN), T + 4 * MIN)).phase, 'waiting')
})
test('the wait wears the cat down', () => {
  const at = m => run(got(data('DOWN')), start, got(data('DOWN', T + m * MIN), T + m * MIN)).mood
  assert.deepEqual([19, 20, 119, 120].map(at), ['wait', 'tired', 'tired', 'unhinged'])
})
test('a failed download keeps the last good data', () => {
  const s = run(got(data('DOWN')), { type: 'missing', now: T })
  assert.match(headline(s, T), /is down/)
  assert.match(headline(run({ type: 'missing', now: T }), T), /asleep/)
})
test('texts', () => {
  assert.match(headline(run(got(data('DOWN'))), T), /down since 7:00.PM/)
  assert.match(when('2026-12-31T09:05:00+08:00', T), /Dec 31, 9:05.AM/)
  assert.equal(length('2027-01-01T00:00:00Z', '2027-01-01T01:05:00Z'), '1 h 5 min')
  assert.equal(length('2027-01-01T00:00:00Z', '2027-01-03T01:05:00Z'), '2 d 1 h')
  assert.equal(percent(.99999), '99.9%')
  assert.equal(percent(0), '0%')
  assert.equal(percent(null), 'no data yet')
})
