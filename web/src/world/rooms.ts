// What a room is, as plain data: walls, things in the way, and spots to use.
// Meters, seen from the front: x goes right, z comes toward the viewer. A facing of 0 looks at the viewer.
import lab from '../rooms/lab.json'

export type Point = { x: number; z: number }
export type Box = Point & { width: number; depth: number; turn: number }
export type Spot = {
  id: string
  name: string
  kind: 'computer' | 'watch' | 'door'
  /** Where the cat walks to before using it */
  approach: Point
  /** Where the cat is while using it */
  place: Point
  facing: number
  /** How far the seat lifts the cat off the floor */
  lift: number
  /** What tapping it covers */
  tap: Point & { y: number; width: number; height: number; depth: number }
}
export type Room = {
  id: string
  name: string
  left: number; right: number; back: number; front: number
  start: Point
  boxes: Box[]
  spots: Spot[]
}

/** A sitting cat's bottom is this far above its own floor (SEAT in make_character.py) */
const SITS_AT = 1.25 * 0.13

const { desk, chair, turn, reach, row, crt, door } = lab
const along = (p: Point, angle: number, d: number) => ({ x: p.x + Math.sin(angle) * d, z: p.z + Math.cos(angle) * d })

export const laboratory: Room = {
  id: 'lab',
  name: 'The laboratory',
  left: lab.left, right: lab.right, back: lab.back, front: lab.front,
  start: lab.start,
  boxes: [
    // the row along the wall, chairs tucked in
    { x: (row.seats[0]! + row.seats.at(-1)!) / 2, z: row.z + 0.2, width: row.seats.at(-1)! - row.seats[0]! + desk.width, depth: 0.9, turn: 0 },
    ...lab.stations.flatMap(s => [
      { x: s.x + reach, z: s.z, width: desk.width, depth: desk.depth, turn: -turn },
      { x: s.x, z: s.z, width: chair.radius * 2, depth: chair.radius * 2, turn },
    ]),
    { x: crt.x, z: crt.z, width: 0.62, depth: 0.5, turn: crt.turn },
  ],
  spots: [
    ...lab.stations.map((s, i): Spot => ({
      id: s.id, name: `Computer ${i + 1}`, kind: 'computer',
      approach: { x: s.x - 0.1, z: s.z + 0.62 }, place: s, facing: turn, lift: chair.seat - SITS_AT,
      tap: { x: s.x + 0.35, z: s.z, y: 0.5, width: 1.25, height: 1, depth: 0.7 },
    })),
    {
      id: 'crt', name: 'The old computer', kind: 'watch',
      approach: { x: crt.standX, z: crt.standZ }, place: { x: crt.standX, z: crt.standZ }, facing: 0, lift: 0,
      tap: { x: crt.x, z: crt.z, y: 0.45, width: 0.75, height: 0.9, depth: 0.6 },
    },
    {
      id: 'door', name: 'The door', kind: 'door',
      approach: along({ x: door.x, z: lab.back }, 0, 0.5), place: along({ x: door.x, z: lab.back }, 0, 0.5), facing: 0.35, lift: 0,
      tap: { x: door.x, z: lab.back, y: door.height / 2, width: door.width, height: door.height, depth: 0.2 },
    },
  ],
}

export const rooms: Record<string, Room> = { lab: laboratory }
