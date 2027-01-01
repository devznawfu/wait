# wait.dcism.org

A joke uptime monitor for ISMIS (https://ismis.usc.edu.ph/), the University of San Carlos
portal that goes down every enrollment. A 3D cat in school uniform stares blankly at the
visitor beside an old CRT in a tired school office. Press the huge START button and it turns to the monitor and waits.
When ISMIS comes up, it spins around, screams and bangs a kaldero. No login.

## Architecture

```
checker (Python) --writes--> shared volume: status.json, log.json, screen.jpg
web (nginx)      --serves--> static React build + /data/ + /sounds/ (read-only mounts)
admin (Flask)    --writes--> sounds volume: sounds.json + uploaded audio; nginx proxies /admin/
```

- `web/`: two sites until the switch. `public/` is the current page, served at `/`. `src/` is the cat lounge
  (Vite, React, TypeScript, Tailwind, React Three Fiber), served at `/next/`. The `web` image builds both.
- `checker/`: Python. `ismis_monitor.py` does one check (and still works alone on a desktop),
  `checker.py` decides the status and writes the files, `screenshot.py` runs Playwright in its own process
- `admin/`: password-protected page to replace the cat's sounds. Built and tested.
- `compose.yaml`: all containers, `restart: unless-stopped`

The admin page is the only dynamic part, and visitors never use it. Apart from it there is no
API, database, WebSocket or SSE. Keep it that way unless I ask.

## Rules that must not break

1. **Browsers never contact ISMIS.** Only the checker does, once for everyone. The one
   exception is a plain "Open ISMIS" link.
2. **Check interval is a constant: 60 seconds.** No setting, no UI for it. The rate a visitor
   picks only controls how often their page re-downloads `status.json`.
3. **Never handle ISMIS credentials.** No login to ISMIS, no login form, and the screenshot is not
   clickable, so the site can never look like a fake ISMIS login.
4. **Stagger the UP alert.** Each browser waits a random 0-30 seconds before celebrating, so
   visitors do not all hit ISMIS at once.
5. **Write data files atomically:** write a temp file in the same folder, then `os.replace`.

## Checker

- Stages: DNS, TCP, TLS, HTTP, page content. Keep the existing audit CSV, on the
  volume but outside the folder nginx serves.
- Raw result per check: `UP`, `DOWN`, or `OFFLINE` (our own internet is down).
- Published status changes to `UP` or `DOWN` only after 2 matching results in a row.
  `OFFLINE` publishes as `UNKNOWN` and never counts as an ISMIS outage.
- Screenshot the public page only while it is UP: when it comes up, then once a minute, the
  same load as one person refreshing. A failed screenshot must never stop the checks.
- After a restart, rebuild outage history from the audit CSV.
- After every check, also write `log.json`: the latest 60 rows of the audit CSV, oldest first,
  with only `time`, `status`, `stage`, `detail`, `dns_ms`, `tcp_ms`, `tls_ms` and `http_ms`.
  Never publish the IP, server header, final URL or certificate columns. `detail` must be one of
  our own short messages, not raw exception text.

`status.json`:

```json
{
  "status": "UP | DOWN | UNKNOWN",
  "since": "2027-01-01T19:00:00+08:00",
  "checkedAt": "2027-01-01T20:00:00+08:00",
  "stage": "http",
  "detail": "HTTP 503",
  "responseMs": 812,
  "screenshotAt": "2027-01-01T19:55:00+08:00",
  "uptime": { "day": 0.91, "week": 0.97 },
  "outages": [{ "start": "...", "end": null }]
}
```

`stage`, `detail`, `responseMs`, `screenshotAt` and the uptime values can be null. Keep the
latest 50 outages. If this shape changes, update the checker, TypeScript type and mock data
together.

- `stage` is set only when the newest check says ISMIS itself failed. The page relies on this.
- An `OFFLINE` spell under 10 minutes does not split an outage. After a longer silence the outage ends
  at its last DOWN, because nobody knows what happened in between.
- `screenshotAt` is the file time of `screen.jpg`.

## Frontend

- `web/public/status.mjs`: the state rules as pure functions, unit tested. `live.mjs`: downloads and
  text, no 3D, so the status still shows without WebGL. `index.html`: the scene.

| State | When | Clip | CRT screen |
|---|---|---|---|
| idle | before START | `idle_stare` loop | buffering |
| starting | START pressed | `turn_to_monitor` once, then waiting | buffering |
| waiting | started, not UP | `wait` loop; `wait_tired` after 20 min; `wait_unhinged` after 2 h | buffering or the real error |
| checkFailed | a new check says DOWN | `check_failed` once, then back to waiting | the error |
| celebrating | status becomes UP | `celebrate` once, then `celebrate_loop` | screenshot |
| asleep | `checkedAt` older than 3 minutes, or UNKNOWN | `wait_tired` loop | "checker is asleep" |

- The visitor picks a cat before START. Load only the chosen cat; remember the choice.
- If ISMIS is already UP at START, celebrate. If it goes down later, return to waiting.
- While ISMIS is UP, the CRT popup opens on the site preview instead: `screen.jpg` with its capture
  time and a plain "Open ISMIS" link, plus a button to switch to the log. It is a picture, never
  an iframe or a proxy: an iframe would make every visitor load ISMIS.
- Hovering, focusing or tapping the CRT pops a terminal out of its screen with the real log from
  `log.json`: newest line at the bottom, one new line per check. Esc or a click outside closes it.
  Never invent lines: if the file is missing or old, say so in the terminal. Insert values as
  text, never as HTML. `web/public/index.html` has a working version.
- Refresh rate choices: 15s, 30s, 60s (default), 2min.
- Put state logic in a pure reducer or hook, separate from the 3D components, and unit test it.
- Play audio only after START, which satisfies browser autoplay rules. Include mute and volume.
- Waiting tracks are listed in one config file. Only add audio I supply or that is licensed
  for reuse, and record the source.
- Label the screenshot with its capture time. Do not call it live if it is old.
- The page must work on phones and without WebGL (show a static image instead).
  Respect `prefers-reduced-motion`.
- Copy: English, chaotic meme humor. Joke about the downtime, never about named people
  or staff. State clearly that this is an unofficial student project.

### Interacting with the cat

- Poking the head, an ear, the belly, the tail or the feet each gets its own reaction. Five pokes
  in 3.5 seconds and it has had enough. The eyes follow the pointer.
- "Talk to the cat" works like a talking-pet toy: listen, wait for a pause, repeat the recording
  at a higher pitch while the mouth follows the loudness.
- **Voice never leaves the browser.** No upload, no storage, no transcription; drop the recording
  after playback. Ask for the mic only on a press, show clearly when it is listening, and stop
  when the tab is hidden. Say this next to the button.
- The mic needs HTTPS (or localhost), so the deployed site must have a certificate. Hide the
  button where there is no mic.
- While the mic is on, other sounds are muted so the cat does not repeat itself.

### Sounds

- The site reads `sounds/sounds.json` at load. A slot with an uploaded file plays that file at its
  volume; any other slot plays the built-in sound made in code. `sigh` and `snore` have none.
- Slots: `scream`, `clang`, `head`, `ear`, `belly`, `tail`, `feet`, `enough`, `sigh`, `snore`. To
  add one, add it to `SLOTS` in `admin/app.py` and call `playSound(slot)` in the site.
- `admin/app.py` keeps these on purpose: upload type checked from the bytes, random file names,
  3 MB limit, atomic writes, CSRF token, sign-in lockout, strict CSP, one gunicorn worker.
- The password comes from `ADMIN_PASSWORD` in `.env`. Never commit or log it. The admin page needs
  HTTPS on the server.

### The lounge (`/next/`, being built)

Design and order of work: `docs/superpowers/specs/2027-01-02-cat-lounge-design.md`.

- `web/src/world/`: the rules as pure functions, unit tested, with no React or three.js. Every cat is one plain
  record that changes only through actions in `reduce`, so a server can send the same ones later.
- `web/src/rooms/lab.json` is the only place for furniture positions. The model generator and the walking rules
  both read it: after changing it, regenerate `lab.glb` and run the tests.
- `cat/`: model, fur, clips, eyes, mouth, bubble. `three/`: shadows and canvas pictures. `store.ts`: the one world.
- The camera is fixed in front and never turns. On narrow screens it follows the visitor's cat sideways.
- Lines a cat can say are in `world/lines.ts`. Put them in the page as text, never as HTML.
- `status/`: the state rules (`status.ts`, tested), the downloads (`live.ts`) and the history window. Waiting time counts
  only while the cat is at the old computer. A new UP stays secret on every screen until this visitor's 0-30 s are over.
- `station/`: what the old computer and the TV draw, the log and picture window, and `director.ts`, which turns
  the status into what the visitor's cat does. `sound/`: the sound slots and "Talk to the cat".
- When ISMIS comes up, the cat celebrates wherever it is: for 12 s in the room, or for as long as it stays at the computer.
- A picture given to `usePicture` is drawn again when the fonts arrive, so pass the real drawing, never an empty one.
- `?dev` shows made-up data and says so on the page.

### 3D models

In `web/public/` for now (move to `web/public/models/` with the React build), all generated by `tools/make_character.py` (needs `bpy`,
`scikit-image`, `numpy` and `pillow`). Change the script, not the `.glb` files. Give it a folder to write
somewhere else. Run `python tools/check_models.py` after every generation.

- `character.glb` (him, brown tabby) and `character_girl.glb` (her, calico): same skeleton,
  same 16 clips: the eight in the state table, plus `walk`, `sit_down`, `sit`, `sit_type`, `sit_think`,
  `nap`, `wave` and `shrug` for the lounge. Materials are unlit, so the scene needs no lights.
- `character_<look>.png` and `character_girl_<look>.png`: six fur colors each. Swap the cat's texture
  for one of these, with `flipY = false` and sRGB colors. The page does not offer them yet.
- `monitor.glb`: desk and CRT. The mesh named `screen` has UVs: give it a `MeshBasicMaterial`
  with a canvas or image texture, and set `texture.flipY = false`.
- `room.glb`: the office. Separate objects to animate: `sky`, `tube_0`, `tube_1`, `blades`,
  `blades_line`, `hand_hour`, `hand_minute`, and `sign` (has UVs, for the queue number).
- `lab.glb`: the laboratory. The page draws on `board_0`, `board_1`, `door_sign` and `tv`, and turns `hand_hour` and `hand_minute`. Room budget: 40k triangles and
  60 draw calls. Build one model with `python tools/make_character.py web/public lab`.
- The kaldero, ladle and open mouth are inside the cat files. They stay invisible except in
  the celebrate clips.
- Play once-only clips with `LoopOnce` and `clampWhenFinished`, and start the next clip on the
  mixer's `finished` event. Set `frustumCulled = false` on the cat's meshes.
- `web/public/index.html` is a working reference for all of this.
- Uniforms have no university seal on purpose. Do not add one without written permission.
- Budget per cat: 12k triangles, 2 draw calls plus the shadow, 500 KB compressed. Both are just under
  12k, so new detail has to replace old. Still to do: test on a low-end phone.

### Setting, light and effects

`web/public/index.html` has all of this working. Port it; do not redesign it.

- The look is flat cartoon with dark outlines. No realistic lighting, PBR or post-processing.
- Light is done by tinting every material at once. Time of day follows how long the visitor has
  waited: afternoon at START, sunset after 20 min, night after 2 h, sunrise when ISMIS is UP.
- The wall clock shows the visitor's real local time on the site (`?dev` uses story times).
- Shadows are each model's outline flattened onto the floor in a shader. Tint materials before
  adding shadows, or the shadow material gets replaced.
- Lamp flicker: never more than 2 dips in any second, and no full-screen flashes. This is a
  seizure-safety limit, not a style choice.
- Sound rings, KLANG words, confetti, dust, Zs and the sigh are timed from the clip's own time.
  Play real audio from the same cues so sound and picture stay in sync.
- With `prefers-reduced-motion`: no flicker, shake, fan or flying effects.

## How to work

- Plan first. For anything bigger than a small fix, show a short plan and wait for my approval.
- Solo project: small, focused commits straight to `main`. No feature branches or PRs.
- Ask before adding a dependency, container or service.
- Be concise and technical. Show only what changed.
- Before saying something is done, run the tests, type check and build, and say what you
  could not test.
- Test against mock data and a mock server. Do not point repeated tests at the real ISMIS.

## Build order

1. Character scene with mock `status.json` and dev-only UP/DOWN buttons (models are ready)
2. Checker writing real data
3. Screenshot, audio picker, outage history and stats
4. Docker Compose, then deploy to the department server

## Open questions

- Does ISMIS behave differently on campus than outside? Compare audit reports from both.
  Until then, v1 checks from the department server only, and the page says so.
- Department approval, the `wait.dcism.org` subdomain, HTTPS, and whether the server allows
  long-running containers with internet access.

## Commands

- Run everything: `docker compose up -d --build`, then http://localhost:8080 and /admin/
- Logs: `docker compose logs -f admin`

- Checker tests: `python -m unittest discover -s checker`
- Page logic tests: `node --test web/tests/*.mjs`
- Model check: `python tools/check_models.py`
- Lounge, in `web/`: `npm ci`, `npm run dev` (http://localhost:5173/next/, needs the containers running), `npm run check`,
  `npm test`, `npm run build`
- Try the whole stack against a fake ISMIS: set `ISMIS_URL` and `PORT`, and use another project name
  (`docker compose -p waittest up -d`) so the real audit stays clean.

After changing anything in `web/`, rebuild with `docker compose up -d --build web`.
