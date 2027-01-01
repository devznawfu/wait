// Where a cat looks. It follows the pointer while that moves, and otherwise glances around on its own timing.
import * as THREE from 'three'

export const pointer = { x: 0, y: 0, at: -Infinity }
addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = performance.now() })

const clamp = (v: number) => Math.max(-1, Math.min(1, v))
const turnTo = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export class Gaze {
  x = 0; y = 0
  private tx = 0; private ty = 0; private next = 0

  /** `turned`: how far the face is turned away from the viewer. `busy`: it has something in front of it to look at. */
  update(now: number, dt: number, turned: number, head: { x: number; y: number }, busy: boolean, talking: boolean) {
    const you = clamp(turnTo(-turned) / 0.9)
    if (now - pointer.at < 1500) {
      this.tx = clamp(turnTo(Math.max(-1.2, Math.min(1.2, (pointer.x - head.x) / 260)) - turned) / 0.9)
      this.ty = clamp((head.y - pointer.y) / 260)
      this.next = now + 500
    } else if (now > this.next) {
      const luck = Math.random()
      if (luck < (talking ? 0.7 : busy ? 0.2 : 0.45)) { this.tx = you; this.ty = 0 }
      else if (busy && luck < 0.75) { this.tx = Math.random() * 0.5 - 0.25; this.ty = -0.1 - Math.random() * 0.3 }
      else { this.tx = Math.random() * 2 - 1; this.ty = Math.random() * 1.2 - 0.6 }
      this.next = now + 600 + Math.random() * 2000
    }
    const k = 1 - Math.exp(-dt * 16)
    this.x += (this.tx - this.x) * k
    this.y += (this.ty - this.y) * k
  }
}

// Roll the pupils over the curved eyeballs. Sliding them straight sinks one edge into the eye.
// Eye size and place come from make_character.py: SCALE * HEAD_SIZE, then the eye ellipsoid.
const EYE = 0.13 * 1.12, size = new THREE.Vector3(0.53, 0.57, 0.25).multiplyScalar(EYE)
const roll = new THREE.Matrix4(), step = new THREE.Matrix4(), angles = new THREE.Euler()
export function rollEyes(pupils: THREE.Object3D[], x: number, y: number) {
  pupils.forEach((b, i) => {
    const cx = (i ? -1 : 1) * 0.86 * EYE, cy = 0.2103 + 0.07 * EYE, cz = 0.2752 - 0.27 * EYE
    roll.makeTranslation(cx, cy, cz)
      .multiply(step.makeScale(size.x, size.y, size.z))
      .multiply(step.makeRotationFromEuler(angles.set(-y * 0.26, x * 0.26, 0)))
      .multiply(step.makeScale(1 / size.x, 1 / size.y, 1 / size.z))
      .multiply(step.makeTranslation(-cx, -cy, -cz))
    b.matrixAutoUpdate = false // the roll shears, so it only fits in the matrix
    b.updateMatrix()
    b.matrix.premultiply(roll)
  })
}
