// What the visitor's page should be doing, worked out from the checker's status.json.
// Pure functions only: no page, no clock, no network. Tested in web/tests/status.test.mjs.
const MINUTE = 60000
export const STALE = 3 * MINUTE, STAGGER = 30000, RATES = [15, 30, 60, 120]

export const initial = {
  phase: 'idle',        // idle, waiting, celebrating or asleep
  mood: 'wait',         // wait, tired or unhinged
  data: null,           // the newest status.json
  missing: false,       // the last download failed
  waitingSince: 0,
  celebrateAt: null,    // when this visitor gets the news
  celebrated: null,     // the "since" of the UP that was already celebrated
  sighs: 0,             // goes up by one for every new failed check
}

export const isFresh = (data, now) => !!data && ['UP', 'DOWN'].includes(data.status) && now - Date.parse(data.checkedAt) <= STALE

// Events: {type: 'start' | 'status' | 'missing' | 'tick', now, data, random}
export function reduce(state, event) {
  const { now } = event, next = { ...state }
  if (event.type === 'status') Object.assign(next, { data: event.data, missing: false })
  if (event.type === 'missing') next.missing = true
  if (event.type === 'start' && state.phase === 'idle') {
    next.phase = 'waiting'
    next.waitingSince = now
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
    if (state.phase === 'celebrating') next.waitingSince = now
    next.phase = 'waiting'
    next.celebrateAt = null
    const newCheck = event.type === 'status' && state.data && state.data.checkedAt !== next.data.checkedAt
    if (newCheck && next.data.stage && state.phase === 'waiting') next.sighs++
  }
  const waited = now - next.waitingSince
  next.mood = waited >= 120 * MINUTE ? 'unhinged' : waited >= 20 * MINUTE ? 'tired' : 'wait'
  return next
}

// Always Philippine time, like the checks
export function when(iso, now) {
  const date = new Date(iso), zone = { timeZone: 'Asia/Manila' }
  const day = d => d.toLocaleDateString('en-US', zone)
  const time = date.toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit' })
  return day(date) === day(new Date(now)) ? time : `${date.toLocaleDateString('en-US', { ...zone, month: 'short', day: 'numeric' })}, ${time}`
}

export function headline(state, now) {
  const { data, phase } = state
  if (!data) return state.missing ? 'The checker is asleep, so nobody knows.' : 'Asking the checker…'
  if (!isFresh(data, now)) return `The checker is asleep, so nobody knows. Last check: ${when(data.checkedAt, now)}.`
  if (data.status === 'DOWN') return `ISMIS is down since ${when(data.since, now)}.`
  return phase === 'waiting' ? 'Hold on. The cat heard something.' : `ISMIS is up since ${when(data.since, now)}. Go go go!`
}

export function length(from, to) {
  const minutes = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / MINUTE)), h = Math.floor(minutes / 60), d = Math.floor(h / 24)
  return d ? `${d} d ${h % 24} h` : h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

export const percent = part => part == null ? 'no data yet' : `${Math.floor(part * 1000) / 10}%`
