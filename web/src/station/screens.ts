// What the old computer and the TV draw
import { dev, live, now } from '../status/live'
import { when, type Screen } from '../status/status'

type G = CanvasRenderingContext2D
const write = (g: G, text: string, x: number, y: number, size: number, color: string, font = `800 ${size}px Nunito, sans-serif`) => { g.fillStyle = color; g.font = font; g.fillText(text, x, y) }

const screens: Record<Screen, (g: G, t: number) => void> = {
  buffering(g, t) {
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, on = ((t * 10 - i) % 10 + 10) % 10 / 10
      g.fillStyle = `rgba(190,240,205,${0.15 + 0.85 * on ** 2})`
      g.beginPath(); g.arc(256 + Math.cos(a) * 62, 165 + Math.sin(a) * 62, 12, 0, 7); g.fill()
    }
    write(g, 'Loading ISMIS' + '.'.repeat(t * 2 % 4), 256, 300, 36, '#bef0cd')
  },
  error(g) {
    const d = live.state.data, code = /^HTTP (\d+)$/.exec(d?.detail ?? '')?.[1]
    write(g, code ?? 'NOPE', 256, 175, 130, '#ff9d8a')
    write(g, 'ISMIS is still down', 256, 245, 36, '#ffd9cf')
    write(g, code ? 'Try again, I guess' : d?.detail ?? '', 256, 300, 28, '#c99f95')
  },
  asleep(g, t) {
    write(g, 'z'.repeat(1 + t % 3), 256, 170, 110, '#8fa9c9')
    write(g, 'The checker is asleep', 256, 250, 36, '#dcebe1')
    write(g, 'so nobody knows', 256, 295, 28, '#8fa79a')
  },
  up(g, t) {
    const { shot } = live
    if (shot) {
      g.drawImage(shot.image, 0, 56, 512, 512 * shot.image.naturalHeight / shot.image.naturalWidth)
      g.fillStyle = '#2f8350'; g.fillRect(0, 0, 512, 64); g.fillRect(0, 334, 512, 50)
      write(g, "IT'S UP", 256, 47, 46, '#fff')
      return write(g, 'Picture from ' + when(shot.takenAt, now()), 256, 367, 26, '#eaffc2')
    }
    g.fillStyle = t * 2 % 1 < 0.5 ? '#2f8350' : '#3da866'
    g.fillRect(0, 0, 512, 384)
    write(g, "IT'S UP", 256, 200, 118, '#fff')
    write(g, 'GO GO GO', 256, 280, 54, '#eaffc2')
  },
}
/** 512 x 384 */
export function drawComputer(g: G, t: number) {
  g.fillStyle = '#16241f'; g.fillRect(0, 0, 512, 384)
  g.textAlign = 'center'
  screens[live.screen()](g, t)
  g.fillStyle = 'rgba(0,0,0,.13)'
  for (let y = 0; y < 384; y += 6) g.fillRect(0, y, 512, 2)
  const roll = t * 70 % 520 - 130, shine = g.createLinearGradient(0, roll, 0, roll + 130)
  shine.addColorStop(0, 'rgba(255,255,255,0)'); shine.addColorStop(0.9, 'rgba(255,255,255,.1)'); shine.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = shine; g.fillRect(0, roll, 512, 130)
  const edge = g.createRadialGradient(256, 192, 150, 256, 192, 330)
  edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,.55)')
  g.fillStyle = edge; g.fillRect(0, 0, 512, 384)
}

/** 640 x 360. The queue sign of the old office lives on here. */
export function drawTv(g: G) {
  const screen = live.screen(), d = live.state.data, since = d ? 'since ' + when(d.since, now()) : ''
  const down = d?.status === 'DOWN' && screen !== 'asleep'
  const [band, title, sub] = screen === 'up' ? ['#2f8350', 'ISMIS IS UP', since] : screen === 'asleep' ? ['#41557a', 'NOBODY KNOWS', 'the checker is asleep']
    : down ? ['#a33b22', 'ISMIS IS DOWN', since] : ['#4b4038', 'ONE MOMENT', 'asking the checker']
  g.fillStyle = '#1c1412'; g.fillRect(0, 0, 640, 360)
  g.fillStyle = band!; g.fillRect(0, 0, 640, 142)
  g.textAlign = 'center'
  write(g, title!, 320, 72, 54, '#fff', '54px Chango, sans-serif')
  write(g, dev ? 'made-up data, for testing' : sub!, 320, 120, 36, '#fff')
  write(g, 'NOW SERVING', 320, 190, 32, '#f3e3c0')
  const up = screen === 'up'
  write(g, up ? 'ALL!!' : '0001', 320, 284, 96, up ? '#7dff9c' : '#ff6a4d', '800 100px Nunito, sans-serif')
  write(g, up ? 'please do not run' : 'Your number: 4812', 320, 336, 32, '#f3e3c0')
}
