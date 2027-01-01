import { describe, expect, it } from 'vitest'
import { headline, initial, length, moodOf, percent, reduce, screenOf, when, type Event, type State, type Status } from './status'

const T = Date.parse('2027-01-01T20:00:00+08:00'), MIN = 60000
const data = (status: Status['status'], at = T, more: Partial<Status> = {}): Status => ({
  status, since: '2027-01-01T19:00:00+08:00', checkedAt: new Date(at).toISOString(), stage: status === 'DOWN' ? 'http' : null,
  detail: null, responseMs: null, screenshotAt: null, uptime: { day: null, week: null }, outages: [], ...more,
})
const run = (...events: Event[]) => events.reduce(reduce, initial)
const got = (d: Status, now = T, random = 0.5): Event => ({ type: 'status', data: d, now, random })
const start: Event = { type: 'start', now: T }
const arrive = (now = T): Event => ({ type: 'arrive', now }), leave = (now: number): Event => ({ type: 'leave', now }), tick = (now: number): Event => ({ type: 'tick', now })

describe('the news', () => {
  it('does nothing before coming in', () => {
    expect(run(got(data('UP'))).phase).toBe('idle')
    expect(run(got(data('UP')), tick(T + 9e9)).phase).toBe('idle')
  })
  it('celebrates at once when already up', () => expect(run(got(data('UP')), start).phase).toBe('celebrating'))
  it('is staggered when it comes up later, and stays a secret until then', () => {
    let s = run(got(data('DOWN')), start, got(data('UP', T + MIN), T + MIN))
    expect(s.phase).toBe('waiting')
    expect(headline(s, T + MIN)).not.toMatch(/is up/)
    expect(screenOf(s, T + MIN)).toBe('buffering')
    expect(moodOf(s)).toBe('wait')
    s = reduce(s, tick(T + MIN + 14000))
    expect(s.phase).toBe('waiting')
    s = reduce(s, tick(T + MIN + 15000))
    expect(s.phase).toBe('celebrating')
    expect(screenOf(s, T + MIN + 15000)).toBe('up')
  })
  it('keeps the delay within 0 to 30 seconds', () => {
    for (const r of [0, 0.999999]) expect(reduce(run(got(data('DOWN')), start, got(data('UP'), T, r)), tick(T + 30000)).phase).toBe('celebrating')
  })
  it('cancels when it goes down during the delay', () => {
    expect(run(got(data('DOWN')), start, got(data('UP')), got(data('DOWN', T + 1000), T + 1000), tick(T + 40000)).phase).toBe('waiting')
  })
  it('celebrates a second UP again', () => {
    expect(run(got(data('UP')), start, got(data('DOWN')), got(data('UP', T, { since: 'other' }), T, 0)).phase).toBe('celebrating')
  })
  it('falls asleep with old, unknown or missing data, and wakes up', () => {
    expect(run(start).phase).toBe('asleep')
    expect(run(got(data('UNKNOWN')), start).phase).toBe('asleep')
    const s = run(got(data('DOWN')), start, tick(T + 3 * MIN + 1))
    expect(s.phase).toBe('asleep')
    expect(reduce(s, got(data('DOWN', T + 4 * MIN), T + 4 * MIN)).phase).toBe('waiting')
  })
  it('keeps the last good data when a download fails', () => {
    expect(headline(run(got(data('DOWN')), { type: 'missing', now: T }), T)).toMatch(/is down/)
    expect(headline(run({ type: 'missing', now: T }), T)).toMatch(/asleep/)
  })
})

describe('waiting', () => {
  const at = (m: number, s: State) => reduce(s, got(data('DOWN', T + m * MIN), T + m * MIN))
  it('wears the cat down at the old computer', () => {
    const s = run(got(data('DOWN')), start, arrive())
    expect([19, 20, 119, 120].map(m => at(m, s).mood)).toEqual(['wait', 'tired', 'tired', 'unhinged'])
  })
  it('only counts there, and adds up over visits', () => {
    expect(at(300, run(got(data('DOWN')), start)).mood).toBe('wait')
    const s = run(got(data('DOWN')), start, arrive(), leave(T + 15 * MIN), arrive(T + 200 * MIN))
    expect(at(204, s).mood).toBe('wait')
    expect(at(205, s).mood).toBe('tired')
  })
  it('starts over after a celebration', () => {
    const later = T + 180 * MIN, s = run(got(data('UP')), start, arrive(), got(data('DOWN', later), later))
    expect([s.phase, s.mood]).toEqual(['waiting', 'wait'])
  })
  it('sighs once per new failed check', () => {
    const s = run(got(data('DOWN')), start, got(data('DOWN')), got(data('DOWN', T + MIN), T + MIN), got(data('DOWN', T + MIN), T + MIN))
    expect(s.sighs).toBe(1)
    expect(reduce(s, got(data('DOWN', T + 2 * MIN, { stage: null }), T + 2 * MIN)).sighs).toBe(1)
  })
})

it('shows the right screen', () => {
  expect(screenOf(initial, T)).toBe('buffering')
  expect(screenOf(run({ type: 'missing', now: T }), T)).toBe('asleep')
  expect(screenOf(run(got(data('DOWN'))), T)).toBe('error')
  expect(screenOf(run(got(data('DOWN', T, { stage: null }))), T)).toBe('buffering')
  expect(screenOf(run(got(data('UP'))), T)).toBe('up')
  expect(screenOf(run(got(data('UP')), start), T + 4 * MIN)).not.toBe('error')
})
it('writes times', () => {
  expect(headline(run(got(data('DOWN'))), T)).toMatch(/down since 7:00.PM/)
  expect(when('2026-12-31T09:05:00+08:00', T)).toMatch(/Dec 31, 9:05.AM/)
  expect(length('2027-01-01T00:00:00Z', '2027-01-01T01:05:00Z')).toBe('1 h 5 min')
  expect(length('2027-01-01T00:00:00Z', '2027-01-03T01:05:00Z')).toBe('2 d 1 h')
  expect([percent(0.99999), percent(0), percent(null)]).toEqual(['99.9%', '0%', 'no data yet'])
})
