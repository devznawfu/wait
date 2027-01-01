import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { drawComputer, drawTv } from '../station/screens'
import { screenBox } from '../station/popup'
import { live } from '../status/live'
import { moodOf } from '../status/status'
import { calm } from '../store'
import { gradient } from '../three/effects'
import { light, tinted, updateLight } from '../three/light'
import { castShadow } from '../three/shadow'
import { usePicture, type Draw } from '../three/picture'
import lab from './lab.json'

const pen = (g: CanvasRenderingContext2D, color: string, width = 5) => { g.strokeStyle = g.fillStyle = color; g.lineWidth = width; g.lineCap = g.lineJoin = 'round' }
const path = (g: CanvasRenderingContext2D, ...p: [number, number][]) => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.stroke() }
const say = (g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tilt = 0) => {
  g.save(); g.translate(x, y); g.rotate(tilt); g.font = `800 ${size}px Nunito, sans-serif`; g.textAlign = 'center'; g.fillText(text, 0, 0); g.restore()
}
const BLUE = '#3f6ea3', RED = '#c4553f', GREEN = '#3f8a5a'

/** The only flowchart this school needs */
const flowchart: Draw = (g, w, h) => {
  g.fillStyle = '#f7f4ea'; g.fillRect(0, 0, w, h)
  pen(g, '#e4dfcf', 26); path(g, [90, 330], [330, 300]); path(g, [560, 70], [700, 90]) // badly wiped
  pen(g, BLUE)
  g.strokeRect(70, 60, 220, 80); say(g, 'open portal', 180, 110, 34)
  path(g, [290, 100], [380, 100], [362, 86]); path(g, [380, 100], [362, 114])
  path(g, [510, 36], [630, 100], [510, 164], [390, 100], [510, 36]); say(g, 'is it up?', 510, 111, 34)
  pen(g, RED); path(g, [510, 164], [510, 250], [496, 232]); path(g, [510, 250], [524, 232]); say(g, 'no', 548, 215, 32)
  g.strokeRect(405, 255, 210, 76); say(g, 'refresh', 510, 304, 36)
  path(g, [405, 293], [180, 293], [180, 145], [166, 163]); path(g, [180, 145], [194, 163])
  pen(g, GREEN); path(g, [630, 100], [720, 100], [702, 86]); path(g, [720, 100], [702, 114]); say(g, 'yes', 672, 84, 30)
  say(g, '???', 768, 114, 44, 0.08)
  pen(g, '#1d1512'); say(g, 'DO NOT ERASE', 180, 440, 40, -0.04); path(g, [55, 462], [305, 452])
}
const scribbles: Draw = (g, w, h) => {
  g.fillStyle = '#f7f4ea'; g.fillRect(0, 0, w, h)
  pen(g, '#e4dfcf', 30); path(g, [420, 380], [740, 360]); path(g, [60, 90], [200, 120])
  pen(g, BLUE); say(g, 'while (down) {', 210, 90, 38); say(g, 'wait();', 230, 142, 38); say(g, '}', 90, 194, 38)
  pen(g, RED, 4); g.beginPath(); g.ellipse(228, 130, 88, 34, -0.05, 0, 7); g.stroke(); say(g, 'homework', 300, 205, 28, -0.08)
  // A chart of hope over time
  pen(g, '#1d1512'); path(g, [470, 50], [470, 290], [780, 290]); say(g, 'hope', 530, 62, 28); say(g, 'time', 745, 326, 28)
  pen(g, GREEN, 7); path(g, [475, 85], [540, 110], [575, 170], [620, 160], [665, 240], [720, 262], [775, 284])
  // and a cat
  pen(g, '#1d1512', 6); path(g, [120, 345], [130, 290], [165, 318], [215, 318], [250, 290], [260, 345])
  g.beginPath(); g.ellipse(190, 372, 76, 58, 0, 0, 7); g.stroke()
  for (const x of [162, 218]) { g.beginPath(); g.arc(x, 362, 8, 0, 7); g.fill() }
  path(g, [176, 392], [190, 384], [204, 392]); path(g, [60, 368], [105, 374]); path(g, [60, 396], [105, 390]); path(g, [320, 368], [275, 374]); path(g, [320, 396], [275, 390])
}
const doorSign: Draw = (g, w, h) => {
  g.fillStyle = '#f7f1e1'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#1a100d'; g.textAlign = 'center'
  g.font = '44px Chango, sans-serif'; g.fillText('LOUNGE', w / 2, 52)
  g.font = '800 27px Nunito, sans-serif'; g.fillText('opening soon', w / 2, 88)
}
const gltf = (file: string) => useLoader(GLTFLoader, file).scene
/** Screens glow by themselves, so the light of the room leaves them alone */
const GLOWS = new Set(['tube', 'sky_note', 'glass', 'code_a', 'code_b', 'code_c', 'led', 'screen'])
const beam = gradient((g, w, h) => {
  for (let y = 0; y < h; y++) {
    const half = w * (0.27 + 0.2 * y / h), x = g.createLinearGradient(w / 2 - half, 0, w / 2 + half, 0), a = 0.55 * (1 - y / h) ** 1.3
    x.addColorStop(0, 'rgba(255,248,220,0)'); x.addColorStop(0.2, `rgba(255,248,220,${a})`); x.addColorStop(0.8, `rgba(255,248,220,${a})`); x.addColorStop(1, 'rgba(255,248,220,0)')
    g.fillStyle = x; g.fillRect(0, y, w, 1)
  }
})
const soft = gradient((g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.42)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, w, w)
})
const GLOW = { asleep: '#7f93b8', buffering: '#8fe6b4', error: '#ff8c74', up: '#6dff9a' }
const corner = new THREE.Vector3(), bounds = new THREE.Box3()

export function Lab() {
  const room = gltf('/lab.glb'), old = gltf('/monitor.glb')
  const computer = usePicture(nothing, 512, 384), tv = usePicture(drawTv, 640, 360)
  const pictures = {
    board_0: usePicture(flowchart, 860, 480), board_1: usePicture(scribbles, 860, 480), door_sign: usePicture(doorSign, 400, 110), screen: computer, tv,
  }
  const parts = useMemo(() => {
    const named: Record<string, THREE.MeshBasicMaterial> = {}, all = new Set<THREE.MeshBasicMaterial>()
    for (const root of [room, old]) {
      if (!root.userData.shaded) { castShadow(root); root.userData.shaded = true }
      root.traverse(o => {
        const m = o instanceof THREE.Mesh && o.material as THREE.MeshBasicMaterial
        if (!m || !m.name) return
        named[m.name] ??= m
        if (!GLOWS.has(m.name)) all.add(m)
      })
    }
    return { named, all: [...all], screen: old.getObjectByName('screen')!, hour: room.getObjectByName('hand_hour')!, minute: room.getObjectByName('hand_minute')! }
  }, [room, old])
  useEffect(() => {
    for (const [name, material] of Object.entries(pictures)) ((room.getObjectByName(name) ?? old.getObjectByName(name)) as THREE.Mesh).material = material
    const out = [...parts.all, pictures.board_0, pictures.board_1, pictures.door_sign].map(tinted)
    return () => out.forEach(f => f())
  }, [parts, ...Object.values(pictures)])

  const cone = useRef<THREE.MeshBasicMaterial>(null), pool = useRef<THREE.MeshBasicMaterial>(null), halo = useRef<THREE.Mesh>(null), spill = useRef<THREE.MeshBasicMaterial>(null)
  const drawn = useRef({ at: -1, tv: '' })
  useFrame(({ camera, clock, size }, delta) => {
    const t = clock.elapsedTime, screen = live.screen()
    updateLight(moodOf(live.state), t, Math.min(0.1, delta))
    const dark = light.lamp * 1.25 * (1.5 - light.level * 0.5), glow = halo.current!.material as THREE.MeshBasicMaterial
    cone.current!.opacity = (0.1 + 0.42 * light.lamp) * light.level
    pool.current!.opacity = (0.06 + 0.24 * light.lamp) * light.level
    glow.color.set(GLOW[screen]); spill.current!.color.set(GLOW[screen])
    glow.opacity = 0.08 + 0.34 * dark
    spill.current!.opacity = 0.05 + 0.3 * dark
    halo.current!.quaternion.copy(camera.quaternion)
    parts.named.tube!.color.set('#fffdf0').multiplyScalar(0.25 + 0.75 * light.level)
    parts.named.sky_note!.color.copy(light.sky)

    // The visitor's own time
    const d = new Date(), minutes = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
    parts.minute.rotation.z = -minutes / 60 * Math.PI * 2
    parts.hour.rotation.z = -minutes / 720 * Math.PI * 2

    // Pictures: the computer moves, the TV changes only with the news
    const redraw = (m: THREE.MeshBasicMaterial, draw: (g: CanvasRenderingContext2D) => void) => {
      draw((m.map as THREE.CanvasTexture<HTMLCanvasElement>).image.getContext('2d')!)
      m.map!.needsUpdate = true
    }
    if (t - drawn.current.at > (calm ? 1 : 0.05)) { drawn.current.at = t; redraw(computer, g => drawComputer(g, calm ? 0.3 : t)) }
    const news = [screen, live.state.data?.since, document.fonts.check('54px Chango')].join()
    if (news !== drawn.current.tv) { drawn.current.tv = news; redraw(tv, drawTv) }

    bounds.setFromObject(parts.screen).expandByScalar(0.05)
    const xs: number[] = [], ys: number[] = []
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z).project(camera)
      xs.push((corner.x + 1) / 2 * size.width); ys.push((1 - corner.y) / 2 * size.height)
    }
    Object.assign(screenBox, { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) })
  })
  const { crt, lamp } = lab, add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
  return <>
    <primitive object={room} />
    <primitive object={old} position={[crt.x, 0, crt.z]} rotation-y={crt.turn} />
    <mesh position={[lamp.x, 1.78, lamp.z]}><planeGeometry args={[2.6, 1.9]} /><meshBasicMaterial ref={cone} map={beam} {...add} /></mesh>
    <mesh position={[lamp.x, 0.004, lamp.z + 1.2]} rotation-x={-Math.PI / 2}><planeGeometry args={[4.6, 3.4]} /><meshBasicMaterial ref={pool} map={soft} color="#fff3cf" {...add} /></mesh>
    <mesh ref={halo} position={[crt.x - 0.06, 0.68, crt.z + 0.2]}><planeGeometry args={[1.9, 1.7]} /><meshBasicMaterial map={soft} {...add} /></mesh>
    <mesh position={[crt.x - 0.28, 0.005, crt.z + 0.48]} rotation-x={-Math.PI / 2}><planeGeometry args={[1.5, 1]} /><meshBasicMaterial ref={spill} map={soft} {...add} /></mesh>
  </>
}
const nothing: Draw = () => {}
