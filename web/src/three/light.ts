// Nothing in the models reacts to light, so a room is lit by tinting every color at once.
import * as THREE from 'three'
import { calm } from '../store'
import type { Mood } from '../world/world'

type Time = { sky: string; tint: [number, number, number]; lamp: number; bad: number }
const afternoon: Time = { sky: '#9fd3e6', tint: [1, 1, 1], lamp: 0.22, bad: 0.35 }
/** Time of day follows how long the visitor has waited. `bad` is how poorly the lamp behaves. */
const times: Record<Mood, Time> = {
  wait: afternoon, asleep: afternoon,
  tired: { sky: '#f29a5c', tint: [0.98, 0.82, 0.7], lamp: 0.38, bad: 0.6 },
  unhinged: { sky: '#1d2747', tint: [0.66, 0.7, 0.9], lamp: 0.66, bad: 1 },
  up: { sky: '#ffc98f', tint: [1.04, 0.99, 0.93], lamp: 0.1, bad: 0 },
}
export const light = { sky: new THREE.Color(afternoon.sky), tint: [1, 1, 1], lamp: 0.22, bad: 0.35, level: 1 }

const lit = new Map<THREE.MeshBasicMaterial, THREE.Color>()
/** Adds a material, and returns how to take it out again */
export function tinted(m: THREE.MeshBasicMaterial) {
  if (!lit.has(m)) lit.set(m, m.color.clone())
  return () => { const c = lit.get(m); if (c) { m.color.copy(c); lit.delete(m) } }
}

// A dying tube: short dips, never more than two in any second
function flicker(t: number) {
  if (calm) return 1
  const cycle = 7 - 3.4 * light.bad, u = t % cycle, n = Math.floor(t / cycle)
  const off = (u < 0.07 && n % 2 === 0) || (u > 0.42 && u < 0.5 + 0.22 * light.bad)
  return off ? 1 - 0.85 * Math.min(1, light.bad + 0.25) : 1 - 0.02 * Math.sin(t * 50)
}
const target = new THREE.Color()
export function updateLight(mood: Mood, t: number, dt: number) {
  const to = times[mood], soft = (rate: number) => calm ? 1 : 1 - Math.exp(-dt * rate), k = soft(1.6)
  light.sky.lerp(target.set(to.sky), k)
  light.tint = light.tint.map((v, i) => v + (to.tint[i]! - v) * k)
  light.lamp += (to.lamp - light.lamp) * k
  light.bad += (to.bad - light.bad) * k
  light.level += (flicker(t) - light.level) * soft(45)
  const on = 1 - light.lamp + light.lamp * light.level, [r, g, b] = light.tint as [number, number, number]
  for (const [m, c] of lit) m.color.setRGB(c.r * r * on, c.g * g * on, c.b * b * on)
}
