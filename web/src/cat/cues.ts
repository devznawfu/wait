// Things that happen at certain moments of a clip, so sound and picture stay together
import type * as THREE from 'three'
import { playSound, type Slot } from '../sound/sound'
import { art, shake, spawn, word } from '../three/effects'

type At = (bone: string, x?: number, y?: number, z?: number) => THREE.Vector3
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const KLANG = [['KLANG!', '#ffd94a'], ['TANG!', '#ff8a5c'], ['PAK!', '#9be38a']] as const

export class Cues {
  private clip = ''; private time = 0; private beat = -1

  update(clip: string, t: number, at: At, model: 'him' | 'her') {
    const before = clip === this.clip && t >= this.time ? this.time : -0.001
    const passed = (m: number) => before < m && t >= m, play = (slot: Slot) => playSound(slot, model)
    const put = (map: THREE.Texture | null, p: THREE.Vector3, o: Parameters<typeof spawn>[4]) => spawn(map, p.x, p.y, p.z, o)
    if (clip === 'wait_tired') {
      if (passed(1.3)) play('snore')
      for (const m of [1.3, 2.1, 2.9]) if (passed(m)) put(word('Z', '#dff0ff', 150), at('head', -0.12, 0.62, 0.1), { life: 2.1, from: 0.1, to: 0.3, wide: 2, move: [-0.12, 0.24, 0], spin: 0.25, spin0: -0.2 })
    }
    if (clip === 'check_failed') {
      if (passed(0.9)) play('sigh')
      if (passed(1.1)) put(word('haaay...', '#f4ead2', 84), at('head', 0.3, 0.5, 0.3), { life: 1.9, from: 0.1, to: 0.24, wide: 2, move: [0.1, 0.12, 0], front: true })
      for (const m of [1, 1.18, 1.36]) if (passed(m)) put(art.puff, at('scream', 0.1, 0, 0.12), { from: 0.04, to: 0.2, move: [0.32, -0.08, 0.1] })
    }
    if (clip === 'celebrate') {
      if (passed(1)) play('scream')
      if (passed(1.14)) {
        shake(1)
        const { x, z } = at('root')
        for (let i = 0; i < 8; i++) spawn(art.puff, x + rnd(-0.2, 0.2), 0.06, z + rnd(0, 0.3), { life: 0.8, from: 0.06, to: 0.24, move: [(i - 3.5) * 0.22, 0.12, rnd(0, 0.3)] })
        for (let i = 0; i < 60; i++) {
          spawn(art.dot, x + rnd(-1.5, 1.5), rnd(1.7, 2.5), z + rnd(-0.5, 0.7), {
            life: rnd(2.2, 4), from: 0.05, to: 0.05, color: ['#f2c230', '#4fa968', '#e0654a', '#8fc7da', '#fff'][i % 5]!,
            move: [rnd(-0.2, 0.2), rnd(-0.5, -0.2), 0], fall: 0.12, spin: rnd(-7, 7), spin0: rnd(0, 6),
          })
        }
      }
    }
    const beat = clip === 'celebrate_loop' ? Math.floor(t * 4) : -1
    if (beat >= 0 && beat !== this.beat) {
      shake(0.55)
      play('clang')
      const { x, y, z } = at('pot', -0.1, 0.03, 0.12), side = beat % 4 === 1 ? -1 : 1
      spawn(art.star, x, y, z, { life: 0.2, from: 0.12, to: 0.3, spin0: rnd(0, 6), front: true })
      spawn(art.ring, x, y, z - 0.65, { life: 0.9, from: 0.5, to: 2.3, spin0: rnd(0, 6) })
      if (beat % 2 === 0) spawn(art.ring, x, y + 0.35, z - 0.65, { life: 0.8, from: 0.6, to: 1.7, spin0: rnd(0, 6), color: '#ffb7a0' })
      else {
        const [text, color] = KLANG[Math.floor(Math.random() * 3)]!
        put(word(text, color, 96), at('pot', side * 0.5, rnd(0.05, 0.25), 0.35), { life: 0.95, from: 0.16, to: 0.46, wide: 2, move: [side * 0.2, 0.4, 0], spin0: rnd(-0.3, 0.3), front: true })
      }
    }
    this.beat = beat; this.clip = clip; this.time = t
  }
}
