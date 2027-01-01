// Connects the two halves: what the checker says, and what the visitor's cat does about it
import { playSound } from '../sound/sound'
import { dispatch, getWorld, ME, subscribe } from '../store'
import { listen, live, send } from '../status/live'
import { moodOf } from '../status/status'
import { spotOf } from '../world/world'

const TITLE = document.title
export const atStation = () => { const me = getWorld().cats[ME]; return me?.doing === 'use' && spotOf(me)?.kind === 'watch' }

// The scene stands still in a hidden tab, so the noise has to come from here
function alarm(left = 24) {
  if (!document.hidden || live.state.phase !== 'celebrating' || !left) return
  playSound(left % 8 ? 'clang' : 'scream', getWorld().cats[ME]?.look.model)
  setTimeout(alarm, 500, left - 1)
}

export function direct() {
  let there = false
  const off = subscribe(() => {
    const here = atStation()
    if (here === there) return
    there = here
    send({ type: here ? 'arrive' : 'leave' })
  })
  const mute = listen((now, before) => {
    dispatch({ type: 'feel', id: ME, mood: moodOf(now), sighs: now.sighs })
    document.title = now.phase === 'celebrating' ? 'ISMIS IS UP!' : TITLE
    if (now.phase !== 'celebrating' || before.phase === 'celebrating') return
    dispatch({ type: 'cheer', id: ME })
    if (document.hidden) alarm()
  })
  return () => { off(); mute() }
}
