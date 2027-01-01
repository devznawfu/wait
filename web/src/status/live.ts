// Downloads what the checker published and keeps this visitor's state. It knows nothing about the 3D scene,
// so the status still shows where 3D does not work. Browsers never contact ISMIS themselves.
import { useSyncExternalStore } from 'react'
import { recall, remember } from '../store'
import { initial, isFresh, RATES, reduce, screenOf, type Event, type State, type Status } from './status'

export type Row = { time: string; status: string; stage: string; detail: string; dns_ms: string; tcp_ms: string; tls_ms: string; http_ms: string }
type Shot = { image: HTMLImageElement; takenAt: string }

export const dev = new URLSearchParams(location.search).has('dev')
let state: State = initial, rows: Row[] = [], shot: Shot | null = null, offset = 0, timer = 0
let rate = RATES.find(r => r === Number(recall('rate'))) ?? 60
const listeners = new Set<(now: State, before: State) => void>()

/** The server's clock, because visitors' clocks can be wrong */
export const now = () => Date.now() + offset
export const live = {
  get state() { return state }, get rows() { return rows }, get shot() { return shot }, get rate() { return rate },
  screen: () => screenOf(state, now()),
  /** The checker itself still runs, even if it has no opinion on ISMIS */
  checking: () => isFresh(state.data, now()) || (state.data?.status === 'UNKNOWN' && now() - Date.parse(state.data.checkedAt) < 180000),
}
export const listen = (f: (now: State, before: State) => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const tell = (before: State) => { for (const f of listeners) f(state, before) }

type Loose = Event extends infer E ? E extends Event ? Omit<E, 'now'> : never : never
export function send(event: Loose) {
  const before = state
  state = reduce(state, { now: now(), ...event } as Event)
  if (state.phase === 'celebrating') getPicture(state.data?.screenshotAt)
  tell(before)
}
/** Pick something small or something that only changes with new data */
export const useLive = <T,>(pick: () => T): T => useSyncExternalStore(listen, pick)

const get = (path: string) => fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r : Promise.reject(Error(String(r.status))))

async function poll() {
  clearTimeout(timer)
  const checked = state.data?.checkedAt
  try {
    const r = await get('/data/status.json'), date = Date.parse(r.headers.get('date') ?? ''), data: Status = await r.json()
    if (date) offset = date - Date.now()
    send({ type: 'status', data })
    if (data.checkedAt !== checked || !rows.length) addRows(await (await get('/data/log.json')).json())
  } catch { send({ type: 'missing' }) }
  clearTimeout(timer)
  timer = window.setTimeout(poll, rate * 1000)
}
function addRows(news: Row[]) {
  const last = rows.at(-1)?.time ?? '', fresh = news.filter(r => r.time > last)
  if (!fresh.length) return
  rows = [...rows, ...fresh].slice(-200)
  tell(state)
}

// The checker's picture of ISMIS, downloaded only while it is up
let asked = ''
function getPicture(takenAt: string | null | undefined) {
  if (!takenAt || takenAt === asked || dev) return
  asked = takenAt
  const image = new Image()
  image.onload = () => { if (asked === takenAt) { shot = { image, takenAt }; tell(state) } }
  image.onerror = () => { if (asked === takenAt) asked = '' }
  image.src = '/data/screen.jpg?t=' + encodeURIComponent(takenAt)
}

export function setRate(seconds: number) {
  rate = seconds
  remember('rate', String(seconds))
  if (!dev) poll()
}

let running = false
export function startLive() {
  if (running) return
  running = true
  if (dev) { pretend('wait'); return }
  poll()
  setInterval(() => send({ type: 'tick' }), 1000)
}

// ---- ?dev: made-up data, to jump to any state ----
export const pretends = { wait: 'Waiting', tired: '20 minutes in', unhinged: '2 hours in', failed: 'Still down', up: 'ISMIS is up!', asleep: 'Checker asleep' }
let made = 0
export function pretend(what: keyof typeof pretends) {
  const before = state, at = now(), iso = (ms: number) => new Date(ms).toISOString(), up = what === 'up'
  const data: Status = {
    status: up ? 'UP' : 'DOWN', since: iso(at - 3600e3), checkedAt: iso(what === 'asleep' ? at - 600e3 : at + ++made),
    stage: what === 'failed' || what === 'unhinged' ? 'http' : null, detail: up ? 'HTTP 200' : 'HTTP 503', responseMs: 400, screenshotAt: null,
    uptime: { day: 0.913, week: 0.974 }, outages: [{ start: iso(at - 3600e3), end: up ? iso(at) : null }, { start: iso(at - 90000e3), end: iso(at - 86000e3) }],
  }
  const waited = { wait: 0, tired: 21, unhinged: 121 }[what as string]
  if (waited !== undefined) state = { ...state, waited: waited * 60000, waitingSince: state.waitingSince === null ? null : at }
  state = reduce(state, { type: 'status', now: at, data, random: 0 })
  const n = (k: number) => String(k + Math.floor(Math.random() * k))
  rows = [...rows, {
    time: iso(at + 8 * 3600e3).slice(0, 19).replace('T', ' '), status: data.status, stage: data.stage ?? '', detail: data.detail!,
    dns_ms: n(6), tcp_ms: n(18), tls_ms: n(40), http_ms: n(400),
  }].slice(-200)
  tell(before)
}
