# v5 notes (cylinder runs Lithobox's real code)

Upstream commit 3049a2e. Ported files, deviations and the AGPL table: `../AGPL_COMPLIANCE.md`, `apps/customer-frontend/src/features/lithophaneLamp/THIRD_PARTY.md`.

## What is verbatim
`lithobox/core`, `geometry/kernel`, `litho/*`, `shapes/cylinder/*`, `shapes/common/*`, `shapes/box/params`, `ui/{viewer,lampmaterial,lamplight,printlayout,reliefview,chunks,hidden,browser,panel}`, `export/transform`, `i18n`, `style.css`, fonts: identical to upstream (diff-checked, only a one-line header added). `geometry/text.ts` differs in 7 lines (font URLs, opentype import path). `studio.ts` is `index.html` + `main.ts` mounted in a React effect (function bodies kept, "Giftora:" marks the changes).

## (a) Engine comparison, node, same parameters
Diameter 100, height 130, thickness 3.2, pictures 1, Normal detail (0.3 mm), the same 200x260 marker photo (contain fit) sampled into the same grids.
Reference: Lithobox's unmodified `src/` (clone copy, font imports made node-safe) run with tsx. Ours: `generateCylinder` through the Giftora worker contract.

| part | Lithobox triangles | Giftora triangles | bounds (both) |
|---|---|---|---|
| base | 2216 | 2216 | [-54.35,-54.35,0] .. [54.35,54.35,10] |
| ring (lid) | 1920 | 1920 | [-54.35,-54.35,132] .. [54.35,54.35,138] |
| lithophane tube | 1 760 304 | 1 760 304 | [-50,-50,6] .. [50,50,136] |
| lamp puck (preview) | 958 | 958 | [-30,-30,9] .. [30,30,28] |
| with top picture: ring | 2576 | 2576 | same |
| with top picture: top relief | 140 950 | 140 950 | [-44.9,-44.9,133.2] .. [44.9,44.9,136.4] |

Differences: none. Locked in by `__tests__/lithoboxCylinder.test.ts`.
3D check (meshValidator) at default: base, lid, lithophane VALID. The round top picture (Lithobox's relief cut to a circle by a boolean) comes out WARNING with 6 degenerate triangles, closed and manifold; flagged by the 3D check, not blocked (tests allow exactly this).

## (b) Browser, real Edge, dark scheme, side by side with the running Lithobox app
Reference app run from a copy of the upstream clone (vite, port 5190); same photo added there.
- `v5-ref-photo-1440.png` vs `v5-cylinder-1440.png`, pixel diff `v5-diff-1440.png`: sidebar 1.97 % of pixels differ, stage 7.07 % (the photo placement differs, and our stage is 15 px narrower: the page continues below the screen with the order panel, so it has a scrollbar).
- `v5-ref-photo-390.png` vs `v5-cylinder-390.png` (and `-390-more.png`): same phone layout (folded header icons, view bar, splitter, bottom bar).
- Also: `v5-ref-nophoto-*.png`, `v5-ref-pictures-*.png`, `v5-pictures-tab-1440.png`, `v5-advanced-1440.png`, `v5-about-1440.png`, `v5-pictures3-top-1440.png`.

## (c) Controls clicked (Edge, 0 page errors)
View bar: Explode (0 to 1), Cut open, Show lithophanes, Show lamp, Outlines, Lamp on, Print view, Re-centre (`v5-ctl-*.png`). Steps 1/2, advanced switch, Start from presets (small, tall, medium), Reset, About, shape picker, every setting in both panels (checkboxes toggled, selects cycled, numbers at min and max: `v5-panel.out`). Downloads: STL zip 22.7 MB, 3MF 15.5 MB, one part STL (base). Order: panel STL 545 k triangles (draft coarsened to fit the 30 MB limit), base and cap uploaded, server verdict VALID for all three.

## (d) Build and tests
`npm run build` (customer-frontend): built, 2.4 s. `npx --no-install tsx --test --test-concurrency=1 src/features/lithophaneLamp/__tests__/*.test.ts(x)`: 407 tests, 407 pass, 0 fail (4 new in `lithoboxCylinder.test.ts`; existing cylinder tests adjusted: part order, cylinder triangle budget 4.5 M, top picture may be WARNING for degenerate triangles only).
Changes to the order flow: the cylinder's Draft detail coarsens the grid (0.02 mm steps) until the reliefs are under about 560 000 triangles so a lamp still fits the 30 MB order limit; Fine and Normal are Lithobox's 0.2 / 0.3 mm exactly.
Light scheme: the screen follows the OS scheme like Lithobox (`v5-light-1440.png`).

## Remaining visual differences
- Photo placement: Giftora's editor and "Whole photo" default (Lithobox: its own picture editor, fill).
- Header: Giftora's buttons (Back, Save/Open as Giftora JSON, About with source, GitHub, Cart) instead of What's new, Feedback and the language picker; no Rate tab; no "Plain 3MF"; an "Order this lamp" link.
- Stage 15 px narrower (page scrollbar).
- Print view lays out the preview build (not a full-quality rebuild).
- Text and battery-tray settings are hidden (no export path for them).
