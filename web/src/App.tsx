import { Canvas } from '@react-three/fiber'
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { firstFur, models } from './cat/looks'
import { Scene } from './Scene'
import { dispatch, ME, recall, remember, useWorld } from './store'
import { lines } from './world/lines'
import { laboratory as room } from './world/rooms'
import type { Look } from './world/world'

const can3d = (() => { try { return !!document.createElement('canvas').getContext('webgl2') } catch { return false } })()

const touch = matchMedia('(pointer: coarse)').matches

// The old page remembers 'Him' or 'Her' under the same name
function lastLook(): Look {
  const model = recall('cat') === 'Her' ? 'her' : 'him', fur = recall('fur') ?? ''
  return { model, fur: Object.hasOwn(models[model].furs, fur) ? fur : firstFur(model) }
}

export function App() {
  const [look, setLook] = useState(lastLook), [inside, setInside] = useState(false), [ready, setReady] = useState(false)
  useEffect(() => { dispatch({ type: 'enter', id: ME, look, room: room.id }) }, [])
  useEffect(() => { dispatch({ type: 'dress', id: ME, look }) }, [look])
  useKeys(inside)
  const pick = (next: Look) => { setLook(next); remember('cat', models[next.model].label); remember('fur', next.fur) }

  if (!can3d) return <Sorry text="This browser cannot show 3D." />
  return <Guard>
    <div className="fixed inset-0 touch-none" aria-hidden>
      <Canvas flat gl={{ stencil: true, antialias: true }} dpr={[1, 2]} camera={{ fov: 28, near: 0.1, far: 40 }}>
        <Suspense fallback={null}><Scene inside={inside} /><Ready done={() => setReady(true)} /></Suspense>
      </Canvas>
    </div>
    <div id="bubbles" role="log" aria-label="What cats say" className="pointer-events-none fixed inset-0 overflow-hidden" />
    <header className="pointer-events-none fixed left-3 top-3 max-w-[calc(100%-24px)] rounded-xl bg-wall/85 px-3 py-2">
      <h1 className="font-loud text-[clamp(24px,4.5vw,38px)] leading-none short:text-xl">{room.name}</h1>
      <p className="mt-1 short:text-sm" role="status">{!ready ? 'Opening the door…' : inside ? <Doing /> : 'Who are you today?'}</p>
    </header>
    <footer className="pointer-events-none fixed inset-x-0 bottom-3 grid justify-items-center gap-2.5 px-3 *:pointer-events-auto short:bottom-1.5 short:gap-1.5">
      {inside ? <Bar /> : <Wardrobe look={look} pick={pick} ready={ready} enter={() => setInside(true)} />}
      <p className="rounded-lg bg-wall/85 px-3 py-0.5 text-center text-sm text-balance">
        Unofficial student project, not run by USC. Still being built: <a className="font-extrabold underline underline-offset-3" href="/">check ISMIS here</a>.
      </p>
    </footer>
  </Guard>
}

function Ready({ done }: { done: () => void }) {
  useEffect(done, [])
  return null
}

function Doing() {
  const doing = useWorld(w => { const c = w.cats[ME]; return c?.doing === 'use' ? c.spot : null })
  const spot = room.spots.find(s => s.id === doing)
  return <>{!spot ? touch ? 'Tap the floor to walk.' : 'Click the floor to walk, or use the arrow keys.' : spot.kind === 'computer' ? 'Looking very busy.' : 'Staring at a computer that is not on.'}</>
}

function Wardrobe({ look, pick, ready, enter }: { look: Look; pick: (l: Look) => void; ready: boolean; enter: () => void }) {
  return <div className="grid justify-items-center gap-2.5 short:flex short:items-center short:gap-4">
    <div className="flex gap-2" role="group" aria-label="Which cat">
      {(['him', 'her'] as const).map(m =>
        <button key={m} className="btn flex items-center gap-2.5 !p-1 !pr-4 text-lg short:!px-3" aria-pressed={look.model === m} onClick={() => pick({ model: m, fur: firstFur(m) })}>
          <img src={models[m].face} width={48} height={48} alt="" className="rounded-md short:hidden" />{models[m].label}
        </button>)}
    </div>
    <div className="flex gap-1.5" role="group" aria-label="Fur color">
      {Object.entries(models[look.model].furs).map(([fur, color]) =>
        <button key={fur} aria-label={fur} title={fur} aria-pressed={look.fur === fur} onClick={() => pick({ ...look, fur })} style={{ background: color }}
          className="size-11 short:size-9 rounded-full border-3 border-ink aria-pressed:outline-4 aria-pressed:outline-offset-2 aria-pressed:outline-lace" />)}
    </div>
    <button disabled={!ready} onClick={enter}
      className="mb-2 min-h-16 min-w-64 short:mb-1 short:min-h-11 short:min-w-0 short:px-5 short:text-xl rounded-2xl border-3 border-ink bg-brick px-8 font-loud text-3xl text-white shadow-[0_6px_0_var(--color-ink)] hover:bg-[#b8472c] active:translate-y-1 active:shadow-[0_2px_0_var(--color-ink)] disabled:bg-[#d9c9a3] disabled:text-[#5b4a36]">
      COME IN
    </button>
  </div>
}

function Bar() {
  const [open, setOpen] = useState<'say' | 'go' | null>(null), bar = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement | null>(null)
  const close = () => { setOpen(null); opener.current?.focus() }
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const away = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(null) }
    addEventListener('keydown', key); addEventListener('pointerdown', away)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away) }
  }, [open])
  const toggle = (which: 'say' | 'go') => ({
    className: 'btn', 'aria-expanded': open === which, 'aria-controls': 'menu',
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => { opener.current = e.currentTarget; setOpen(open === which ? null : which) },
  })
  const choices = open === 'say'
    ? lines.map(text => ({ key: text, label: text, run: () => dispatch({ type: 'say', id: ME, text }) }))
    : room.spots.map(s => ({ key: s.id, label: s.name, run: () => dispatch({ type: 'use', id: ME, spot: s.id }) }))
  return <div ref={bar} className="grid justify-items-center gap-2">
    {open && <div id="menu" role="group" aria-label={open === 'say' ? 'Lines' : 'Places'}
      className="flex max-h-[42dvh] max-w-xl flex-wrap justify-center gap-1.5 overflow-auto rounded-2xl border-3 border-ink bg-wall p-2.5">
      {choices.map(c => <button key={c.key} className="btn" onClick={() => { c.run(); close() }}>{c.label}</button>)}
    </div>}
    <div className="flex gap-2"><button {...toggle('say')}>Say something</button><button {...toggle('go')}>Go to</button></div>
  </div>
}

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
}
function useKeys(on: boolean) {
  useEffect(() => {
    if (!on) return
    const held = new Set<string>()
    const steer = () => {
      let x = 0, z = 0
      for (const k of held) { x += KEYS[k]![0]; z += KEYS[k]![1] }
      dispatch({ type: 'steer', id: ME, way: x || z ? { x, z } : null })
    }
    const down = (e: KeyboardEvent) => {
      if (!Object.hasOwn(KEYS, e.code) || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      if (!e.repeat) { held.add(e.code); steer() }
    }
    const up = (e: KeyboardEvent) => { if (held.delete(e.code)) steer() }
    const drop = () => { if (held.size) { held.clear(); steer() } }
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', drop)
    return () => { drop(); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', drop) }
  }, [on])
}

function Sorry({ text, again }: { text: string; again?: boolean }) {
  return <main className="grid h-full place-content-center justify-items-center gap-4 p-5 text-center">
    <img src="/preview.jpg" alt="A cat in school uniform waiting beside an old computer" className="max-h-[50dvh] rounded-2xl border-3 border-ink" />
    <h1 className="font-loud text-2xl">{text}</h1>
    <div className="flex flex-wrap justify-center gap-2">
      {again && <button className="btn" onClick={() => location.reload()}>Try again</button>}
      <a className="btn grid place-content-center" href="/">Check ISMIS here</a>
    </div>
  </main>
}

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() { return this.state.broken ? <Sorry text="The laboratory did not load." again /> : this.props.children }
}
