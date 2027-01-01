// Where a cat may stand, and the way around the furniture
import type { Point, Room } from './rooms'

export const CAT_RADIUS = 0.24
const STEP = 0.1

export function canStand(room: Room, p: Point, r = CAT_RADIUS): boolean {
  if (p.x < room.left + r || p.x > room.right - r || p.z < room.back + r || p.z > room.front) return false
  return !room.boxes.some(b => {
    const c = Math.cos(b.turn), s = Math.sin(b.turn), dx = p.x - b.x, dz = p.z - b.z
    const x = Math.max(0, Math.abs(dx * c - dz * s) - b.width / 2), z = Math.max(0, Math.abs(dx * s + dz * c) - b.depth / 2)
    return Math.hypot(x, z) < r
  })
}

// Keeps a hair more distance than standing does, so nothing slips through between two samples
function clear(room: Room, a: Point, b: Point): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.04)
  for (let i = 1; i <= n; i++) if (!canStand(room, { x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n }, CAT_RADIUS + 0.003)) return false
  return true
}

/** The nearest place to stand, for taps on a desk or a wall */
export function nearest(room: Room, p: Point): Point | null {
  if (canStand(room, p)) return p
  let best: Point | null = null, least = Infinity
  for (let x = room.left; x <= room.right; x += STEP) for (let z = room.back; z <= room.front; z += STEP) {
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < least && canStand(room, { x, z })) { least = d; best = { x, z } }
  }
  return best
}

/** Corners to walk through, ending at the goal or the nearest place to it. Empty when there is no way. */
export function findPath(room: Room, from: Point, to: Point): Point[] {
  const start = nearest(room, from), goal = nearest(room, to)
  if (!start || !goal) return []
  if (clear(room, start, goal)) return [goal]

  const wide = Math.floor((room.right - room.left) / STEP) + 1, deep = Math.floor((room.front - room.back) / STEP) + 1
  const at = (k: number): Point => ({ x: room.left + (k % wide) * STEP, z: room.back + Math.floor(k / wide) * STEP })
  // Cells next to an exact point that can be reached from it in a straight line
  const around = (p: Point) => {
    const i = Math.round((p.x - room.left) / STEP), j = Math.round((p.z - room.back) / STEP), cells: number[] = []
    for (let a = i - 2; a <= i + 2; a++) for (let b = j - 2; b <= j + 2; b++) {
      const k = b * wide + a
      if (a >= 0 && a < wide && b >= 0 && b < deep && canStand(room, at(k)) && clear(room, p, at(k))) cells.push(k)
    }
    return cells
  }
  const ends = new Set(around(goal)), cost = new Map<number, number>(), before = new Map<number, number>(), open = new Map<number, number>()
  const left = (k: number) => Math.hypot(at(k).x - goal.x, at(k).z - goal.z)
  for (const k of around(start)) { const d = Math.hypot(at(k).x - start.x, at(k).z - start.z); cost.set(k, d); open.set(k, d + left(k)) }
  while (open.size) {
    let now = -1, least = Infinity
    for (const [k, f] of open) if (f < least) { least = f; now = k }
    open.delete(now)
    if (ends.has(now)) {
      const way = [goal]
      for (let k: number | undefined = now; k !== undefined; k = before.get(k)) way.unshift(at(k))
      return straighten(room, start, way)
    }
    const i = now % wide, j = Math.floor(now / wide)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if ((!a && !b) || i + a < 0 || i + a >= wide || j + b < 0 || j + b >= deep) continue
      const k = (j + b) * wide + i + a, d = cost.get(now)! + Math.hypot(a, b) * STEP
      if (d >= (cost.get(k) ?? Infinity) || !clear(room, at(now), at(k))) continue
      cost.set(k, d); before.set(k, now); open.set(k, d + left(k))
    }
  }
  return []
}

/** Drop every corner that can be skipped */
function straighten(room: Room, from: Point, way: Point[]): Point[] {
  const out: Point[] = []
  let here = from, i = 0
  while (i < way.length) {
    let far = i
    for (let k = way.length - 1; k > i; k--) if (clear(room, here, way[k]!)) { far = k; break }
    here = way[far]!
    out.push(here)
    i = far + 1
  }
  return out
}
