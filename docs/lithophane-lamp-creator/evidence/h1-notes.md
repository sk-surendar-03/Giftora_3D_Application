# h1 notes (flat picture + polygon lamp run Lithobox's real code)

Resumable log. Reference = the "morning version" (fork extracted by the coordinator, vs-src) which equals upstream commit 3049a2e apart from a few lines.

## Done so far
- Ported verbatim (header line only; diffed ignoring CR against the morning version): `lithobox/shapes/panel/{index,layout,params,frame,seat,stand}.ts`, `shapes/polygon/{index,params}.ts`.
- Deviation kept on purpose: the morning version sets `powerBase` default true (in panel/params.ts, polygon, cylinder params); we keep Lithobox's own default (false), because our export cannot carry the battery tray part. To list in THIRD_PARTY.md and AGPL_COMPLIANCE.md.
- Glue: `shapes/lithoboxBuild.ts` (shared build, extracted from the cylinder glue), `shapes/{cylinder,flat,polygon}.ts` thin callers, `lithobox/studioShapes.ts` (shapes as the studio uses them; colour and support-fin settings hidden), `paramMap.ts` generalised, studio mounts per `shapeId` (page remounts it with `key={shapeId}` when the dropdown changes).
- Ordering/limits: backend keeps at most 40 settings per design; flat (60) and polygon (50) store only non-default settings (`storedLampParams` in lampOrder.js). No backend change.
- Flat: node equivalence vs Lithobox engine in `__tests__/lithoboxFlat.test.ts` (5 cases: box, stand, loop, frame, draft): triangles and bounds equal. Validator: lithophane/base/holder/loop/frame/back VALID; hood WARNING (8 zero-area triangles, closed).

## Polygon
- Node equivalence (`__tests__/lithoboxPolygon.test.ts`): six sides Normal, eight sides + top picture Normal, three sides Draft: triangles and bounds of every part equal Lithobox's engine run.
- Validator (draft): lithophanes VALID, lid VALID, body WARNING (6 zero-area triangles, closed and manifold); top picture WARNING (3) when present. Order flow allows WARNING (exportDecision).
- Exports (`__tests__/lithoboxExport.test.ts`): STL zip and 3MF read back by independent readers for flat (box, stand, loop, frame) and polygon (6 sides, 3 sides + top).
- Backend `lithophaneLampCreator.test.js`: 22 of 22 pass (no backend change). Templates lamp_flat (699) and lamp_polygon (1299) mapped in lampOrder.js.
- Old own-code flat/polygon tests removed or replaced (geometry now Lithobox's).

## Browser (real Edge, localhost:5173, harness h1.mjs) and totals
- 1440 and 390 px, each of flat / cylinder / polygon: builds without and with a photo (STL, 3MF buttons enabled), 0 page errors, no horizontal overflow (scrollWidth <= width), toolbar (explode, cut open, outlines, ghosts, lamp, print view, re-centre) works, dropdown lists Flat picture, Cylinder lamp, Polygon lamp and switches flat > cylinder > polygon > flat and back. Title "Design Your Lithophane Lamp" unchanged. Fix found on the way: the studio's i18n listener ran after a screen was closed (guard in studio.ts).
- Screenshots: `h1-flat-1440.png`, `h1-cylinder-1440.png`, `h1-polygon-1440.png`, same at 390.
- Node: 388 of 388 pass. `npm run build` built. Backend lamp test 22 of 22.
- Not verified: actual file download click in Edge for the new shapes, add-to-cart against a live backend, light-scheme look of flat/polygon, print-view fidelity (live build only).
