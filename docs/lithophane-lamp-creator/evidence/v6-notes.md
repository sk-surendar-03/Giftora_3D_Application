# v6 notes (desk scene copied from the Version_Sure fork)

Source: lithobox-creator-source.zip (extracted to scratchpad, never executed). Diff of its src/ vs our lithobox/ (CR-insensitive): everything is identical except the header line, apart from
- `ui/viewer.ts` (128 diff lines): desk environment hook, autoRotate until first drag, `exactFitDistance` camera framing (0.5 scene fit with a product-only floor), placeGrid before frame, setLamp glow, setPlates hides desk.
- `ui/deskEnvironment.ts` (new, 234 lines): table, monitor, keyboard instanced keys, 3 books, backdrop, warm point light. Plain three.js primitives: no textures, no models, no network.
- `shapes/cylinder/params.ts`: powerBase default true. NOT ported (it changes printed geometry and the engine tests lock the default).
- Not taken: track.ts (lb.js), main.ts, index.html, locales, export extras, other UI cleanup.
So lighting, lampmaterial, shaders and engine were already the same; the "excellent output" is the desk scene + camera.

Ported verbatim into lithobox/ui/ (headers kept). Browser: real Edge via Vite 5191 + local mock API, 20 s wait. v6-cylinder-1440.png / -390.png show the desk, monitor, books, keyboard. Requests to non-localhost hosts: only fonts.googleapis.com from the existing site shell (blocked by harness); none from lithobox/viewer. Page errors: none.
Remaining differences vs vs-embed-cylinder-1440.png: theirs has no photo and a dark app theme (stage looks darker), power base on by default (visible glowing base), no studio cards.
Checks: vite build OK; tsx --test --test-concurrency=1: 407 pass, 0 fail.
Note: src/config/features.js has lithophaneLamp:false in the tree; I flipped it to true only for the test and restored it.
