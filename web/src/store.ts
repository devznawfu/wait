import { useSyncExternalStore } from 'react'
import { empty, reduce, type Action, type World } from './world/world'

let world: World = empty
const listeners = new Set<() => void>()

export const getWorld = () => world
export function dispatch(action: Action) {
  const next = reduce(world, action)
  if (next === world) return
  world = next
  for (const l of listeners) l()
}
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** The world changes every frame, so pick something small: a string, number or boolean */
export const useWorld = <T extends string | number | boolean | null | undefined>(pick: (w: World) => T): T =>
  useSyncExternalStore(subscribe, () => pick(world))

export const ME = 'me'
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// Storage can be blocked, which is fine
export const recall = (k: string) => { try { return localStorage.getItem('wait.' + k) } catch { return null } }
export const remember = (k: string, v: string) => { try { localStorage.setItem('wait.' + k, v) } catch { /* not kept */ } }
