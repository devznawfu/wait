# Cat lounge: three rooms

Status: waiting for approval. Covers the **solo** version: one visitor, three rooms. Live visitors
get their own spec, but the choices here must not block them.

## Goal

Turn the one-room waiting page into a place where the visitor *is* a cat, in three rooms based on
real campus rooms. The ISMIS checker stays fully working, as one spot in the laboratory. There must be
a reason to visit when ISMIS is fine, and something to share when it is not.

Not in this spec: other visitors, chat, accounts, a database, the falling-blocks game, accessories.

## What the visitor does

1. Opens the site, picks a cat and a fur color, presses START.
2. Walks by tapping the floor or with the arrow keys. Tapping a spot walks there and uses it.
3. Goes through doors to change rooms. Each door has a label.
4. Opens a small menu to emote or say a preset line, which appears in a speech bubble.

`/` opens in the laboratory until the comfy lounge exists, then in the lounge. `/?room=lab` opens a
room directly, so people who only want ISMIS are one tap away. The choice of cat is remembered.

## Rooms

All rooms are seen from the front, like a dollhouse, in the current flat cartoon style with dark
outlines. The camera does not turn. On a wide screen the whole room fits. On a phone the camera follows the cat sideways.

| | Laboratory | Comfy lounge | Classroom |
|---|---|---|---|
| Look | Cream walls, dark skirting, light wood floor, rows of dark desks, black monitors, tangled cables, padded black chairs, whiteboards with scribbles | Sofa, beanbags, rug, low table, plants, string lights, warm color | Yellow front wall, TV between two whiteboards, dark door under high windows, black-framed windows with blinds, trees, window aircon, light tables, black plastic chairs |
| Spots | ISMIS station, 3 PC seats, door | Sofa (3 seats), 2 beanbags, nap rug, 2 doors | Chess table (2 seats), 4 seats, door |
| Joke | One ancient CRT nobody has replaced | The sofa has a cat-shaped dent | One ceiling panel is missing |

The lounge is the middle room: laboratory on one side, classroom on the other. We have no photo of a
real lounge, so its look is invented.

Photos are reference for rooms only. No person in them becomes a character, the photos stay out of
the repo and the site, and there is no university name or seal on screens, walls or uniforms.

### The ISMIS station

Everything on today's page moves here unchanged: CRT, terminal log, screenshot, history window,
getting more unhinged with time, the sigh, the 0-30 second stagger, the scream and kaldero, the
background-tab alarm. The cat stands at it, so all eight existing clips still fit. Waiting only
counts while standing there.

### Every room knows

Each room has a TV showing the current status. When this visitor's celebration starts:

- At the station: today's full celebration.
- In the laboratory but elsewhere, or in another room: the TV changes, the cat jumps up and bangs its
  kaldero where it is. From another room there is also a muffled clang first.

The status line in the page header stays visible in every room.

### Chess

Play the computer at three levels. Real rules, including castling, en passant and promotion. Tap a
piece, tap a square, on a flat board that opens over the scene. The cat sits in a thinking pose. The
game survives leaving the table, until the page closes. Playing other people comes with live visitors.

## Cats

- **Colors:** 6 fur palettes per model, so 12 looks.
- **New clips:** `walk`, `sit_down`, `sit`, `sit_type`, `sit_think`, `nap`, `wave`, `shrug`. Legs are
  single stiff bones, so walking is a waddle and sitting is with legs straight out.
- **Talking:** when a cat says a line, its mouth moves with the letters while the speech bubble is up, and
  its head bobs a little. This works for every cat, in any pose. With the mic, the visitor's own cat still
  follows the loudness of the voice.
- **Eyes:** they follow the pointer while it moves. Otherwise each cat glances around on its own timing,
  mostly back at the visitor, and later at whoever is talking.
- **Poking, following the pointer and "Talk to the cat"** keep working in every room.
- **Computer cats:** at most 2 per room, from the lounge phase on. They wander, sit, nap and use preset
  lines. They wear a "BOT" name tag and never count as visitors, so the site does not fake a crowd.

### Weight

| | Now | Target |
|---|---|---|
| Triangles per cat | 84k and 112k | 12k at most, outline included |
| Draw calls per cat | 27 and 31, plus shadow | 3, shadow included |
| Cat download, compressed | 1.1 and 1.7 MB | 0.5 MB at most |
| Room | 15k triangles | 40k triangles, 60 draw calls at most |
| First visit, all files | about 1.7 MB and up | 2.5 MB at most |

Draw calls drop by merging all parts into one mesh with a color number per vertex, looked up in a small
palette. That is also what makes fur colors cheap.

## Preset lines

Emotes: wave, shrug, sigh, nap, bang pot. Lines, in one file so they are easy to change:
"still down", "haaay", "F5 F5 F5", "may slot pa ba?", "brb class", "is it just me?", "one more refresh",
"gg", "nice move", "pahinga muna", "good luck!", "IT'S UP". Never anything about a named person or staff.

## How it is built

`web/` becomes a Vite project: React, TypeScript, Tailwind, React Three Fiber, as `CLAUDE.md` planned,
plus Vitest for tests. Three.js and the fonts are bundled, so the site stops depending on two CDNs.
No state library and no helper library for the 3D part.

| Unit | Does | Knows nothing about |
|---|---|---|
| `status/` | `status.mjs` and `live.mjs`, moved to TypeScript with their tests | 3D, rooms |
| `world/` | Pure rules: rooms, spots, doors, where cats may walk, path finding, `reduce(world, action)` | React, three.js |
| `cat/` | One cat: model, palette, clips, gaze, poke, bubble | rooms, status |
| `rooms/` | One file per room: model, spots, moving parts | other rooms |
| `station/`, `chess/` | What opens when a spot is used | each other |
| `sound/` | Volume, uploaded sounds, built-in sounds, talking | 3D |

**Made for live visitors later:** every cat, yours or a bot, is the same small plain record:
`{ id, look, room, x, z, facing, doing, spot, says }`. It changes only through actions such as
`walkTo`, `use`, `say`, `leave`. A server can later send the same actions. Nothing may assume there is
only one cat.

**Data flow:** tap -> action -> `reduce` -> world -> cats and rooms draw it. Status comes in separately
from `status/` and is shared by all rooms.

**Loading:** the app and the chosen cat first, then the current room. A door loads the next room behind
a short fade. Rooms already visited stay in memory.

**Serving:** the `web` container builds the site and serves it with the same nginx rules. No new
container, API, database or WebSocket in this spec.

**Switching over:** the new site lives at `/next/` until the laboratory does everything today's page
does. Then it takes over `/` and the old page is deleted. `?dev` and its state buttons stay.

## When things go wrong

| Problem | What happens |
|---|---|
| No WebGL, or the 3D part fails | Picture plus the real status text, as today |
| A room fails to load | Stay in the current room, say so, offer to try again |
| Checker stopped | TVs and CRT say it is asleep, as today |
| Spot already taken | The cat walks up, shrugs and stays standing |
| Reduced motion | The cat fades to where it is going instead of walking. No shake, flicker or flying effects |
| Keyboard or screen reader | Every spot, door, emote and line is also a real button in a list |

## Testing

- Unit tests: world rules (walls block, paths reach every spot, a seat holds one cat, doors lead back),
  status rules (existing 12), chess rules (known positions, move counts) and that the computer only
  makes legal moves.
- Model check, run after every generation: triangles, draw calls, clip names and file size against the
  table above.
- Browser check of every room, spot and status at phone, desktop and landscape sizes, with mocked
  status. Never repeated tests against the real ISMIS.
- Needs the owner: a real low-end phone, a real microphone, and whether it feels good.

## Order

Each step is usable on its own and gets its own plan and approval.

1. **Laboratory**
   a. Lighter cats with palettes and the new clips, checked against today's look side by side
   b. New app at `/next/` with walking, and the laboratory
   c. ISMIS station, TV, sounds, talking; compare with the old page; switch over
2. **Comfy lounge:** doors, lounge, computer cats, emotes and preset lines
3. **Classroom:** room, then chess
4. **Live visitors:** separate spec

## Needs approval with this spec

- New packages: `react`, `react-dom`, `three`, `@react-three/fiber`, `vite`, `typescript`,
  `tailwindcss`, `vitest`. For chess, `chess.js` for the rules; the computer opponent is ours.
- `bpy`, `scikit-image` and `numpy` on the development computer, in a separate environment outside the
  repo, to regenerate models.
- Changes to `CLAUDE.md` at step 1c: the site is rooms instead of one page, and where each file lives.
  These rules stay: browsers never contact ISMIS, the 60-second interval, no ISMIS credentials, the
  staggered alert, voice never leaves the browser, no live server until its own spec.

## Risks

- **The lighter cats may lose their charm.** They are the heart of the site, so 1a ends with a side by
  side comparison to approve before anything is built on them.
- **The rewrite could drop small things** the old page does. A checklist made from the old page must be
  complete before switching over.
- **Three rooms can feel empty.** Bots help a little now. Live visitors, door counts and filling one
  room first are for the next spec.
