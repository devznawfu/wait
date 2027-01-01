// Talk to the cat: it listens, waits for you to finish, then says it back in a cat voice. The recording only
// ever lives in this page's memory and is dropped after playback. It is never sent, stored or transcribed.
import { useSyncExternalStore } from 'react'
import { getWorld, ME } from '../store'
import { hold, openAudio } from './sound'

type Phase = 'off' | 'listening' | 'hearing' | 'speaking'
let phase: Phase = 'off', problem = '', found = false
let chunks: Float32Array[] = [], lead: Float32Array[] = [], size = 0, calm = 0, floor = 0.004
let stream: MediaStream | null = null, source: MediaStreamAudioSourceNode | null = null, tap: ScriptProcessorNode | null = null
let playing: AudioBufferSourceNode | null = null, meter: AnalyserNode | null = null
const samples = new Float32Array(512), listeners = new Set<() => void>()
const loudness = (b: Float32Array) => Math.sqrt(b.reduce((s, v) => s + v * v, 0) / b.length)
const changed = () => { for (const l of listeners) l() }
const become = (p: Phase) => { phase = p; changed() }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const talkPhase = () => phase
export const useTalk = () => ({
  on: useSyncExternalStore(subscribe, () => phase !== 'off'), problem: useSyncExternalStore(subscribe, () => problem),
  possible: useSyncExternalStore(subscribe, () => found),
})
/** How loud the cat is talking right now, 0 to 1 */
export function talkLevel(): number {
  if (!meter) return 0
  meter.getFloatTimeDomainData(samples)
  return Math.min(1, loudness(samples) * 4.5)
}

// No button where there is no microphone to use, or no HTTPS
async function findMic() {
  try { found = !!navigator.mediaDevices?.getUserMedia && (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'audioinput') } catch { found = false }
  changed()
}
findMic()
navigator.mediaDevices?.addEventListener?.('devicechange', findMic)
addEventListener('visibilitychange', () => { if (document.hidden) stopTalking() })

let asking = false
export async function startTalking() {
  if (asking || phase !== 'off') return
  asking = true
  const { audio } = openAudio()
  problem = ''
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    problem = (e as Error).name === 'NotFoundError' ? 'No microphone found on this device.' : 'The microphone is not available. If you just allowed it, press the button again.'
    return changed()
  } finally { asking = false }
  // They may have left the tab while the browser was asking
  if (document.hidden) { stream.getTracks().forEach(t => t.stop()); stream = null; return }
  const mute = audio.createGain()
  mute.gain.value = 0
  source = audio.createMediaStreamSource(stream)
  tap = audio.createScriptProcessor(2048, 1, 1)
  source.connect(tap).connect(mute).connect(audio.destination)
  chunks = []; lead = []; size = 0; calm = 0; floor = 0.004
  tap.onaudioprocess = e => hear(new Float32Array(e.inputBuffer.getChannelData(0)), audio)
  stream.getTracks()[0]!.onended = stopTalking
  hold(true)
  become('listening')
}
export function stopTalking() {
  if (phase === 'off') return
  tap!.onaudioprocess = null
  source!.disconnect(); tap!.disconnect()
  stream!.getTracks().forEach(t => t.stop())
  try { playing?.stop() } catch { /* already done */ }
  chunks = []; lead = []; stream = null; playing = null; meter = null
  hold(false)
  become('off')
}
function hear(block: Float32Array, audio: AudioContext) {
  const loud = loudness(block), seconds = block.length / audio.sampleRate
  if (phase === 'listening') {
    lead = [...lead, block].slice(-6) // keep the start of the first word
    if (loud > Math.max(0.014, floor * 3.2)) { chunks = lead; lead = []; size = 0; calm = 0; become('hearing') }
    else floor += (loud - floor) * 0.05
  } else if (phase === 'hearing') {
    chunks.push(block)
    size += seconds
    calm = loud > Math.max(0.011, floor * 2.2) ? 0 : calm + seconds
    if (calm > 0.65 || size > 9) repeat(audio)
  }
}
function repeat(audio: AudioContext) {
  const said = chunks
  chunks = []
  if (size - calm < 0.12) return become('listening')
  const buffer = audio.createBuffer(1, said.reduce((n, c) => n + c.length, 0), audio.sampleRate), data = buffer.getChannelData(0)
  let i = 0, peak = 0.01
  for (const c of said) { data.set(c, i); i += c.length }
  for (const v of data) peak = Math.max(peak, Math.abs(v))
  const s = audio.createBufferSource(), g = audio.createGain()
  s.buffer = buffer
  s.playbackRate.value = getWorld().cats[ME]?.look.model === 'her' ? 1.62 : 1.4
  g.gain.value = Math.min(12, 0.85 / peak)
  meter = audio.createAnalyser()
  meter.fftSize = 512
  s.connect(g).connect(meter).connect(openAudio().master)
  playing = s
  s.onended = () => {
    if (playing !== s) return
    playing = meter = null
    setTimeout(() => { if (phase === 'speaking') become('listening') }, 250)
  }
  s.start()
  become('speaking')
}
