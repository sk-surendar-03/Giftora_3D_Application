# Lithophane Lamp Creator: Integration Architecture

Date: 2026-11-28. Design only: **no code written, nothing modified.** Companion to `LICENCE_AND_COMPATIBILITY_ASSESSMENT.md`. Evidence tags as in that document.

**Working copy:** `D:\Application_Version_Sure` does not exist [V]. The correct copy is `C:\Users\UNITED\Giftora_3D_Application` (remote `sk-surendar-03/Giftora_3D_Application`, branch `main`, commit `3f5131c`). Confirm with the owner before any work touches a D: path.

## 1. Which architecture

| | Option C: clean-room, inside Giftora (recommended) | Option B: separate AGPL generator | Option A: embed Lithobox code |
|---|---|---|---|
| Licence | None from Lithobox | Generator build is AGPL, source published | Whole bundle AGPL. **Only after a commercial licence (option D) is signed.** |
| Where it lives | `apps/customer-frontend/src/features/lithophaneLamp/` | Separate repo and deployment | Same as C |
| Integration | Direct, shares Giftora state and cart hooks | Narrow interface only | Direct |

This document details **C** and **B**. A is described in one paragraph at the end.

## 2. Option C: new files (proposed)

`apps/customer-frontend/src/`
- `pages/LithophaneLampCreator.jsx`: page, Giftora layout and tokens (copy the PhotoLampCustomiser structure: switcher pills, sticky 3D column, summary and add-to-cart).
- `features/lithophaneLamp/`
  - `types.ts`, `index.ts`
  - `engine/`: `thickness.ts` (photo to thickness with exponential absorption), `meshBuilders.ts`, `lampWorker.ts` (Web Worker), `workerClient.ts`
  - `shapes/`: `flat.ts`, `frame.ts`, `cylinder.ts`, `box.ts`, `arc.ts`, `polygon.ts`, `lampshade.ts`, `ball.ts`, `ornament.ts`, `heart.ts`, plus `registry.ts` (parameter schemas with min/max/default)
  - `base/`: `lampBase.ts` (LED cavity and cable slot built with manifold-3d booleans), `lid.ts`
  - `export/`: `stl.ts`, `threeMf.ts` (welded vertices, millimetre units, per-part objects), `validate.ts` (wraps the existing `meshValidator`)
  - `components/`: `UploadPanel`, `CropEditor` (reuse `PhotoEditorModal` logic), `ShapeParams`, `Preview3D`, `ExportPanel`
  - `hooks/useAddLithophaneLampToCart.js`
  - `__tests__/`

Reuse rather than rewrite: `photoLampStudio` image processing, crop/zoom/rotate, PhotoManager validation (type, 15 MB, 200 px, downscale), meshValidator, STL exporter and the 3MF/GLB/OBJ/PLY writers.

## 3. Option C: existing files to modify (minimal)

| File | Change | Risk |
|---|---|---|
| `src/routes/AppRoutes.jsx` | one import and one `<Route path="/lithophane-lamp">`. No collision: `/customise/lithophane` already aliases the current Photo Lamp page [V], so use the new path | Low |
| `src/features/customisation/customisationProducts.js` | one hub card plus an image in `public/customisation/` | Low |
| `src/components/layout/Footer.jsx` | one link | Low |
| `src/config/features.js` | a `lithophaneLamp` flag, off by default | Low |
| `src/components/layout/Header.jsx` | **Do not add a nav item.** The header was just fixed for overflow at 375 to 768 px. Reach the module from the 3D Customisation hub and footer. | Medium if touched |
| `src/pages/Cart.jsx`, `Checkout.jsx`, `components/orders/OrderItemsList.jsx` | add a `LITHOPHANE_DESIGN` display branch. They currently have none [V: only CUSTOM, STAND, NAMEPLATE, QR_STAND], so Photo Lamp lines already show only a fallback icon. Display only, no payment logic. | Medium |
| `apps/backend/src/modules/lithophaneDesigner/lithophaneDesignOptions.js` | new template ids and prices in `LITHOPHANE_TEMPLATES`. The validator rejects any id not in that list [V]. | Medium (shared with Photo Lamp) |
| `apps/backend/prisma/schema.prisma` | **No change.** | none |

## 4. Cart and order integration (no schema change)

- Reuse the existing item type `LITHOPHANE_DESIGN` [V in enum `OrderItemType`] and the `LithophaneDesign` table, which already stores a customisation reference: `templateId`, `photoKeys` (JSON), `designConfig` (JSON), hashes, STL keys, preview key, status.
- New lamp parameters, cap key and validation report go into `designConfig` (already how Phase 1 stores the cap and mesh report).
- New shapes need new `templateId` values only (for example `flat`, `frame`, `box`, `arc`, `polygon`, `lampshade`, `ball`, `ornament`). Pricing entry, photo count and template record are added in `lithophaneDesignOptions.js`.
- Flow: upload photo (existing `POST /photo-lamp-designs/photos`), create design, upload STL, base, cap and preview, then `POST /cart/photo-lamp`. The mesh-validation policy applies as it does today: INVALID is blocked by default.
- Payment and checkout logic are not touched.

## 5. Admin toggle (optional)

There is no runtime module on/off setting today [V]. Add one key in the existing `Setting` table, such as `lithophane_lamp_module {enabled, shapes[]}`, a small public GET in `settingsRoutes`, and one panel in the admin settings. No schema change. Admin does not display customer photos (privacy), as today.

## 6. Upload limits and privacy

- Client-side processing: photos are decoded and processed in the browser. Server upload happens only at add-to-cart, using the existing limits (photo 15 MB, STL 50 MB, base and cap 25 MB, preview 2 MB, 30 uploads per minute per user) [V].
- Allow-list JPG, JPEG, PNG, WebP; minimum 200 px; downscale to about 4000 px before processing.
- Customers can reference only their own photos (existing backend rule). Generated files are not publicly addressable.
- Keep all drafts in the browser; do not persist photos server-side before the customer adds to cart.

## 7. Performance

- Geometry and 3MF building in a **Web Worker** (typed arrays, transferables); preview mesh at about 1 mm pitch, export at 0.4 mm (0.2 mm optional "fine"); progress and cancel; no blocking of the main thread.
- manifold-3d (WASM) for robust booleans [V: `manifold-3d ^3.5.4` and `three-bvh-csg` already installed, no new dependency]. This also builds the **LED cavity and cable slot** that the current base ignores.
- Dispose geometries, materials and textures on change and unmount.

## 8. Shape-by-shape plan

| Requested | Giftora today | Plan |
|---|---|---|
| Flat lithophane | Rectangle: VALID | Wrap existing; add exposure control |
| Photo frame | Partial (cap only) | New stand-up frame with LED groove |
| Cylinder | NEEDS_REVIEW (seam crack, photo stretched about 3.1 times) | Rebuild: square pixels, visible-window crop, shared seam column |
| Box | Four-sided: INVALID | Rebuild: per-panel photo, mitred corners, one welded shell |
| Arc | Curved: VALID | Wrap existing |
| Polygon | Hexagonal: INVALID; n-sided not parameterised | Rebuild with n sides (3 to 8) |
| Lampshade | Missing | New: conical wrap |
| Ball | Moon: INVALID | Rebuild as a closed shell with front window |
| Ornament | Missing (closest: circular, VALID) | New: outline cut plus hanging loop |
| Heart | INVALID (open outline, no walls, jagged) | Rebuild: smooth outline plus side walls |

Only 3 of the 10 shapes are clean today, so the real work is geometry, not UI. Build and validate one shape at a time behind the `meshValidator`.

## 9. Export and validation

- STL: binary, millimetre units, correct winding, one file per part.
- 3MF: core spec 2015/02, unit millimetre, welded vertices (the existing writer does not weld them), one object per part, build items laid out in print orientation; optional Bambu/Orca per-object metadata. Application tag must not say "Lithobox".
- Every export runs the existing `meshValidator` (VALID / WARNING / NEEDS_REVIEW / INVALID); an INVALID mesh is never presented as production-ready.

## 10. Test plan

1. Unit tests per shape (watertight edge count 0, volume, pixel pitch, aspect, seam) using the node:test and tsx pattern.
2. Worker, export and validator tests; backend tests for new template ids and pricing.
3. Real-browser tests (headless Edge, local mock API) at 375, 390, 430, 768 and 1440 px for upload errors, each shape, parameter changes, export, add to cart, and no sideways overflow.
4. Regression: Name Keychain, Nameplate, QR Stand, existing Photo Lamp, cart and checkout.
5. **Slicer-open tests (Bambu Studio, OrcaSlicer) cannot run on this machine: none of Bambu Studio, OrcaSlicer, PrusaSlicer or Cura is installed [V].** They need a machine with a slicer, with the exported files copied to it.

## 11. Option B: separate generator

- Own repository (a fork), own build, hosted separately (for example a subdomain). Source published with a visible "Source code" link, licence text, attribution to Lithobox Creator by Joly0 and a dated list of our modifications.
- Strip analytics and feedback URLs; replace Lithobox branding; add upload limits.
- **Interface to Giftora (narrow, arm's length):** Giftora opens the generator (page or iframe). The generator returns, via `postMessage` or an HTTP callback, only: shape id, parameters, dimensions, a preview PNG, and the STL/3MF blobs. Giftora validates them with its own server mesh checks and creates the `LithophaneDesign` as in section 4. Giftora imports no generator code and shares no state with it.
- Same Giftora-side file changes as section 3 (route or link, hub card, cart display branch, template ids).
- Needs lawyer sign-off on the boundary; keep coupling low.

## 12. Option A (only with a signed commercial licence)

Port the engine (`geometry`, `litho`, `shapes`, `export`) into `features/lithophaneLamp/`, wrapped in React. Same Giftora-side changes as section 3.

## 13. Risks

| Risk | Mitigation |
|---|---|
| AGPL combined-work exposure | Do not embed Lithobox code (C or B); seek D |
| Large geometry effort (7 of 10 shapes need work) | One shape at a time, behind the validator; ship the valid ones first |
| Half-finished glow work in `LithophaneViewer.tsx`, `lithophaneMaterial.ts`, `lithophaneTransmission.ts` | Do not edit; give the new module its own preview component, or settle that work first |
| Header overflow regression | No header nav item |
| Pricing and validator shared with Photo Lamp | Backend tests; additive template ids only |
| No slicer available for compatibility tests | Test on a machine with Bambu Studio or OrcaSlicer |

## 14. Phased sequence and effort (option C)

| Phase | Scope | Effort |
|---|---|---|
| 0 | Decide option; lawyer review; contact the author (D) | S |
| 1 | Module skeleton, route, hub card, flag, upload and crop UI reusing photoLampStudio | M |
| 2 | Worker, thickness engine, preview, exposure control | M |
| 3 | Valid shapes first: flat, arc; then cylinder, frame | M to L |
| 4 | manifold-3d base with LED cavity and cable slot; lid and closure options | M |
| 5 | Box, polygon, ball, heart rebuilt; lampshade and ornament new | L |
| 6 | STL and 3MF export with validator; slicer tests on another machine | M |
| 7 | Cart and order display branches, template ids, optional admin toggle | M |
| 8 | Full browser, mobile and regression testing | M |

Total: roughly 6 to 10 weeks of focused work for the full set of ten shapes; a usable first release with the valid shapes (flat, arc, cylinder, frame) is about 3 to 4 weeks. Estimates are rough and unvalidated.
