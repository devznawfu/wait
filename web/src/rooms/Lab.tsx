import { useLoader } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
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
/** Only scenery for now. It must not look like a real status. */
const unplugged: Draw = (g, w, h) => {
  g.fillStyle = '#16241f'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#9fd8b4'; g.textAlign = 'center'
  g.font = '50px Chango, sans-serif'; g.fillText('NOT YET', w / 2, 170)
  g.font = '800 30px Nunito, sans-serif'; g.fillText('still plugging me in', w / 2, 225)
  g.fillStyle = '#2b4339'; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 1)
}

export function Lab() {
  const room = useLoader(GLTFLoader, '/lab.glb').scene, old = useLoader(GLTFLoader, '/monitor.glb').scene
  const pictures = {
    board_0: usePicture(flowchart, 860, 480), board_1: usePicture(scribbles, 860, 480),
    door_sign: usePicture(doorSign, 400, 110), screen: usePicture(unplugged, 512, 384),
  }
  useEffect(() => {
    for (const [name, material] of Object.entries(pictures)) {
      const mesh = (room.getObjectByName(name) ?? old.getObjectByName(name)) as THREE.Mesh
      mesh.material = material
    }
  }, [room, old, ...Object.values(pictures)])
  useEffect(() => {
    for (const root of [room, old]) if (!root.userData.shaded) { castShadow(root); root.userData.shaded = true }
  }, [room, old])
  return <>
    <primitive object={room} />
    <primitive object={old} position={[lab.crt.x, 0, lab.crt.z]} rotation-y={lab.crt.turn} />
  </>
}
