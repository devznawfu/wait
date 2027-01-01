// What each poke looks like
import * as THREE from 'three'
import type { Part } from '../world/world'

export const pokes: Record<Part, { life: number; say: string; color: string }> = {
  head: { life: 1.5, say: 'prrr...', color: '#ffc9d6' },
  ear: { life: 0.7, say: '?!', color: '#dff0ff' },
  belly: { life: 1.1, say: 'boing', color: '#ffe08a' },
  tail: { life: 1, say: 'MROW!!', color: '#ff8a5c' },
  feet: { life: 0.8, say: 'hey', color: '#f4ead2' },
  enough: { life: 2, say: 'STOP.', color: '#ff6a4d' },
}
const spots: [Part, string, number, number][] = [
  ['head', 'head', 0.27, 0.3], ['ear', 'ear_left', 0.1, 0.1], ['ear', 'ear_right', 0.1, 0.1], ['belly', 'belly', 0.03, 0.31],
  ['tail', 'tail_2', 0.05, 0.16], ['tail', 'tail_3', 0.05, 0.16], ['tail', 'tail_4', 0.05, 0.16],
  ['feet', 'leg_left', -0.2, 0.13], ['feet', 'leg_right', -0.2, 0.13],
]
const middle = new THREE.Vector3(), edge = new THREE.Vector3()
/** The part of a cat at a place on the screen */
export function partAt(root: THREE.Object3D, camera: THREE.Camera, x: number, y: number): Part | null {
  let best: Part | null = null, least = 1
  for (const [part, bone, up, radius] of spots) {
    root.getObjectByName(bone)!.getWorldPosition(middle)
    middle.y += up
    edge.copy(middle).addScaledVector(camera.up, radius).project(camera)
    middle.project(camera)
    const r = Math.abs(edge.y - middle.y) * innerHeight / 2
    const d = Math.hypot((middle.x + 1) / 2 * innerWidth - x, (1 - middle.y) / 2 * innerHeight - y) / r
    if (d < least) { least = d; best = part }
  }
  return best
}
/** How strongly a reaction shows, up and back down */
export const swell = (t: number, life: number) => t < life ? Math.sin(Math.PI * Math.min(1, t / life)) ** 0.6 : 0
/** Scale of an eyelid that waits as a dot of 0.02 */
export const closeEye = (s: number): [number, number, number] => { const w = s < 0.5 ? 2 * Math.sqrt(s * (1 - s)) : 1; return [w / 0.02, s / 0.02, w / 0.02] }
