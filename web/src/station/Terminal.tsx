import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { calm } from '../store'
import { dev, live, now, useLive, type Row } from '../status/live'
import { when } from '../status/status'
import { closeTerminal, leaveTerminal, onScreen, openTerminal, screenBox, useTerminal } from './popup'

/** The real check log, or the checker's picture of ISMIS while it is up. It grows out of the old computer. */
export function Terminal() {
  const { open } = useTerminal(), up = useLive(live.screen) === 'up', [log, setLog] = useState(false), web = up && !log
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (!open) setLog(false) }, [open])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTerminal() }
    const away = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) openTerminal(true)
      else if (!onScreen(e.clientX, e.clientY) && !(e.target as Element).closest('[data-terminal]')) closeTerminal()
    }
    addEventListener('keydown', key); addEventListener('pointerdown', away)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away) }
  }, [open])
  // Stay above the old computer while the camera moves
  useLayoutEffect(() => {
    let frame = 0
    const place = () => {
      const el = box.current
      if (el) {
        const w = el.offsetWidth, h = el.offsetHeight, x = (screenBox.left + screenBox.right) / 2, y = (screenBox.top + screenBox.bottom) / 2
        const left = Math.max(12, Math.min(innerWidth - w - 12, innerWidth > 700 ? screenBox.left - 60 : x - w / 2)), top = Math.max(12, Math.min(innerHeight - h - 12, screenBox.top - h - 14))
        Object.assign(el.style, { left: `${left}px`, top: `${top}px`, transformOrigin: `${x - left}px ${y - top}px` })
      }
      if (open) frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [open])

  return <section ref={box} id="terminal" aria-label={web ? 'Picture of the ISMIS website' : 'ISMIS check log'} inert={!open}
    className={`terminal ${open ? 'open' : ''} ${web ? 'web' : ''}`}
    onPointerEnter={e => { if (e.pointerType === 'mouse') openTerminal(false) }} onPointerLeave={e => { if (e.pointerType === 'mouse') leaveTerminal() }}>
    <header>
      <i className="bg-[#d9654b]" /><i className="bg-[#e0b13f]" /><i className="bg-[#4fa968]" />
      <span>{web ? 'ismis.usc.edu.ph (picture)' : 'checker@wait:~$ tail -f ismis_audit.csv'}</span>
      {up && <button onClick={() => setLog(!log)}>{web ? 'Check log' : 'Preview'}</button>}
      <button onClick={closeTerminal}>Close</button>
    </header>
    {web ? <Preview /> : <Log open={open} />}
  </section>
}

function Log({ open }: { open: boolean }) {
  const rows = useLive(() => live.rows), stopped = useLive(() => !live.checking()), list = useRef<HTMLDivElement>(null), atEnd = useRef(true)
  const first = useRef(rows.at(-1)?.time ?? '')
  useLayoutEffect(() => { const el = list.current!; if (atEnd.current || open) el.scrollTop = el.scrollHeight }, [open])
  useLayoutEffect(() => { const el = list.current!; if (atEnd.current) el.scrollTop = el.scrollHeight }, [rows, stopped])
  return <>
    <div ref={list} className="log" tabIndex={0} role="log" aria-live="off" aria-label="Checks, newest last"
      onScroll={e => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }}>
      {rows.map(r => <Line key={r.time} row={r} fresh={!calm && r.time > first.current} />)}
      {!rows.length ? <div>No checks to show yet.</div> : stopped && <div>The checker stopped. Nothing new since then.</div>}
    </div>
    <p className="foot">{dev ? 'Made-up checks, for testing.' : 'Real checks, Philippine time. One per minute.'}</p>
  </>
}
function Line({ row, fresh }: { row: Row; fresh: boolean }) {
  const ms = (['dns', 'tcp', 'tls', 'http'] as const).filter(k => (row[`${k}_ms`] ?? '') !== '').map(k => `${k} ${row[`${k}_ms`]}`).join('  ')
  return <div className={`${row.status} ${fresh ? 'fresh' : ''}`}>
    {row.time}{'  '}<b>{row.status.padEnd(7)}</b>{`  ${row.stage ? `[${row.stage}] ` : ''}${row.detail}${ms && `  ${ms} ms`}`}
  </div>
}

function Preview() {
  const shot = useLive(() => live.shot), old = useLive(() => !!live.shot && now() - Date.parse(live.shot.takenAt) > 180000)
  return <>
    <figure className="grid min-h-0 place-content-center bg-[#e9ede9] text-center text-[#3c5147]">
      {shot ? <img src={shot.image.src} alt="Picture of the public ISMIS page" className="h-full min-h-0 w-full object-contain" />
        : <figcaption><b className="text-xl">{dev ? 'The real ISMIS page shows up here' : 'No picture yet'}</b><br />The checker takes one every minute</figcaption>}
    </figure>
    <p className="foot">
      <span>{shot ? `Picture from ${when(shot.takenAt, now())}${old ? ', so it is old' : ''}` : 'No picture yet'}</span>
      <a href="https://ismis.usc.edu.ph/" target="_blank" rel="noopener">Open ISMIS</a>
    </p>
  </>
}
