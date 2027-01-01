// Every effect is a small picture that flies, grows and fades
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { calm } from '../store'

export function gradient(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w = 256, h = 256) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  draw(c.getContext('2d')!, w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const ink = '#1a100d'
export const art = {
  ring: gradient((g, w) => {
    for (const [width, color] of [[15, ink], [8, '#fff6c9']] as const) {
      g.lineWidth = width; g.strokeStyle = color; g.lineCap = 'round'
      for (const a of [-0.95, 0.62, 2.2, 3.75]) { g.beginPath(); g.arc(w / 2, w / 2, w * 0.4, a, a + 0.95); g.stroke() }
    }
  }),
  star: gradient((g, w) => {
    g.translate(w / 2, w / 2)
    g.beginPath()
    for (let i = 0; i < 20; i++) { const r = w * (i % 2 ? 0.22 : 0.46 - 0.08 * (i % 3)), a = i / 20 * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r) }
    g.closePath()
    g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = ink; g.stroke(); g.fillStyle = '#ffd94a'; g.fill()
  }),
  puff: gradient((g, w) => {
    for (const [grow, color] of [[10, ink], [0, '#f4ead2']] as const) {
      g.fillStyle = color
      for (const [x, y, r] of [[0.34, 0.58, 0.2], [0.5, 0.42, 0.24], [0.67, 0.56, 0.2], [0.5, 0.65, 0.2]] as const) { g.beginPath(); g.arc(x * w, y * w, r * w + grow, 0, 7); g.fill() }
    }
  }),
  dot: gradient((g, w) => { g.fillStyle = '#fff'; g.fillRect(w * 0.2, w * 0.32, w * 0.6, w * 0.36) }, 32, 32),
}
const words = new Map<string, THREE.Texture>()
/** A word as a picture. Null until its font is there. */
export function word(text: string, color: string, size: number): THREE.Texture | null {
  if (!document.fonts.check('80px Chango')) return null
  let t = words.get(text)
  if (!t) words.set(text, t = gradient((g, w, h) => {
    g.font = `${size}px Chango, sans-serif`
    g.textAlign = 'center'; g.textBaseline = 'middle'
    g.lineJoin = 'round'; g.lineWidth = size * 0.24; g.strokeStyle = ink
    g.strokeText(text, w / 2, h / 2)
    g.fillStyle = color
    g.fillText(text, w / 2, h / 2)
  }, 512, 256))
  return t
}

type Options = { life: number; from: number; to: number; wide: number; move: [number, number, number]; fall: number; spin: number; spin0: number; front: boolean; color: string }
const flying: { s: THREE.Sprite; age: number; o: Options }[] = [], group = new THREE.Group()
export function spawn(map: THREE.Texture | null, x: number, y: number, z: number, given: Partial<Options>) {
  // With less motion only the words stay
  if (!map || flying.length > 140 || (calm && !given.front)) return
  const o: Options = { life: 1, from: 0.1, to: 0.3, wide: 1, move: [0, 0, 0], fall: 0, spin: 0, spin0: 0, front: false, color: '#fff', ...given }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: o.color, transparent: true, depthTest: !o.front, depthWrite: false, rotation: o.spin0 }))
  s.position.set(x, y, z)
  s.renderOrder = 5
  s.scale.setScalar(0.001)
  group.add(s)
  flying.push({ s, age: 0, o: calm ? { ...o, move: [0, 0, 0] } : o })
}

let jolt = 0
/** Shake the picture a little */
export const shake = (amount: number) => { jolt = Math.max(jolt, amount) }

export function Effects() {
  const stage = useRef<HTMLElement | null>(null)
  useFrame((_, delta) => {
    const dt = Math.min(0.1, delta)
    for (let i = flying.length; i--;) {
      const f = flying[i]!, { s, o } = f, k = (f.age += dt) / o.life
      if (k >= 1) { group.remove(s); s.material.dispose(); flying.splice(i, 1); continue }
      const size = o.from + (o.to - o.from) * (1 - (1 - k) ** 3)
      s.scale.set(size * o.wide, size, 1)
      o.move = [o.move[0], o.move[1] - o.fall * dt, o.move[2]]
      s.position.set(s.position.x + o.move[0] * dt, Math.max(0.02, s.position.y + o.move[1] * dt), s.position.z + o.move[2] * dt)
      s.material.rotation += o.spin * dt
      s.material.opacity = k < 0.6 ? 1 : (1 - k) / 0.4
    }
    if (calm) return
    jolt *= Math.exp(-dt * 11)
    const el = stage.current ??= document.getElementById('stage'), r = () => (Math.random() * 10 - 5) * jolt
    if (el) el.style.transform = jolt > 0.03 ? `translate(${r()}px,${r()}px)` : ''
  })
  return <primitive object={group} />
}
