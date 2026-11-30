# Shapes stage 2: box lamp and polygon lamp

Built from `ALGORITHM_SPEC.md` and `SHAPE_BUILDER_GUIDE.md` only (clean-room: the reference project's source was not opened).
Not registered yet: the coordinator adds the two registry and generator entries.

## Files (all new, nothing existing was edited)

- `shapes/prismShell.ts`: the shared builder (picture shell, base, lid, parameter definitions, polygon helpers).
- `shapes/box.ts`: `definition` and `generate` for the box lamp.
- `shapes/polygon.ts`: `definition` and `generate` for the polygon lamp (3, 5, 6 or 8 sides).
- `__tests__/shapesBoxPolygon.test.ts`: 60 tests, all calling the generators directly.

## Design decision (differs from the spec's post-and-panel build, on purpose)

The spec describes loose picture panels standing in a base and slotting into corner posts. Each loose panel would be a separate solid
with the same part name, which the validator reports as several pieces (WARNING, not VALID) and which the cart flow (one
lithophane STL per order) cannot carry. Instead the picture part is ONE closed hollow prism shell:

- every side is a flat picture (square samples, never stretched);
- neighbouring sides meet at a mitred corner whose vertices are shared, so the shell is one watertight solid;
- the outer corners are the requested footprint; the inner wall is the same polygon moved in by the wall thickness T;
- the border (picture border, default 2 mm) stays full thickness all round, so corners are solid;
- it prints upright with no supports; the base and lid are boolean solids (manifold-3d) like the cylinder's.

## Parameters

- Box: front/back width 40..300 (90), side width 40..300 (90), height 40..300 (100).
- Polygon: sides 3/5/6/8 (6), side width 30..200 (60), height 40..300 (100). The default side width is 60 (the spec says 80) so every default stays near 600k triangles.
- Both: photo on every side or the front only, lighting base/plain, lid open/closed/none, the shared base and lithophane parameters (same keys and ranges as the cylinder).

## Results (default settings, Node, ms are build time of all parts without validation)

| Shape | Parts | Triangles | ms | Size (mm, incl. base and lid) |
|---|---|---|---|---|
| box 90 x 90 x 100 | lithophane, base, lid all VALID | 452,632 | 169 | 98.7 x 98.7 x 109.5 |
| polygon 3 sides | all VALID | 226,284 | 83 | 75.1 x 65.0 x 109.5 |
| polygon 5 sides | all VALID | 377,364 | 93 | 107.3 x 102.1 x 109.5 |
| polygon 6 sides | all VALID | 452,696 | 83 | 130.0 x 112.6 x 109.5 |
| polygon 8 sides | all VALID | 603,360 | 98 | 153.6 x 153.6 x 109.5 |
| polygon 8 sides, 200 x 300, fine | all VALID | 904,224 (detail lowered, user told) | 174 | 491.5 x 491.5 x 309.5 |

"VALID" = `meshValidator.ts`: 0 open edges, 0 non-manifold edges, 0 degenerate triangles, consistent winding, one solid, positive volume.

## What the tests prove

- Every part of every shape is VALID at defaults and at 17 extreme parameter sets (smallest and largest sizes, thickest and thinnest walls, 10 mm border, base 5 mm with a 10 mm groove, no cable, side cable, closed lid, no lid, no base, front-only photo).
- Exact sizes: box footprint and height; polygon bounding box, height, a vertex exactly on every outer corner, every side as long as asked.
- A grey disc in the photo stays round, the right size (within 1.4 mm) and centred on EVERY side of a 3-, 5-, 6- and 8-sided lamp and on all four sides of a 120 x 70 box (the audit's old prism lamps sheared the photo; this does not).
- A black marker block lands where it is in the photo; white areas are the thinnest value; the border is the thickest.
- Corner welds: no two vertices share a position, and the shell is one connected solid.
- Thickness never leaves the thinnest..thickest range on any side. Relief rows and columns are 0.4 mm apart (square samples).
- Front-only leaves the other sides plain and thin; "every side" shows the photo on every side.
- Print orientation: the lid is turned 180 degrees (flat top plate on the bed); the shell and base print as built.
- Determinism, cancellation (immediate and part-way), progress ends at 100%, triangle budget (detail lowered with a warning for a huge fine lamp).

Test runs: `shapesBoxPolygon.test.ts` 60/60; all module tests 250 pass, 18 fail (all 18 are lampshade and ornament tests of the other two shape agents, which were mid-build); photoLampStudio plus qrStandStudio 94/94; `npm run build` passes (the new shapes are not imported by the app until they are registered).

## Registration snippet (for the coordinator)

`shapes/registry.ts`: import the definitions and use them in `SHAPE_DEFINITIONS` in place of the two existing `box` and `polygon` entries:

```ts
import { definition as boxDefinition } from './box'
import { definition as polygonDefinition } from './polygon'
// ... in SHAPE_DEFINITIONS, replace the { id: 'box', ... } and { id: 'polygon', ... } objects with:
boxDefinition,
polygonDefinition,
```

`shapes/generators.ts`:

```ts
import { generate as generateBox } from './box'
import { generate as generatePolygon } from './polygon'
// ... in GENERATORS:
box: generateBox,
polygon: generatePolygon,
```

Then add `'box'` and `'polygon'` to the shape lists in `__tests__/shapes.test.ts` and update `registry.test.ts` / `worker.test.ts` if they assume the old parameter keys (the old placeholder box had `photoPanels`; the old polygon had `diameterMm` and 3..12 sides).
The new definitions do not import the registry, so there is no import cycle.

## Limitations

- One photo is shared by every side (or only the front side). The spec's separate photo per panel needs the contract to carry several photos.
- Not built (NOT VERIFIED in the spec, as in stage 1): corner posts and the closure joints (plug, magnet, latch, pegs), the box's rounded corners, the top picture in the lid, base text, steel-disc recess, battery tray.
- The lid is a plain capped ring with a groove for the top edge, with an optional opening in the middle.
- Polygon sides are limited to 3, 5, 6 and 8 as in the spec (the builder itself works for any equal-sided polygon).
- The three-sided lamp is small inside, so the light recess is made smaller (the user is told).
- Not checked in a real browser, in a slicer, or against TypeScript types (none installed).
