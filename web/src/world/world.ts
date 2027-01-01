// The rules of the place. Every cat, yours or anyone's, is one small record that changes only through
// these actions, so a server can send the same ones later.
import { LOCKED, spokenFor, TAKEN } from './lines'
import { canStand, findPath, nearest } from './path'
import { rooms, type Point, type Room, type Spot } from './rooms'

/** How the wait is going, for a cat at the old computer */
export type Mood = 'wait' | 'tired' | 'unhinged' | 'asleep' | 'up'
export type Part = 'head' | 'ear' | 'belly' | 'tail' | 'feet' | 'enough'
export type Look = { model: 'him' | 'her'; fur: string }
export type Cat = Point & {
  id: string
  look: Look
  room: string
  facing: number
  doing: 'stand' | 'walk' | 'use' | 'shrug' | 'cheer'
  /** The spot it is using or walking to */
  spot: string | null
  says: { text: string; at: number } | null
  path: Point[]
  /** Held arrow keys */
  steer: Point | null
  /** When a shrug or a cheer ends */
  until: number
  mood: Mood
  /** Goes up by one for every failed check it saw */
  sighs: number
  poked: { part: Part; at: number } | null
  /** When it was poked lately. It runs out of patience. */
  pokes: number[]
}
export type World = { time: number; cats: Record<string, Cat> }
export type Action =
  | { type: 'enter'; id: string; look: Look; room: string }
  | { type: 'exit'; id: string }
  | { type: 'dress'; id: string; look: Look }
  | { type: 'walkTo'; id: string; to: Point }
  | { type: 'steer'; id: string; way: Point | null }
  | { type: 'use'; id: string; spot: string }
  | { type: 'say'; id: string; text: string }
  | { type: 'feel'; id: string; mood: Mood; sighs: number }
  /** ISMIS came up: get up and bang the pot, wherever it is */
  | { type: 'cheer'; id: string }
  | { type: 'poke'; id: string; part: Part }
  /** `jump`: arrive at once, for people who asked for less motion */
  | { type: 'tick'; dt: number; jump?: boolean }

export const SPEED = 1.15
export const SHRUG = 1.5, CHEER = 12
export const empty: World = { time: 0, cats: {} }

export const spotOf = (cat: Cat): Spot | undefined => rooms[cat.room]!.spots.find(s => s.id === cat.spot)
const taken = (world: World, cat: Cat, spot: string) =>
  Object.values(world.cats).some(c => c.id !== cat.id && c.room === cat.room && c.spot === spot && c.doing === 'use')

/** Off the chair first: a cat using a spot stands at its approach point when it moves on */
function standUp(cat: Cat): Cat {
  const spot = cat.doing === 'use' ? spotOf(cat) : undefined
  return { ...cat, ...(spot ? { x: spot.approach.x, z: spot.approach.z } : {}), doing: 'stand', spot: null, path: [], steer: null }
}

function arrive(world: World, cat: Cat): Cat {
  const spot = spotOf(cat), there = { ...cat, path: [] as Point[] }
  if (!spot) return { ...there, doing: 'stand' }
  if (spot.kind === 'door' || taken(world, cat, spot.id)) {
    const text = spot.kind === 'door' ? LOCKED : TAKEN
    return { ...there, doing: 'shrug', spot: null, facing: 0, until: world.time + SHRUG, says: { text, at: world.time } }
  }
  return { ...there, doing: 'use', x: spot.place.x, z: spot.place.z, facing: spot.facing }
}

function move(world: World, cat: Cat, dt: number, jump: boolean): Cat {
  const room: Room = rooms[cat.room]!
  if ((cat.doing === 'shrug' || cat.doing === 'cheer') && world.time >= cat.until) cat = { ...cat, doing: 'stand' }
  if (cat.steer) {
    const step = SPEED * dt, { x: dx, z: dz } = cat.steer
    // Slide along whatever is in the way
    const next = [{ x: cat.x + dx * step, z: cat.z + dz * step }, { x: cat.x + dx * step, z: cat.z }, { x: cat.x, z: cat.z + dz * step }]
      .find(p => (p.x !== cat.x || p.z !== cat.z) && canStand(room, p))
    return { ...cat, ...next, doing: next ? 'walk' : 'stand', facing: Math.atan2(dx, dz) }
  }
  if (cat.doing !== 'walk') return cat
  let { x, z, facing } = cat, left = jump ? Infinity : SPEED * dt
  const path = [...cat.path]
  while (path.length && left > 0) {
    const to = path[0]!, d = Math.hypot(to.x - x, to.z - z)
    if (d > 1e-6) facing = Math.atan2(to.x - x, to.z - z)
    if (d <= left) { x = to.x; z = to.z; left -= d; path.shift() }
    else { x += (to.x - x) / d * left; z += (to.z - z) / d * left; left = 0 }
  }
  const moved = { ...cat, x, z, facing, path }
  return path.length ? moved : arrive(world, moved)
}

export function reduce(world: World, action: Action): World {
  if (action.type === 'tick') {
    const time = world.time + action.dt
    const next: World = { time, cats: { ...world.cats } }
    for (const cat of Object.values(world.cats)) {
      const quiet = cat.says && time - cat.says.at > spokenFor(cat.says.text) ? { ...cat, says: null } : cat
      // `next` already holds the cats that moved first, so two cannot take one seat in the same tick
      next.cats[cat.id] = move(next, quiet, action.dt, !!action.jump)
    }
    return next
  }
  if (action.type === 'exit') {
    const { [action.id]: _, ...cats } = world.cats
    return { ...world, cats }
  }
  const put = (cat: Cat): World => ({ ...world, cats: { ...world.cats, [cat.id]: cat } })
  if (action.type === 'enter') {
    const room = Object.hasOwn(rooms, action.room) ? rooms[action.room] : undefined
    if (!room) return world
    return put({
      id: action.id, look: action.look, room: action.room, ...room.start, facing: 0, doing: 'stand', spot: null,
      says: null, path: [], steer: null, until: 0, mood: 'wait', sighs: 0, poked: null, pokes: [],
    })
  }
  const cat = world.cats[action.id]
  if (!cat) return world
  const room = rooms[cat.room]!
  switch (action.type) {
    case 'dress': return put({ ...cat, look: action.look })
    case 'feel': return cat.mood === action.mood && cat.sighs === action.sighs ? world : put({ ...cat, mood: action.mood, sighs: action.sighs })
    case 'cheer':
      // At the old computer it already celebrates for as long as ISMIS is up
      if (cat.doing === 'use' && spotOf(cat)?.kind === 'watch') return world
      return put({ ...standUp(cat), doing: 'cheer', facing: 0, until: world.time + CHEER })
    case 'poke': {
      const pokes = [...cat.pokes.filter(t => world.time - t < 3.5), world.time], enough = pokes.length > 4
      return put({ ...cat, pokes: enough ? [] : pokes, poked: { part: enough ? 'enough' : action.part, at: world.time } })
    }
    case 'say': {
      const text = action.text.trim().slice(0, 80)
      return text ? put({ ...cat, says: { text, at: world.time } }) : world
    }
    case 'steer': {
      const size = action.way ? Math.hypot(action.way.x, action.way.z) : 0
      if (!size) return cat.steer ? put({ ...cat, steer: null, doing: 'stand' }) : world
      const up = cat.steer ? cat : standUp(cat)
      return put({ ...up, ...nearest(room, up), steer: { x: action.way!.x / size, z: action.way!.z / size } })
    }
    case 'walkTo': {
      const up = standUp(cat), path = findPath(room, up, action.to)
      return path.length ? put({ ...up, doing: 'walk', path }) : world
    }
    case 'use': {
      const spot = room.spots.find(s => s.id === action.spot)
      if (!spot || (cat.doing === 'use' && cat.spot === spot.id)) return world
      const up = standUp(cat), path = findPath(room, up, spot.approach)
      return path.length ? put({ ...up, doing: 'walk', spot: spot.id, path }) : world
    }
  }
}
