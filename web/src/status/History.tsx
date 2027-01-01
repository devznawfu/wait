import { useEffect, useRef } from 'react'
import { live, now, setRate, useLive } from './live'
import { isFresh, length, percent, RATES, when } from './status'

export function History({ open, close }: { open: boolean; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), data = useLive(() => live.state.data), fresh = useLive(() => isFresh(live.state.data, now())), rate = useLive(() => live.rate)
  useEffect(() => { if (open) box.current!.showModal(); else box.current!.close() }, [open])
  return <dialog ref={box} aria-labelledby="past" onClose={close} onClick={e => { if (e.target === e.currentTarget) close() }}
    className="m-auto max-h-[calc(100dvh-24px)] w-[min(440px,calc(100vw-24px))] flex-col rounded-2xl border-3 border-ink bg-paper px-5 py-4.5 shadow-[0_10px_0_var(--color-ink)] backdrop:bg-ink/50 open:flex">
    <h2 id="past" className="mb-3 font-loud text-2xl">How ISMIS has been</h2>
    <dl className="flex gap-2.5">
      {([['Up, last 24 hours', data?.uptime.day], ['Up, last 7 days', data?.uptime.week]] as const).map(([name, part]) =>
        <div key={name} className="flex-1 rounded-xl border-2 border-ink bg-white px-3 py-2"><dt className="text-sm">{name}</dt><dd className="text-2xl font-extrabold">{percent(part)}</dd></div>)}
    </dl>
    <h3 className="mt-3.5 mb-1 font-extrabold">Outages</h3>
    <div className="max-h-55 min-h-15 overflow-auto" tabIndex={0} role="region" aria-label="Outages, newest first">
      {!data ? <p>The checker has not written anything yet.</p> : !data.outages.length ? <p>No outages seen yet. Suspicious.</p> :
        <table className="w-full"><tbody>{data.outages.map(o => <tr key={o.start} className="border-t border-[#d9c9a3]">
          <td className="py-1.5">{when(o.start, now())}</td><td className="text-right">{o.end ? length(o.start, o.end) : fresh ? 'still down' : 'unknown'}</td>
        </tr>)}</tbody></table>}
    </div>
    <p className="mt-1 text-sm">Philippine time. Uptime is the share of our checks that worked, while the checker was running.</p>
    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
      <label>Update this page every{' '}
        <select value={rate} onChange={e => setRate(Number(e.target.value))} className="min-h-11 rounded-lg border-2 border-ink bg-white px-1">
          {RATES.map(r => <option key={r} value={r}>{r < 60 ? `${r} seconds` : r === 60 ? 'minute' : `${r / 60} minutes`}</option>)}
        </select>
      </label>
      <button className="btn" onClick={close}>Close</button>
    </div>
  </dialog>
}
