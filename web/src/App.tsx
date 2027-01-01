import { Canvas } from '@react-three/fiber'
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { firstFur, models } from './cat/looks'
import { Scene } from './Scene'
import { openAudio, setSound, useSound } from './sound/sound'
import { startTalking, stopTalking, useTalk } from './sound/talk'
import { direct } from './station/director'
import { closeTerminal, openTerminal, useTerminal } from './station/popup'
import { Terminal } from './station/Terminal'
import { History } from './status/History'
import { dev, live, now, pretend, pretends, send, startLive, useLive } from './status/live'
import { headline } from './status/status'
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
  const [look, setLook] = useState(lastLook), [inside, setInside] = useState(false), [ready, setReady] = useState(false), { possible } = useTalk()
  useEffect(() => { dispatch({ type: 'enter', id: ME, look, room: room.id }) }, [])
  useEffect(() => { dispatch({ type: 'dress', id: ME, look }) }, [look])
  useEffect(() => { const off = direct(); startLive(); return off }, [])
  useKeys(inside)
  const pick = (next: Look) => { setLook(next); remember('cat', models[next.model].label); remember('fur', next.fur) }

  if (!can3d) return <Sorry text="This browser cannot show 3D." />
  return <Guard>
    <div id="stage" className="fixed inset-0 touch-none" aria-hidden>
      <Canvas flat gl={{ stencil: true, antialias: true }} dpr={[1, 2]} camera={{ fov: 28, near: 0.1, far: 40 }}>
        <Suspense fallback={null}><Scene inside={inside} /><Ready done={() => setReady(true)} /></Suspense>
      </Canvas>
    </div>
    <div id="bubbles" role="log" aria-label="What cats say" className="pointer-events-none fixed inset-0 overflow-hidden" />
    <header className="pointer-events-none fixed left-3 top-3 max-w-[calc(100%-24px)] rounded-xl bg-wall/95 px-3 py-2">
      <h1 className="font-loud text-[clamp(24px,4.5vw,38px)] leading-none short:text-xl">{room.name}</h1>
      <Headline />
      <p className="mt-0.5 text-sm" role="status">{!ready ? 'Opening the door…' : inside ? <Doing /> : 'Who are you today?'}</p>
    </header>
    <Terminal />
    <footer className="pointer-events-none fixed inset-x-0 bottom-3 grid justify-items-center gap-2.5 px-3 *:pointer-events-auto short:bottom-1.5 short:gap-1.5">
      {inside ? <Bar /> : <Wardrobe look={look} pick={pick} ready={ready} enter={() => { openAudio(); setInside(true); send({ type: 'start' }) }} />}
      <p className="rounded-lg bg-wall/85 px-3 py-0.5 text-center text-sm text-balance short:text-xs tiny:text-xs">
        {inside && possible && <span className="hidden short:inline tiny:inline">Your voice never leaves this browser. </span>}Unofficial student project, not run by USC. One computer checks ISMIS once a minute, so it may look different from where you are. <a className="font-extrabold underline underline-offset-3" href="https://ismis.usc.edu.ph/" target="_blank" rel="noopener">Open ISMIS</a>
      </p>
    </footer>
  </Guard>
}

function Ready({ done }: { done: () => void }) {
  useEffect(done, [])
  return null
}

function Headline() {
  const text = useLive(() => dev ? 'Made-up data, for testing.' : headline(live.state, now()))
  return <p className="mt-1 font-extrabold short:text-sm" role="status">{text}</p>
}
function Doing() {
  const doing = useWorld(w => { const c = w.cats[ME]; return c?.doing === 'use' ? c.spot : null }), { on, problem } = useTalk()
  const spot = room.spots.find(s => s.id === doing), up = useLive(live.screen) === 'up'
  return <>{on ? 'Say something. Your voice stays on this device.' : problem ? problem : spot?.kind === 'computer' ? 'Looking very busy.'
    : spot ? up ? 'It worked. Go, before it changes its mind.' : 'Waiting, so you don\'t have to.' : touch ? 'Tap the floor to walk. Poke the cat.' : 'Click the floor to walk, or use the arrow keys. Poke the cat.'}</>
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
  const [open, setOpen] = useState<'say' | 'go' | 'sound' | null>(null), [past, setPast] = useState(false), talk = useTalk(), sound = useSound(), log = useTerminal(), up = useLive(live.screen) === 'up'
  const waiting = useWorld(w => w.cats[ME]?.doing === 'use' && w.cats[ME]?.spot === 'crt')
  useEffect(() => { if (!waiting) closeTerminal() }, [waiting])
  const bar = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement | null>(null)
  const close = () => { setOpen(null); opener.current?.focus() }
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const away = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(null) }
    addEventListener('keydown', key); addEventListener('pointerdown', away)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away) }
  }, [open])
  const toggle = (which: 'say' | 'go' | 'sound') => ({
    className: 'btn', 'aria-expanded': open === which, 'aria-controls': 'menu',
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => { opener.current = e.currentTarget; setOpen(open === which ? null : which) },
  })
  const choices = open === 'say'
    ? lines.map(text => ({ key: text, label: text, run: () => dispatch({ type: 'say', id: ME, text }) }))
    : room.spots.map(s => ({ key: s.id, label: s.name, run: () => dispatch({ type: 'use', id: ME, spot: s.id }) }))
  return <div ref={bar} className="grid justify-items-center gap-2">
    {open === 'sound' ? <div id="menu" role="group" aria-label="Sound" className="flex items-center gap-3 rounded-2xl border-3 border-ink bg-wall p-2.5">
      <button className="btn" aria-pressed={sound.on} onClick={() => setSound({ on: !sound.on })}>{sound.on ? 'Sound on' : 'Sound off'}</button>
      <input type="range" min="0" max="1" step="0.05" aria-label="Volume" value={sound.volume} className="h-11 w-36 accent-lace" onChange={e => setSound({ volume: +e.target.value, on: +e.target.value > 0 })} />
    </div> : open && <div id="menu" role="group" aria-label={open === 'say' ? 'Lines' : 'Places'}
      className="flex max-h-[42dvh] max-w-xl flex-wrap justify-center gap-1.5 overflow-auto rounded-2xl border-3 border-ink bg-wall p-2.5">
      {choices.map(c => <button key={c.key} className="btn" onClick={() => { c.run(); close() }}>{c.label}</button>)}
    </div>}
    <div id="bar" className="flex flex-wrap justify-center gap-2 short:flex-nowrap tiny:gap-1.5">
      <button {...toggle('say')}>Say something</button>
      <button {...toggle('go')}>Go to</button>
      {waiting && <button data-terminal className="btn" aria-expanded={log.open} aria-controls="terminal" onClick={() => log.open ? closeTerminal() : openTerminal(true)}>{up ? 'See ISMIS' : 'Check log'}</button>}
      {talk.possible && <button className={`btn ${talk.on ? '!bg-brick' : ''}`} aria-pressed={talk.on} aria-describedby="private" onClick={() => talk.on ? stopTalking() : startTalking()}>{talk.on ? 'Stop listening' : 'Talk to the cat'}</button>}
      <button {...toggle('sound')}>{sound.on ? 'Sound' : 'Sound off'}</button>
      <button className="btn" onClick={() => setPast(true)}>History</button>
    </div>
    {talk.possible && <p id="private" className="rounded-lg bg-wall/85 px-3 py-0.5 text-sm short:hidden tiny:hidden">Your voice never leaves this browser.</p>}
    {dev && <div className="flex flex-wrap justify-center gap-1" role="group" aria-label="Pretend">
      {Object.entries(pretends).map(([k, label]) => <button key={k} className="btn !min-h-9 !px-2 text-sm" onClick={() => pretend(k as keyof typeof pretends)}>{label}</button>)}
    </div>}
    <History open={past} close={() => setPast(false)} />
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
      // The volume slider, the menus and open windows need their own arrow keys
      if (e.target instanceof Element && e.target.closest('input, select, dialog')) return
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
  const [past, setPast] = useState(false)
  return <main className="grid h-full place-content-center justify-items-center gap-4 p-5 text-center">
    <img src="/preview.jpg" alt="A cat in school uniform waiting beside an old computer" className="max-h-[50dvh] rounded-2xl border-3 border-ink" />
    <h1 className="font-loud text-2xl">{text}</h1>
    <div><Headline /></div>
    <div className="flex flex-wrap justify-center gap-2">
      {again && <button className="btn" onClick={() => location.reload()}>Try again</button>}
      <button className="btn" onClick={() => setPast(true)}>History</button>
      <a className="btn grid place-content-center" href="https://ismis.usc.edu.ph/" target="_blank" rel="noopener">Open ISMIS</a>
    </div>
    <History open={past} close={() => setPast(false)} />
  </main>
}

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() { return this.state.broken ? <Sorry text="The laboratory did not load." again /> : this.props.children }
}
