# i1: register six shapes, wire page (in progress)

## Part 1 done: registration
- registry.ts: old stubs for box, polygon, lampshade, ball, ornament, heart removed; real `definition` exports imported; SHAPE_DEFINITIONS is built in LAMP_SHAPE_IDS order.
- generators.ts: six `generate` functions added. No import cycle (shape files never import the registry).
- All 330 existing module tests still pass (the earlier shape agents had already aligned the tests).
- New `__tests__/allShapes.test.ts` (24 tests): registry/generator agreement, quality control present, every shape at defaults VALID per part, rotations consistent, triangle budget, preview-vs-export same lamp, defaults in range.

## Ten-shape table (defaults, markerGrid 200x260, Node, quality normal)
| shape | parts (all VALID) | triangles | ms | size mm | print rotation |
|---|---|---|---|---|---|
| flat | lithophane | 162,150 | 70 | 100.0 x 3.2 x 128.8 | none |
| frame | lithophane, frame, lid(back plate), base | 164,444 | 126 | 128.0 x 67.4 x 149.0 | frame 90, lid -90 |
| cylinder | lithophane, base, lid | 506,248 | 282 | 108.7 x 108.7 x 138.0 | lid 180 |
| box | lithophane, base, lid | 452,632 | 85 | 98.7 x 98.7 x 109.5 | lid 180 |
| arc | lithophane, base | 191,480 | 95 | 153.9 x 78.4 x 107.5 | none |
| polygon | lithophane, base, lid | 452,696 | 87 | 130.0 x 112.6 x 109.5 | lid 180 |
| lampshade | lithophane, base | 363,182 | 120 | 128.7 x 128.7 x 109.0 | none |
| ball | lithophane, base | 578,950 | 219 | 195.6 x 195.6 x 188.8 | none |
| ornament | lithophane | 2,272 | 551 | 70.0 x 3.2 x 77.5 | lithophane -90 |
| heart | lithophane, base | 4,072 | 1005 | 120.0 x 77.9 x 116.0 | lithophane -90 |

Preview vs export: `quality` (preview / draft / normal / fine) is a shared parameter on every shape; the preview build is never heavier than the export build, has the same parts and the same overall size (within 1.2 mm), and is at most 450k triangles.

## Part 2 done: page wired (no browser pass; the coordinator runs that next)

### New files (all under apps/customer-frontend/src/features/lithophaneLamp/)
- `engine/exportRun.ts` (preview vs file detail, size ladder), `lampExport.js` (download policy per mesh status, file names, readable errors), `lampDraft.js` (sign-in round trip), `hooks/useFullLamp.js` (full-detail build in a throw-away worker, cached by key).
- Tests: `allShapes.test.ts` (24), `exportRun.test.ts` (16), `lampExport.test.ts` (8), `lampDraft.test.ts` (6), `fullLampKey.test.ts` (3), `resultsPanelRender.test.tsx` (7).

### Modified
- `shapes/registry.ts`, `shapes/generators.ts` (six shapes registered).
- `components/Preview3D.jsx` (capture handle), `components/ParamForm.jsx` (hideKeys, footer), `components/ResultsPanel.jsx` (real buttons, check, order), `pages/LithophaneLampCreator.jsx` (wiring).

### Preview versus file
- Live preview: same settings, `quality: 'preview'` (about 1.0 mm), 320 px photo grid, at most 450k triangles (tested for all ten shapes).
- Download or order: rebuilt from an 800 px photo grid at the customer's file detail (Fine 0.25 / Normal 0.4 / Draft 0.6 mm; default Normal). Only the sampling differs: same parts, same size within 1.2 mm (tested for all ten).
- Order size limit: if the panel STL would exceed the client limit (30 MB), the detail steps down fine -> normal -> draft and the customer is told; if even draft is too big the order is refused with a clear message.

### Buttons by mesh status (real check of lamp / base / lid-and-frame files)
- VALID: STL and 3MF download normally; the order proceeds.
- WARNING: downloads and orders proceed; a notice is shown.
- NEEDS_REVIEW: downloads are named `...-needs-review` with a notice; the order proceeds with the manual-review notice and flag.
- INVALID: downloads are disabled with the reason; the order is blocked (the existing policy; the switch stays off). Nothing is exported as a validated file.
- No check yet: everything stays disabled.
- STL: one STL, or a ZIP with one STL per part when the lamp has several parts. 3MF: all parts on one plate with the print rotations.

### Order flow
- Not signed in: the lamp (shape, settings, edits and a small JPEG copy of the photo) is kept in sessionStorage (this tab, one hour), the customer goes to /login and the lamp is restored on return. The photo is never uploaded.
- Signed in: builds the full lamp, computes the image fingerprint, calls the existing hook (useAddLampToCart): INVALID blocked before any request, NEEDS_REVIEW flagged, preview captured automatically from the live view (PNG at most 1024 px, 2 MB, non-fatal), success shows "Added to cart" with a link.
- Price: the shared estimate function, live server settings when they load, otherwise the placeholder prices (marked for owner review); shown per lamp and times quantity; the final price is confirmed by the server.

### Results
- Frontend node tests: 490 of 490 pass (module, photoLampStudio, qrStandStudio).
- `npm run build`: passes; the lamp page chunk, the generator worker and manifold.wasm are in dist.
- Not run: any real browser, the real backend, a slicer.
