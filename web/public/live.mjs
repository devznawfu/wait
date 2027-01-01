// Downloads what the checker published, keeps the visitor's state and shows the text parts.
// It knows nothing about the 3D scene, so the status still shows where 3D does not work.
import { initial, reduce, isFresh, headline, when, length, percent, RATES } from './status.mjs'

const $ = id => document.getElementById(id)
export const dev = new URLSearchParams(location.search).has('dev')
const listeners = []
let state = initial, offset = 0, timer = 0, rows = []
const now = () => Date.now() + offset      // the server's clock, because visitors' clocks can be wrong

function send(event) {
  const before = state
  state = reduce(state, { now: now(), ...event })
  const text = dev ? 'Made-up data, for testing.' : headline(state, now())
  if ($('now').textContent !== text) $('now').textContent = text
  document.title = state.phase === 'celebrating' ? 'ISMIS IS UP!' : document.title === 'ISMIS IS UP!' ? 'Waiting for ISMIS' : document.title
  for (const f of listeners) f(state, before)
}
const get = path => fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r : Promise.reject(Error(r.status)))

async function poll() {
  clearTimeout(timer)
  const checked = state.data?.checkedAt
  try {
    const r = await get('data/status.json'), date = Date.parse(r.headers.get('date'))
    const data = await r.json()
    if (date) offset = date - Date.now()
    send({ type: 'status', data })
    if (data.checkedAt !== checked || !rows.length) rows = await (await get('data/log.json')).json()
    if ($('history').open) showHistory()
  } catch { send({ type: 'missing' }) }
  clearTimeout(timer)
  timer = setTimeout(poll, rate * 1000)
}

// ---- History window ----
let rate = 60
try { rate = RATES.find(r => r === +localStorage.getItem('wait.rate')) ?? 60 } catch {}
const row = (...cells) => {
  const tr = document.createElement('tr')
  for (const c of cells) tr.append(Object.assign(document.createElement('td'), { textContent: c }))
  return tr
}
function showHistory() {
  const d = state.data
  $('day').textContent = percent(d?.uptime.day)
  $('week').textContent = percent(d?.uptime.week)
  $('outages').replaceChildren(...(d?.outages ?? []).map(o => row(when(o.start, now()), o.end ? length(o.start, o.end) : isFresh(d, now()) ? 'still down' : 'unknown')))
  $('none').hidden = !!d?.outages.length
  $('none').textContent = d ? 'No outages seen yet. Suspicious.' : 'The checker has not written anything yet.'
}
$('rate').value = rate
$('rate').onchange = () => {
  rate = +$('rate').value
  try { localStorage.setItem('wait.rate', rate) } catch {}
  poll()
}
$('past').onclick = () => { showHistory(); $('history').showModal() }
$('history').onclick = e => { if (e.target === $('history')) $('history').close() }      // a click outside

export const live = {
  get state() { return state },
  get rows() { return rows },
  now,
  when: iso => when(iso, now()),
  isFresh: () => isFresh(state.data, now()),
  start: () => send({ type: 'start' }),
  listen: f => listeners.push(f),
}
if (dev) send({ type: 'tick' })
else {
  poll()
  setInterval(() => send({ type: 'tick' }), 1000)
}
