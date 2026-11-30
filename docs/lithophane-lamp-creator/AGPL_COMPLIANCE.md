# AGPL compliance: Lithobox Creator derivation

Upstream: Lithobox Creator by Joly0 and contributors, https://github.com/Joly0/lithobox-creator
(commit 3049a2e), licence AGPL-3.0-or-later. The project owner has accepted AGPL-3.0-or-later for
the derived code. The full licence text is `apps/customer-frontend/src/features/lithophaneLamp/LICENSE-AGPL`.

## Ported files (v5: the cylinder runs Lithobox's real code)

All paths are under `apps/customer-frontend/src/features/lithophaneLamp/lithobox/`. Each file begins
with a header naming the upstream file, the commit and the licence. "Unchanged" means the file body is
identical to the upstream one (checked with `diff`, apart from the header line).

| Giftora file | Upstream file (`src/`) | Status |
|---|---|---|
| `core/types.ts`, `core/shape.ts`, `core/format.ts` | `core/*` | Unchanged |
| `geometry/kernel.ts` | `geometry/kernel.ts` | Unchanged |
| `geometry/text.ts` | `geometry/text.ts` | Deviation 1 |
| `litho/build.ts`, `colour.ts`, `image.ts`, `mesh.ts`, `supports.ts` | `litho/*` | Unchanged |
| `shapes/cylinder/index.ts`, `params.ts` | `shapes/cylinder/*` | Unchanged |
| `shapes/panel/*` (flat picture), `shapes/polygon/*` (polygon lamp) | same | Unchanged (a header line only; diffed against upstream and the fork) |
| `shapes/common/base.ts`, `lid.ts`, `power.ts`, `outlines.ts`, `params.ts` | `shapes/common/*` | Unchanged |
| `shapes/box/params.ts` | `shapes/box/params.ts` | Unchanged |
| `lampmaterial.ts`, `lamplight.ts`, `printlayout.ts`, `reliefview.ts`, `chunks.ts`, `hidden.ts`, `browser.ts` | `ui/*` | Unchanged |
| `ui/viewer.ts`, `ui/deskEnvironment.ts` | `ui/*` | Copied from the other developer's modified Lithobox fork (v6): desk scene, autoRotate, exact-fit camera. Modified, headers kept |
| `ui/panel.ts` | `ui/panel.ts` | Unchanged |
| `export/transform.ts` | `export/transform.ts` | Unchanged |
| `i18n/index.ts`, `i18n/locales/en.json` | `i18n/*` | Unchanged (only English is shipped) |
| `style.css` | `style.css` | Unchanged; injected as a `<style>` only while the cylinder screen is mounted |
| `studio.ts` | `index.html`, `src/main.ts` | Rewritten as a mount function, see Deviation 2 |
| `assets/fonts/*` | `assets/fonts/*` | Unchanged |

Giftora glue, written against these files and not derived text: `lithobox/paramMap.ts`,
`lithobox/pictures.ts`, `shapes/cylinder.ts` (calls `cylinderShape.build` and `addLithophanes` the way
`src/geometry/worker.ts` does), `components/CylinderStudio.jsx` (React mount of `studio.ts`).
Earlier derived files for the other shapes remain: `components/lithobox/lampMaterial.js`,
`components/lithobox/viewerKit.js`, `components/Preview3D.jsx` (all other shapes), and the layout of
`components/ParamForm.jsx` and `controls.jsx`.

## Deviations from upstream

1. `geometry/text.ts`: the five font imports `import x from '...ttf?url'` became
   `const x = new URL('...ttf', import.meta.url).href` (same result in Vite, and the node tests can load the file),
   and `import { parse } from 'opentype.js'` became `from 'opentype.js/dist/opentype.mjs'` (the installed opentype.js 2.x
   has no named export at its root; the shop's other code imports it the same way).
2. `studio.ts` is `main.ts` mounted inside a React effect instead of running at page load. The markup is `index.html`'s with these
   removals: What's new, the feedback and rating dialogs, the slicer-profile box, the version button, the SEO text, the "Plain 3MF" button and the
   language picker (English only). Added by Giftora: a "Back to Giftora" link, "Cart", an "Order this lamp" link, an About that names the source,
   download buttons wired to Giftora's STL/3MF export and cart, and Save/Open project that write Giftora's JSON instead of `.lithobox`.
   The photo is Giftora's (its upload and editor sit in step 2 instead of `ui/pictures.ts`), turned into Lithobox's `Luminance` grids by
   `lithobox/pictures.ts` (the same as `pictureGrids()` in `main.ts`, with `stitchRound` for several pictures).
   The build runs in Giftora's worker (`shapes/cylinder.ts`) instead of `geometry/worker.ts`; the print view lays out the live build, not a
   full-quality rebuild. Settings are not kept in the address bar or `localStorage` (Giftora keeps its own draft).
3. The settings panel hides the `text` (base and ring text) and `power` (battery tray) groups: Giftora's export has no multi-filament text volumes
   or tray part. Their defaults stay Lithobox's (empty text, no tray), so the geometry is the upstream default.
4. `shapes/cylinder.ts` drops the upstream `text-*`, `power` and `panel-*` ghost parts from the exported list, bakes each part's `matrix` into its
   positions (Giftora exports in the assembled pose) and orders parts lithophane, base, lid, top lithophane. It adds Giftora's "only a band of your photo"
   warning for the "Fill the picture" photo fit. Lithobox has no triangle cap, so the 0.2 / 0.3 / 0.5 mm details (fine / normal / draft) can
   reach several million triangles; the order flow still steps the detail down to fit its size limit.
5. Giftora's names for settings it had before (`diameterMm`, `heightMm`, ...) are kept and mapped in `paramMap.ts`; ranges and defaults are Lithobox's.
6. Style fix-ups added to the injected stylesheet: the shop's CSS reset gives checkboxes the browser's own margins back, the shop header
   and footer are hidden on this screen, and on a phone the "Order this lamp" link folds into "More" with the other downloads.

## Obligations met
- Licence text and `THIRD_PARTY.md` notice ship in the feature folder; every ported file has a header.
- The lamp page shows "Based on Lithobox Creator (AGPL-3.0). Source: https://github.com/Joly0/lithobox-creator" (header About, page footer).
- Because the derived code is served to browsers, the AGPL requires offering the corresponding
  source of the modified version to its users. The upstream link covers the unmodified parts;
  Giftora must also make the modified files above available (e.g. a public repository or source
  download link) before the page goes live. This is an open action for the project owner.

## 2026-11-30 page-frame change
The cylinder screen is now a card inside Giftora's page frame. Modified ported files: lithobox/style.css, lithobox/studio.ts (deviations listed in THIRD_PARTY.md). A "Source & licence" link to https://github.com/Joly0/lithobox-creator and https://github.com/sk-surendar-03/Giftora_3D_Application is always visible in the card toolbar and page footer.

## 2026-11-30 phone layout and card order
Modified ported files: lithobox/style.css and lithobox/studio.ts only (see THIRD_PARTY.md, "phone layout and card order"). The toolbar with Save/Open project and the "Source & licence (AGPL-3.0)" links (Lithobox Creator, Giftora source) moved to the last row of the card; it stays visible on desktop and phone, and the page footer link is unchanged. All AGPL headers kept. New Giftora-only files (not ported): lampDraftData.js, LampFactsCard.jsx.


## h1: flat picture and polygon lamp
Ported verbatim as above. Deviation from the other developer's fork ("morning version", about 16 lines in panel, 6 in polygon, 8 in cylinder, mainly `powerBase` default true): Giftora keeps Lithobox's own defaults (no battery tray), as its export cannot carry the tray part; the text and battery-tray groups, colour pictures and support fins are hidden in the settings. Glue (not from Lithobox): `shapes/lithoboxBuild.ts`, `shapes/flat.ts`, `shapes/polygon.ts`, `lithobox/studioShapes.ts`. The studio screen (`lithobox/studio.ts`) is mounted for the chosen shape.
