# Third-party notice: Lithobox Creator

The cylinder lamp in this folder runs the code of **Lithobox Creator** by Joly0 and contributors,
<https://github.com/Joly0/lithobox-creator> (commit 3049a2e), licensed under the
**GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)**.
The full licence text is in `LICENSE-AGPL` next to this file.

Everything under `lithobox/` is ported from it. Each ported file begins with a header naming its
upstream file, the commit and the licence, and says whether it was changed. Function bodies,
constants and parameter defaults are the upstream ones. Files derived from it:

| Giftora file (under `lithobox/`) | Upstream file (`src/`) | Changed |
|---|---|---|
| `core/types.ts`, `core/shape.ts`, `core/format.ts` | same | no |
| `geometry/kernel.ts` | `geometry/kernel.ts` | no |
| `geometry/text.ts` | `geometry/text.ts` | font URLs via `new URL(...)`, opentype.js import path (see AGPL_COMPLIANCE.md) |
| `litho/build.ts`, `litho/colour.ts`, `litho/image.ts`, `litho/mesh.ts`, `litho/supports.ts` | same | no |
| `shapes/cylinder/index.ts`, `shapes/cylinder/params.ts` | same | no |
| `shapes/panel/{index,layout,params,frame,seat,stand}.ts` (flat picture) | same | no (header line only) |
| `shapes/polygon/{index,params}.ts` (polygon lamp) | same | no (header line only) |
| `shapes/common/base.ts`, `lid.ts`, `power.ts`, `outlines.ts`, `params.ts` | same | no |
| `shapes/box/params.ts` | `shapes/box/params.ts` | no (the shared setting definitions) |
| `ui/lampmaterial.ts`, `ui/lamplight.ts`, `ui/printlayout.ts`, `ui/reliefview.ts`, `ui/chunks.ts`, `ui/hidden.ts`, `ui/browser.ts` | same | no |
| `ui/viewer.ts` (modified fork version), `ui/deskEnvironment.ts` (new in the fork) | Giftora fork of Lithobox (lithobox-creator-source.zip, 2026-11-30) | yes: desk backdrop, autoRotate, exact-fit camera; copied verbatim from the fork (no tracking, no network) |
| `ui/panel.ts` | `ui/panel.ts` | no |
| `export/transform.ts` | same | no |
| `i18n/index.ts`, `i18n/locales/en.json` | same | no (English only) |
| `style.css` | `style.css` | no (injected only while the cylinder screen is open) |
| `studio.ts` | `index.html`, `src/main.ts` | the page's markup and wiring, function bodies kept, mounted by `components/CylinderStudio.jsx`; Giftora changes marked "Giftora:" |
| `components/CylinderStudio.jsx` | none | Giftora glue: mounts `studio.ts` |
| `paramMap.ts`, `pictures.ts`, `studioShapes.ts`, `shapes/lithoboxBuild.ts`, `shapes/{cylinder,flat,polygon}.ts` (outside `lithobox/`) | `src/geometry/worker.ts`, `src/main.ts` | Giftora glue that calls the engine the way `worker.ts` and `main.ts` do |

Older derived files for the other shapes (`components/lithobox/lampMaterial.js`, `components/lithobox/viewerKit.js`,
`components/Preview3D.jsx`) are still used by those shapes.

Fonts in `lithobox/assets/fonts` are SIL Open Font Licence (see the `OFL-*.txt` files upstream).

Because this code runs in the browser and is served to users, the AGPL requires that its
corresponding source be offered. The page footer links to the upstream repository and
`docs/lithophane-lamp-creator/AGPL_COMPLIANCE.md` lists the modifications.

## Deviations (Giftora page frame, 2026-11-30)
- lithobox/style.css: wrapped by studio.ts in `@scope (.lbs-root)`; `:root`/`html`/`body` rules became `:scope`; Giftora's always-dark gold tokens replace Lithobox's light/dark palette; card height/border; slim toolbar (.top/.source).
- lithobox/studio.ts: Lithobox's brand/header, About panel, GitHub/Cart/back links removed (Save/Open project and an always-visible "Source & licence" link to Lithobox Creator and the Giftora repo kept); body state classes (busy, no-3d, step, ...) moved to the host element; the shop header/footer are no longer hidden.

## Deviations (phone layout and card order, 2026-11-30)
- lithobox/studio.ts: the toolbar header (Save project / Open project, "Source & licence (AGPL-3.0)" line) moved from above the model to the card's last row (markup order only; the AGPL source link stays visible); on a phone every settings card except the first starts closed (not remembered, so the desktop keeps its own remembered state).
- lithobox/style.css: toolbar styled as the last row; phone: 270 px viewer, the view toolbar is one bordered sideways-scrolling bar with a "View:" label and gold active state, the bottom bar (3MF / More / Order link) is hidden (the page's "Your lamp" card has the downloads and the order button), "Next: add pictures" is a secondary button.
- ui/panel.ts and the other files: unchanged.


## Flat picture and polygon lamp (h1)
The flat picture (Lithobox "panel") and the polygon lamp run the same upstream commit (3049a2e) as the cylinder. Compared with the other developer's fork (the "morning version"), whose panel, polygon and cylinder differ in a few lines (mainly `powerBase` defaulting to true), we kept Lithobox's own defaults: no battery tray by default, because Giftora's export cannot carry the tray part (the text and battery-tray setting groups are hidden). Colour pictures and support fins are left out of the settings too (their parts are print-only and are not exported). The settings stored with an order are limited to the ones that differ from the defaults for these two shapes (the server keeps at most 40).
