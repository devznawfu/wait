// Sounds: files uploaded in the admin page, or else ones made in code. Nothing plays before the visitor comes in.
import { useSyncExternalStore } from 'react'
import { recall, remember } from '../store'

export type Slot = 'scream' | 'clang' | 'head' | 'ear' | 'belly' | 'tail' | 'feet' | 'enough' | 'sigh' | 'snore'
type Points = [when: number, value: number][]

let audio: AudioContext | null = null, master: GainNode | null = null, held = false
const saved = Number(recall('volume') ?? 0.8)
let settings = { on: recall('sound') !== 'off', volume: saved >= 0 && saved <= 1 ? saved : 0.8 }
const listeners = new Set<() => void>()
export const useSound = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => settings)

const level = () => { if (master) master.gain.value = settings.on ? settings.volume : 0 }
export function setSound(next: Partial<typeof settings>) {
  settings = { ...settings, ...next }
  remember('sound', settings.on ? 'on' : 'off')
  remember('volume', String(settings.volume))
  level()
  for (const l of listeners) l()
}
/** Call from a press: browsers allow sound only after one */
export function openAudio() {
  if (!audio) {
    audio = new AudioContext()
    master = audio.createGain()
    master.connect(audio.destination)
    level()
    loadFiles(audio)
  }
  if (audio.state === 'suspended') audio.resume()
  return { audio, master: master! }
}
/** While the mic is on everything else is silent, so the cat does not repeat itself */
export const hold = (on: boolean) => { held = on }
const quiet = () => !audio || !settings.on || held

const files: Partial<Record<Slot, { buffer: AudioBuffer; volume: number }>> = {}
async function loadFiles(ctx: AudioContext) {
  try {
    const r = await fetch('/sounds/sounds.json', { cache: 'no-cache' })
    if (!r.ok) return
    for (const [slot, s] of Object.entries(await r.json() as Record<string, { file?: string; volume?: number }>)) {
      if (!s?.file || !/^[a-z]+-[0-9a-f]+\.(mp3|wav|ogg|m4a)$/.test(s.file)) continue
      fetch('/sounds/' + s.file).then(f => f.ok ? f.arrayBuffer() : Promise.reject()).then(b => ctx.decodeAudioData(b))
        .then(buffer => { files[slot as Slot] = { buffer, volume: Math.min(1, Math.max(0, Number(s.volume) || 0)) } }).catch(() => {})
    }
  } catch { /* the built-in ones play */ }
}

function tone(type: OscillatorType, freqs: Points, length: number, volume: number, filter?: Points, delay = 0) {
  const a = audio!, o = a.createOscillator(), g = a.createGain(), t = a.currentTime + delay
  const follow = (p: AudioParam, points: Points) => points.forEach(([when, v], i) => i ? p.exponentialRampToValueAtTime(v, t + when * length) : p.setValueAtTime(v, t))
  o.type = type
  follow(o.frequency, freqs)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.04, length * 0.2))
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  let out: AudioNode = o
  if (filter) {
    const f = a.createBiquadFilter()
    f.type = 'bandpass'; f.Q.value = 2.2
    follow(f.frequency, filter)
    out = o.connect(f)
  }
  out.connect(g).connect(master!)
  o.start(t); o.stop(t + length + 0.02)
}
const meow = (length: number, pitch: number, volume: number) => (p: number) =>
  tone('sawtooth', [[0, 430 * pitch * p], [0.3, 760 * pitch * p], [1, 380 * pitch * p]], length, volume, [[0, 700], [0.35, 1900], [1, 600]])
const builtIn: Partial<Record<Slot, (voice: number) => void>> = {
  scream: meow(1.5, 1.25, 0.55), ear: meow(0.2, 1.35, 0.3), tail: meow(0.5, 1.55, 0.6), feet: meow(0.28, 0.8, 0.4), enough: meow(1.1, 0.62, 0.6),
  head: () => { for (let i = 0; i < 9; i++) tone('triangle', [[0, 62], [1, 50]], 0.11, 0.3, undefined, i * 0.13) },
  belly: () => tone('sine', [[0, 150], [0.25, 420], [0.5, 190], [1, 260]], 0.42, 0.3),
  clang: () => {
    const b = 0.94 + Math.random() * 0.12
    for (const [f, l, v] of [[523, 0.5, 0.09], [1187, 0.38, 0.08], [1913, 0.28, 0.06], [2741, 0.2, 0.05]] as const) tone('square', [[0, f * b], [1, f * b * 0.995]], l, v * 0.55)
  },
}
export function playSound(slot: Slot, model: 'him' | 'her' = 'him') {
  if (quiet()) return
  const f = files[slot]
  if (!f) return builtIn[slot]?.(model === 'her' ? 1.28 : 1)
  const s = audio!.createBufferSource(), g = audio!.createGain()
  s.buffer = f.buffer
  g.gain.value = f.volume
  s.connect(g).connect(master!)
  s.start()
}
