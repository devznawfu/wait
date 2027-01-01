// What a cat can say. Jokes about the downtime, never about a named person or staff.
export const lines = [
  'still down', 'haaay', 'F5 F5 F5', 'may slot pa ba?', 'brb class', 'is it just me?',
  'one more refresh', 'gg', 'nice move', 'pahinga muna', 'good luck!', "IT'S UP",
]
export const TAKEN = 'ay, may tao', LOCKED = 'locked pa'

/** Letters per second, and how long the bubble stays after the last one */
const PACE = 13, STAY = 1.8
export const spokenFor = (text: string) => text.length / PACE + STAY

/** How far the mouth is open, 0 to 1, this many seconds into a line */
export function mouthAt(text: string, seconds: number): number {
  const letter = text[Math.floor(seconds * PACE)] ?? ''
  return /[ao]/i.test(letter) ? 1 : /[eiu\d]/i.test(letter) ? 0.7 : /[a-z]/i.test(letter) ? 0.28 : 0
}
