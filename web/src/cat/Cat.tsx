import { useFrame, useLoader, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { playSound } from '../sound/sound'
import { talkLevel, talkPhase } from '../sound/talk'
import { calm, dispatch, getWorld, ME, useWorld } from '../store'
import { spawn, word } from '../three/effects'
import { tinted } from '../three/light'
import { castShadow } from '../three/shadow'
import { mouthAt } from '../world/lines'
import { spotOf, type Cat as Record_, type Look } from '../world/world'
import { Cues } from './cues'
import { Gaze, rollEyes } from './eyes'
import { models, textureOf } from './looks'
import { closeEye, partAt, pokes, swell } from './pokes'

const FADE = 0.2, ONCE = new Set(['sit_down', 'shrug', 'turn_to_monitor', 'check_failed', 'celebrate'])
/** In the `wait` clip the body itself is turned this far toward the old computer */
const WATCHING = 0.95

const WAITS = { wait: 'wait', tired: 'wait_tired', unhinged: 'wait_unhinged', asleep: 'wait_tired', up: 'celebrate_loop' }

/** The clips for what a cat is doing: played once in order, then the last one loops */
function clipsFor(cat: Record_, was: string): string[] {
  if (cat.doing === 'walk') return ['walk']
  if (cat.doing === 'shrug') return ['shrug', 'idle_stare']
  if (cat.doing === 'cheer') return ['celebrate', 'celebrate_loop']
  if (cat.doing === 'use') {
    if (spotOf(cat)?.kind === 'computer') return ['sit_down', 'sit_type']
    return [...(cat.mood === 'up' ? ['celebrate'] : was === 'watch' ? [] : ['turn_to_monitor']), WAITS[cat.mood]]
  }
  return ['idle_stare']
}

export function Cat({ id }: { id: string }) {
  const model = useWorld(w => w.cats[id]?.look.model) as Look['model'] | undefined
  const fur = useWorld(w => w.cats[id]?.look.fur)
  return model && fur ? <Body key={model} id={id} model={model} fur={fur} /> : null
}

function Body({ id, model, fur }: { id: string; model: Look['model']; fur: string }) {
  const gltf = useLoader(GLTFLoader, models[model].file)
  const coat = useLoader(THREE.TextureLoader, textureOf(model, fur))
  const cat = useMemo(() => {
    const root = clone(gltf.scene)
    let skin!: THREE.MeshBasicMaterial
    const coats: THREE.MeshBasicMaterial[] = []
    root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      o.frustumCulled = false
      o.material = o.material.clone()
      if (o.material.map) skin = o.material
      coats.push(o.material)
    })
    castShadow(root)
    const bone = (name: string) => root.getObjectByName(name)!
    return {
      root, coats, skin, bone, cues: new Cues(), notice: 0, kind: '', sighs: 0, poked: 0, mixer: new THREE.AnimationMixer(root), playing: '', queue: [] as string[], action: null as THREE.AnimationAction | null,
      head: bone('head'), lips: bone('scream'), pupils: [bone('pupil_left'), bone('pupil_right')],
      gaze: new Gaze(), mouth: 0, placed: false, undo: () => {},
    }
  }, [gltf])

  useEffect(() => {
    coat.flipY = false
    coat.colorSpace = THREE.SRGBColorSpace
    coat.needsUpdate = true
    cat.skin.map = coat
    cat.skin.needsUpdate = true
  }, [cat, coat])
  useEffect(() => {
    const out = cat.coats.map(tinted)
    return () => { out.forEach(f => f()); cat.mixer.stopAllAction(); cat.coats.forEach(c => c.dispose()) }
  }, [cat])

  const bubble = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = Object.assign(document.createElement('div'), { className: 'bubble', hidden: true })
    document.getElementById('bubbles')!.append(el)
    bubble.current = el
    return () => el.remove()
  }, [])

  const place = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }, delta) => {
    const now = getWorld().cats[id]
    if (!now) return
    const dt = Math.min(0.1, delta), { root } = cat, spot = now.doing === 'use' ? spotOf(now) : undefined

    // Glide to where the rules say it is, so sitting down and turning are never a jump
    const soft = (rate: number) => calm || !cat.placed ? 1 : 1 - Math.exp(-dt * rate)
    root.position.x += (now.x - root.position.x) * soft(16)
    root.position.z += (now.z - root.position.z) * soft(16)
    root.position.y += ((spot?.lift ?? 0) - root.position.y) * soft(9)
    const turn = now.facing - root.rotation.y
    root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * soft(11)
    cat.placed = true

    // Clips
    const start = (name: string) => {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name)!, last = cat.action
      const next = cat.action = cat.mixer.clipAction(clip)
      next.reset().setLoop(ONCE.has(name) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity).play()
      next.clampWhenFinished = true
      next.timeScale = name === 'walk' ? 1.35 : 1
      if (last && last !== next) name === 'celebrate_loop' ? last.stop() : next.crossFadeFrom(last, name === 'celebrate' ? 0.08 : FADE, false)
    }
    const kind = spot?.kind ?? now.doing, wanted = kind + (kind === 'watch' ? now.mood : '')
    if (wanted !== cat.playing) {
      const clips = clipsFor(now, cat.kind)
      cat.playing = wanted
      cat.kind = kind
      cat.sighs = now.sighs
      cat.queue = clips.slice(1)
      start(clips[0]!)
    } else if (now.sighs !== cat.sighs && !cat.queue.length) {
      cat.sighs = now.sighs
      if (kind === 'watch' && now.mood !== 'up') { start('check_failed'); cat.queue = [WAITS[now.mood]] }
    } else if (cat.queue.length && cat.action && cat.action.time >= cat.action.getClip().duration) start(cat.queue.shift()!)

    // Small movements on top of the clip, taken back before the next frame
    cat.undo()
    cat.mixer.update(dt)
    const { head, lips } = cat, back: (() => void)[] = []
    cat.undo = () => { while (back.length) back.pop()!() }
    /** Changes a bone for this frame only. Angles in degrees. */
    const bend = (b: THREE.Object3D, { turn = 0, nod = 0, tilt = 0, y = 0, scale }: { turn?: number; nod?: number; tilt?: number; y?: number; scale?: [number, number, number] }) => {
      const p = b.position.clone(), q = b.quaternion.clone(), s = b.scale.clone(), rad = Math.PI / 180
      back.push(() => { b.position.copy(p); b.quaternion.copy(q); b.scale.copy(s) })
      if (turn) b.rotateY(turn * rad)
      if (nod) b.rotateX(nod * rad)
      if (tilt) b.rotateZ(-tilt * rad)
      b.position.y += y
      if (scale) b.scale.set(...scale)
    }
    const at = (name: string, x = 0, y = 0, z = 0) => { cat.bone(name).getWorldPosition(place); return place.set(place.x + x, place.y + y, place.z + z) }
    const loud = now.doing === 'cheer' || (kind === 'watch' && now.mood === 'up'), turned = kind === 'watch' && !loud ? WATCHING : root.rotation.y

    // Poked: each part has its own way to complain
    const world = getWorld(), part = now.poked?.part, t = now.poked ? world.time - now.poked.at : Infinity, life = part ? pokes[part].life : 0
    if (part && now.poked!.at !== cat.poked) {
      cat.poked = now.poked!.at
      const { say, color } = pokes[part]
      playSound(part, model)
      const p = at('head', 0.2 + Math.random() * 0.14, 0.4 + Math.random() * 0.15, 0.3)
      spawn(word(say, color, 84), p.x, p.y, p.z, { life: 1.3, from: 0.12, to: 0.36, wide: 2, move: [0.05, 0.2, 0], spin0: Math.random() * 0.3 - 0.15, front: true })
    }
    const k = swell(t, life), phase = id === ME ? talkPhase() : 'off'
    let gape = 0

    // It turns its head to whoever talks to it or pokes it
    cat.notice += ((phase !== 'off' || t < life ? 1 : 0) - cat.notice) * (1 - Math.exp(-dt * 7))
    const away = Math.atan2(Math.sin(turned), Math.cos(turned)) * 180 / Math.PI, look = loud ? 0 : Math.max(-52, Math.min(52, -away)) * cat.notice
    if (Math.abs(look) > 0.5) bend(head, { turn: look })
    if (phase === 'listening' || phase === 'hearing') {
      const ears = phase === 'hearing' ? 1 : 0.5
      bend(head, { tilt: 11 * ears }); bend(cat.bone('ear_left'), { tilt: -9 * ears }); bend(cat.bone('ear_right'), { tilt: 9 * ears })
    }
    if (k > 0) {
      const wob = calm ? 0 : Math.exp(-3.5 * t) * Math.sin(t * 24)
      if (part === 'head') {
        bend(head, { nod: 8 * k, tilt: calm ? 0 : 9 * Math.sin(t * 5) * k })
        for (const s of ['left', 'right']) bend(cat.bone(`blink_${s}`), { scale: closeEye(Math.max(0.02, Math.min(1, k * 1.3))) })
      }
      if (part === 'ear') { bend(cat.bone('ear_left'), { tilt: 26 * wob }); bend(cat.bone('ear_right'), { tilt: -26 * wob }); bend(head, { tilt: -8 * k }) }
      if (part === 'belly') bend(cat.bone('belly'), { scale: [1 + 0.24 * wob, 1 - 0.14 * wob, 1 + 0.24 * wob] })
      if ((part === 'tail' || part === 'feet') && !calm) bend(cat.bone('root'), { y: (part === 'tail' ? 0.2 : 0.07) * Math.sin(Math.PI * Math.min(1, t / 0.4)) })
      if (part === 'tail') { for (let i = 0; i < 5; i++) bend(cat.bone(`tail_${i}`), { tilt: 30 * wob }); gape = k * 0.9 }
      if (part === 'enough') { bend(head, { nod: 5 * k, tilt: calm ? 0 : 2.5 * Math.sin(t * 50) * k }); gape = t < 1.2 ? k * 0.7 : 0 }
      if (part === 'tail' || part === 'enough') for (const b of cat.pupils) bend(b, { scale: [1 - 0.5 * k, 1 - 0.5 * k, 1] })
    }

    const said = now.says ? world.time - now.says.at : 0, open = Math.max(now.says ? mouthAt(now.says.text, said) : 0, phase === 'speaking' ? talkLevel() : 0)
    cat.mouth += (open - cat.mouth) * (1 - Math.exp(-dt * 26))
    if (cat.mouth > 0.03 && !calm && !loud) bend(head, { nod: -6 * cat.mouth, tilt: 3 * Math.sin(performance.now() / 130) * cat.mouth })
    gape = Math.max(gape, cat.mouth * 0.85)
    if (gape > 0.03 && !loud) bend(lips, { scale: [(0.5 + 0.2 * gape) * 1000, (0.12 + 0.85 * gape) * 1000, 800] })
    root.updateMatrixWorld(true)
    cat.cues.update(cat.action!.getClip().name, cat.action!.time, at, model)

    // Eyes, and the bubble above the head
    head.getWorldPosition(place)
    const headTop = place.y + 0.64
    place.y += 0.3
    place.project(camera)
    const face = { x: (place.x + 1) / 2 * size.width, y: (1 - place.y) / 2 * size.height }
    cat.gaze.update(performance.now(), dt, turned + look * Math.PI / 180, face, !!spot, !!now.says || phase !== 'off')
    // The celebration has its own eyes
    for (const b of cat.pupils) b.matrixAutoUpdate = true
    if (!loud) rollEyes(cat.pupils, cat.gaze.x, cat.gaze.y)

    const el = bubble.current
    if (!el) return
    el.hidden = !now.says
    if (now.says) {
      if (el.textContent !== now.says.text) el.textContent = now.says.text
      head.getWorldPosition(place)
      place.y = headTop
      place.project(camera)
      const half = el.offsetWidth / 2 + 8
      const x = Math.max(half, Math.min(size.width - half, (place.x + 1) / 2 * size.width))
      el.style.transform = `translate(${x}px, ${(1 - place.y) / 2 * size.height - 12}px) translate(-50%, -100%)`
    }
  })
  const poke = (e: ThreeEvent<MouseEvent>) => {
    const part = e.delta < 8 && partAt(cat.root, e.camera, e.clientX, e.clientY)
    if (!part) return
    e.stopPropagation()
    dispatch({ type: 'poke', id, part })
  }
  return <primitive object={cat.root}>
    {/* An invisible shape that takes the pokes. It is wide enough for the tail; what misses the cat falls through to the floor. */}
    <mesh visible={false} position={[0, 0.66, 0]} onClick={poke} onPointerMove={e => { document.body.style.cursor = partAt(cat.root, e.camera, e.clientX, e.clientY) ? 'pointer' : '' }} onPointerOut={() => { document.body.style.cursor = '' }}>
      <boxGeometry args={[1.6, 1.4, 1.6]} /><meshBasicMaterial />
    </mesh>
  </primitive>
}
