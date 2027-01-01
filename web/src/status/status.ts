// What the checker's status.json means for this visitor. Pure functions only: no page, no clock, no network.
import type { Mood } from '../world/world'

const MINUTE = 60000
export const STALE = 3 * MINUTE, STAGGER = 30000, RATES = [15, 30, 60, 120]

/** status.json. Written by checker/checker.py: change both together. */
export type Status = {
  status: 'UP' | 'DOWN' | 'UNKNOWN'
  since: string
  checkedAt: string
  stage: string | null
  detail: string | null
  responseMs: number | null
  screenshotAt: string | null
  uptime: { day: number | null; week: number | null }
  outages: { start: string; end: string | null }[]
}
export type State = {
  /** idle: not in the room yet */
  phase: 'idle' | 'waiting' | 'celebrating' | 'asleep'
  mood: 'wait' | 'tired' | 'unhinged'
  data: Status | null
  /** the last download failed */
  missing: boolean
  /** Waiting only counts at the old computer: time already waited there, and since when it is there now */
  waited: number
  waitingSince: number | null
  /** when this visitor gets the news */
  celebrateAt: number | null
  /** the `since` of the UP that was already celebrated */
  celebrated: string | null
  /** goes up by one for every new failed check */
  sighs: number
}
export type Event = { now: number; random?: number } & (
  { type: 'start' | 'missing' | 'tick' | 'arrive' | 'leave' } | { type: 'status'; data: Status })

export const initial: State = {
  phase: 'idle', mood: 'wait', data: null, missing: false, waited: 0, waitingSince: null, celebrateAt: null, celebrated: null, sighs: 0,
}

export const isFresh = (data: Status | null, now: number): data is Status & { status: 'UP' | 'DOWN' } =>
  !!data && ['UP', 'DOWN'].includes(data.status) && now - Date.parse(data.checkedAt) <= STALE

export function reduce(state: State, event: Event): State {
  const { now } = event, next = { ...state }
  if (event.type === 'status') Object.assign(next, { data: event.data, missing: false })
  if (event.type === 'missing') next.missing = true
  if (event.type === 'arrive') next.waitingSince ??= now
  if (event.type === 'leave' && next.waitingSince !== null) {
    next.waited += now - next.waitingSince
    next.waitingSince = null
  }
  if (event.type === 'start' && state.phase === 'idle') {
    next.phase = 'waiting'
    // Already up when they arrive: no crowd to spread out, so tell them at once
    if (isFresh(next.data, now) && next.data.status === 'UP') next.celebrateAt = now
  }
  if (next.phase === 'idle') return next

  if (!isFresh(next.data, now)) {
    next.phase = 'asleep'
    next.celebrateAt = null
  } else if (next.data.status === 'UP') {
    if (next.celebrated === next.data.since) next.phase = 'celebrating'
    else {
      // Everyone hears it at a different moment, so they do not all open ISMIS at once
      next.celebrateAt ??= now + (event.random ?? Math.random()) * STAGGER
      if (now >= next.celebrateAt) Object.assign(next, { phase: 'celebrating', celebrated: next.data.since, celebrateAt: null })
      else next.phase = 'waiting'
    }
  } else {
    if (state.phase === 'celebrating') {
      next.waited = 0
      if (next.waitingSince !== null) next.waitingSince = now
    }
    next.phase = 'waiting'
    next.celebrateAt = null
    const newCheck = event.type === 'status' && state.data && state.data.checkedAt !== next.data.checkedAt
    if (newCheck && next.data.stage && state.phase === 'waiting') next.sighs++
  }
  const waited = next.waited + (next.waitingSince === null ? 0 : now - next.waitingSince)
  next.mood = waited >= 120 * MINUTE ? 'unhinged' : waited >= 20 * MINUTE ? 'tired' : 'wait'
  return next
}

export const moodOf = (s: State): Mood => s.phase === 'celebrating' ? 'up' : s.phase === 'asleep' ? 'asleep' : s.mood

export type Screen = 'buffering' | 'error' | 'asleep' | 'up'
/** What the old computer and the TV show. An UP that this visitor has not heard of yet stays a secret. */
export function screenOf(s: State, now: number): Screen {
  if (s.phase === 'celebrating') return 'up'
  if (!s.data && !s.missing) return 'buffering'
  if (!isFresh(s.data, now)) return 'asleep'
  if (s.data.status === 'DOWN') return s.data.stage ? 'error' : 'buffering'
  return s.phase === 'idle' ? 'up' : 'buffering'
}

// Always Philippine time, like the checks
export function when(iso: string, now: number): string {
  const date = new Date(iso), zone = { timeZone: 'Asia/Manila' }
  const day = (d: Date) => d.toLocaleDateString('en-US', zone)
  const time = date.toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit' })
  return day(date) === day(new Date(now)) ? time : `${date.toLocaleDateString('en-US', { ...zone, month: 'short', day: 'numeric' })}, ${time}`
}

export function headline(state: State, now: number): string {
  const { data, phase } = state
  if (!data) return state.missing ? 'The checker is asleep, so nobody knows.' : 'Asking the checker…'
  if (!isFresh(data, now)) return `The checker is asleep, so nobody knows. Last check: ${when(data.checkedAt, now)}.`
  if (data.status === 'DOWN') return `ISMIS is down since ${when(data.since, now)}.`
  return phase === 'waiting' ? 'Hold on. The cat heard something.' : `ISMIS is up since ${when(data.since, now)}. Go go go!`
}

export function length(from: string, to: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / MINUTE)), h = Math.floor(minutes / 60), d = Math.floor(h / 24)
  return d ? `${d} d ${h % 24} h` : h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

export const percent = (part: number | null | undefined) => part == null ? 'no data yet' : `${Math.floor(part * 1000) / 10}%`
