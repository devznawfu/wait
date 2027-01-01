// Whether the window that pops out of the old computer is open. Hovering opens it for as long as the pointer
// stays; a tap, a key or a click inside keeps it.
import { useSyncExternalStore } from 'react'

let state = { open: false, pinned: false }, closing = 0
const listeners = new Set<() => void>()
/** Where the old computer's screen is on the page, kept up to date by the scene */
export const screenBox = { left: 0, top: 0, right: 0, bottom: 0 }
export const terminal = () => state
export const useTerminal = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => state)
const set = (next: typeof state) => {
  if (next.open === state.open && next.pinned === state.pinned) return
  state = next
  for (const l of listeners) l()
}
export function openTerminal(pin: boolean) { clearTimeout(closing); set({ open: true, pinned: pin || state.pinned }) }
export function closeTerminal() { clearTimeout(closing); set({ open: false, pinned: false }) }
export function leaveTerminal() {
  clearTimeout(closing)
  if (state.open && !state.pinned) closing = window.setTimeout(closeTerminal, 280)
}
export const onScreen = (x: number, y: number) => x > screenBox.left && x < screenBox.right && y > screenBox.top && y < screenBox.bottom
