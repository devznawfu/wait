import { describe, expect, it } from 'vitest'
import { lines, LOCKED, mouthAt, spokenFor, TAKEN } from './lines'
import { canStand, findPath, nearest } from './path'
import { laboratory as lab, type Point } from './rooms'
import { CHEER, empty, reduce, SPEED, type Action, type World } from './world'

const look = { model: 'him', fur: 'brown' } as const
const run = (w: World, ...actions: Action[]) => actions.reduce(reduce, w)
const wait = (w: World, seconds: number, each?: (w: World) => void) => {
  for (let t = 0; t < seconds; t += 1 / 30) { w = reduce(w, { type: 'tick', dt: 1 / 30 }); each?.(w) }
  return w
}
const enter = (id = 'me'): Action => ({ type: 'enter', id, look, room: 'lab' })
const straight = (from: Point, way: Point[]) => [from, ...way].slice(1).every((b, i) => {
  const a = [from, ...way][i]!
  return Array.from({ length: 50 }, (_, k) => k / 49).every(t => canStand(lab, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))
})

describe('walking around', () => {
  it('can stand at the start and in front of every spot', () => {
    expect(canStand(lab, lab.start)).toBe(true)
    for (const s of lab.spots) expect(canStand(lab, s.approach), s.id).toBe(true)
  })
  it('has a way between every two spots that never crosses furniture', () => {
    for (const a of lab.spots) for (const b of lab.spots) {
      const way = findPath(lab, a.approach, b.approach)
      expect(way.at(-1), `${a.id} to ${b.id}`).toEqual(b.approach)
      expect(straight(a.approach, way), `${a.id} to ${b.id}`).toBe(true)
    }
  })
  it('is stopped by walls and desks', () => {
    expect(canStand(lab, { x: lab.left, z: 0 })).toBe(false)
    expect(canStand(lab, { x: 0, z: lab.back })).toBe(false)
    for (const b of lab.boxes) expect(canStand(lab, b)).toBe(false)
  })
  it('walks to the nearest free place when a desk is tapped', () => {
    const desk = lab.boxes[1]!, end = findPath(lab, lab.start, desk).at(-1)!
    expect(end).toEqual(nearest(lab, desk))
    expect(canStand(lab, end)).toBe(true)
  })
  it('walks at walking speed and stops there', () => {
    let w = run(empty, enter(), { type: 'walkTo', id: 'me', to: { x: 0.4, z: 1.3 } })
    w = wait(w, 0.5)
    expect(w.cats.me!.doing).toBe('walk')
    expect(w.cats.me!.x - lab.start.x).toBeCloseTo(SPEED * 0.5, 1)
    w = wait(w, 1)
    expect(w.cats.me).toMatchObject({ x: 0.4, z: 1.3, doing: 'stand' })
  })
  it('slides along furniture with the arrow keys and never ends up inside it', () => {
    for (const way of [{ x: 0, z: -1 }, { x: 1, z: -1 }, { x: -1, z: -1 }, { x: 1, z: 0 }]) {
      wait(run(empty, enter(), { type: 'steer', id: 'me', way }), 6, w => expect(canStand(lab, w.cats.me!)).toBe(true))
    }
  })
  it('stops when the key is released', () => {
    const w = run(wait(run(empty, enter(), { type: 'steer', id: 'me', way: { x: 1, z: 0 } }), 0.3), { type: 'steer', id: 'me', way: null })
    expect(w.cats.me!.doing).toBe('stand')
    expect(wait(w, 1).cats.me!.x).toBe(w.cats.me!.x)
  })
  it('arrives at once with less motion', () => {
    const w = run(empty, enter(), { type: 'use', id: 'me', spot: 'pc-3' }, { type: 'tick', dt: 0.01, jump: true })
    expect(w.cats.me).toMatchObject({ doing: 'use', spot: 'pc-3' })
  })
})

describe('spots', () => {
  it('sits at every computer and gets up again', () => {
    for (const s of lab.spots.filter(s => s.kind !== 'door')) {
      let w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: s.id }), 12)
      expect(w.cats.me).toMatchObject({ doing: 'use', spot: s.id, x: s.place.x, z: s.place.z, facing: s.facing })
      w = run(w, { type: 'walkTo', id: 'me', to: lab.start })
      expect(w.cats.me).toMatchObject({ doing: 'walk', spot: null, x: s.approach.x, z: s.approach.z })
      expect(wait(w, 12).cats.me).toMatchObject({ doing: 'stand', ...lab.start })
    }
  })
  it('gets up with the arrow keys too', () => {
    const w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: 'pc-1' }), 12)
    const up = wait(run(w, { type: 'steer', id: 'me', way: { x: 0, z: 1 } }), 0.3).cats.me!
    expect(up).toMatchObject({ doing: 'walk', spot: null })
    expect(canStand(lab, up)).toBe(true)
  })
  it('holds one cat per seat', () => {
    let w = run(empty, enter(), enter('you'), { type: 'use', id: 'me', spot: 'pc-2' }, { type: 'use', id: 'you', spot: 'pc-2' })
    for (let i = 0; i < 300 && !Object.values(w.cats).some(c => c.doing === 'shrug'); i++) w = reduce(w, { type: 'tick', dt: 1 / 30 })
    const seated = Object.values(w.cats).filter(c => c.doing === 'use')
    expect(seated).toHaveLength(1)
    const other = Object.values(w.cats).find(c => c.doing !== 'use')!
    expect(other).toMatchObject({ doing: 'shrug', spot: null, says: { text: TAKEN } })
    expect(wait(w, 2).cats[other.id]!.doing).toBe('stand')
  })
  it('finds the door locked', () => {
    let shrugged = false
    const w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: 'door' }), 10, w => { shrugged ||= w.cats.me!.says?.text === LOCKED && w.cats.me!.doing === 'shrug' })
    expect(shrugged).toBe(true)
    expect(w.cats.me).toMatchObject({ doing: 'stand', spot: null })
  })
})

describe('talking', () => {
  it('shows a line for a while, in any pose', () => {
    let w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: 'pc-1' }), 12)
    w = run(w, { type: 'say', id: 'me', text: 'still down' })
    expect(w.cats.me).toMatchObject({ doing: 'use', says: { text: 'still down' } })
    expect(wait(w, 1).cats.me!.says).not.toBeNull()
    expect(wait(w, spokenFor('still down') + 0.1).cats.me!.says).toBeNull()
  })
  it('ignores empty lines and cuts endless ones', () => {
    const w = run(empty, enter())
    expect(run(w, { type: 'say', id: 'me', text: '  ' }).cats.me!.says).toBeNull()
    expect(run(w, { type: 'say', id: 'me', text: 'a'.repeat(500) }).cats.me!.says!.text).toHaveLength(80)
  })
  it('opens the mouth for vowels and closes it after the last letter', () => {
    expect(mouthAt('a t', 0)).toBe(1)
    expect(mouthAt('a t', 1 / 13 + 0.01)).toBe(0)
    for (const l of lines) {
      expect(mouthAt(l, spokenFor(l))).toBe(0)
      expect(Math.max(...Array.from({ length: 99 }, (_, i) => mouthAt(l, i / 60))), l).toBeGreaterThan(0.2)
    }
  })
})

describe('celebrating', () => {
  it('gets up from a chair, cheers for a while, then carries on', () => {
    let w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: 'pc-2' }), 12)
    w = run(w, { type: 'cheer', id: 'me' })
    expect(w.cats.me).toMatchObject({ doing: 'cheer', spot: null })
    expect(canStand(lab, w.cats.me!)).toBe(true)
    expect(wait(w, CHEER + 0.1).cats.me!.doing).toBe('stand')
  })
  it('can be walked out of', () => {
    const w = run(empty, enter(), { type: 'cheer', id: 'me' }, { type: 'walkTo', id: 'me', to: { x: 1, z: 1.5 } })
    expect(w.cats.me!.doing).toBe('walk')
    expect(run(empty, enter(), { type: 'cheer', id: 'me' }, { type: 'steer', id: 'me', way: { x: 1, z: 0 } }, { type: 'tick', dt: 0.1 }).cats.me!.doing).toBe('walk')
  })
  it('stays at the old computer', () => {
    const w = wait(run(empty, enter(), { type: 'use', id: 'me', spot: 'crt' }), 12)
    expect(run(w, { type: 'cheer', id: 'me' })).toBe(w)
  })
})

it('has had enough after five quick pokes, not after five slow ones', () => {
  const poke: Action = { type: 'poke', id: 'me', part: 'belly' }
  const poked = (gap: number) => { let w = run(empty, enter()); for (let i = 0; i < 5; i++) w = run(w, poke, { type: 'tick', dt: gap }); return w.cats.me! }
  expect(poked(0.5).poked!.part).toBe('enough')
  expect(poked(0.5).pokes).toEqual([])
  expect(poked(1).poked!.part).toBe('belly')
})

it('ignores cats, spots and rooms that do not exist', () => {
  const w = run(empty, enter())
  expect(run(w, { type: 'say', id: 'nobody', text: 'hi' })).toBe(w)
  expect(run(w, { type: 'use', id: 'me', spot: 'nowhere' })).toBe(w)
  expect(run(w, { type: 'enter', id: 'x', look, room: 'toString' })).toBe(w)
  expect(run(w, { type: 'exit', id: 'me' }).cats).toEqual({})
})
