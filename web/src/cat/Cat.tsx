import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { calm, getWorld, useWorld } from '../store'
import { castShadow } from '../three/shadow'
import { mouthAt } from '../world/lines'
import { spotOf, type Cat as Record_, type Look } from '../world/world'
import { Gaze, rollEyes } from './eyes'
import { models, textureOf } from './looks'

const FADE = 0.2, ONCE = new Set(['sit_down', 'shrug'])
/** In the `wait` clip the body itself is turned this far toward the old computer */
const WATCHING = 0.95

/** The clips for what a cat is doing: played once in order, then the last one loops */
function clipsFor(cat: Record_): string[] {
  if (cat.doing === 'walk') return ['walk']
  if (cat.doing === 'shrug') return ['shrug', 'idle_stare']
  if (cat.doing === 'use') return spotOf(cat)?.kind === 'computer' ? ['sit_down', 'sit_type'] : ['wait']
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
    root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      o.frustumCulled = false
      if (o.material.map) skin = o.material = o.material.clone()
    })
    castShadow(root)
    const bone = (name: string) => root.getObjectByName(name)!
    return {
      root, skin, mixer: new THREE.AnimationMixer(root), playing: '', queue: [] as string[], action: null as THREE.AnimationAction | null,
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
  useEffect(() => () => { cat.mixer.stopAllAction(); cat.skin.dispose() }, [cat])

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
      if (last && last !== next) next.crossFadeFrom(last, FADE, false)
    }
    const clips = clipsFor(now), wanted = clips.join()
    if (wanted !== cat.playing) {
      cat.playing = wanted
      cat.queue = clips.slice(1)
      start(clips[0]!)
    } else if (cat.queue.length && cat.action && cat.action.time >= cat.action.getClip().duration) start(cat.queue.shift()!)

    // Small movements on top of the clip, taken back before the next frame
    cat.undo()
    cat.mixer.update(dt)
    const { head, lips } = cat, q = head.quaternion.clone(), s = lips.scale.clone()
    cat.undo = () => { head.quaternion.copy(q); lips.scale.copy(s) }

    const said = now.says ? getWorld().time - now.says.at : 0, open = now.says ? mouthAt(now.says.text, said) : 0
    cat.mouth += (open - cat.mouth) * (1 - Math.exp(-dt * 26))
    if (cat.mouth > 0.03) {
      if (!calm) {
        head.rotateX(-0.1 * cat.mouth)
        head.rotateZ(0.05 * Math.sin(performance.now() / 130) * cat.mouth)
      }
      lips.scale.set((0.5 + 0.2 * cat.mouth) * 1000, (0.12 + 0.7 * cat.mouth) * 1000, 800)
    }

    // Eyes, and the bubble above the head
    head.getWorldPosition(place)
    const headTop = place.y + 0.64
    place.y += 0.3
    place.project(camera)
    const at = { x: (place.x + 1) / 2 * size.width, y: (1 - place.y) / 2 * size.height }
    cat.gaze.update(performance.now(), dt, spot?.kind === 'watch' ? WATCHING : root.rotation.y, at, !!spot, !!now.says)
    rollEyes(cat.pupils, cat.gaze.x, cat.gaze.y)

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
  return <primitive object={cat.root} />
}
