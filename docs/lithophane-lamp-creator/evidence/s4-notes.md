# s4 notes: ball and heart shapes (finished)

Clean-room: built from ALGORITHM_SPEC.md, SHAPE_BUILDER_GUIDE.md and Giftora code only. The Lithobox clone and the L1 notes were not opened.

## Files created (nothing existing was edited)
- `shapes/ball.ts`: `definition` + `generate`
- `shapes/heart.ts`: `definition` + `generate` (+ exported `heartOutline`)
- `shapes/ballHeartKit.ts`: parameter builders (copies of registry.ts's private `num`/`sel`/`tog`/common and lamp-base params) and `collapseSlivers`
- `__tests__/shapesBallHeart.test.ts` (57 tests) and `__tests__/shapesBallHeartKit.ts` (test helpers, not a test file)

## Results, detailed photo (320 x 260 pixels), node, validator = photoLampStudio `meshValidator`
| Shape | ms | triangles | size mm (w x d x h) | parts |
|---|---|---|---|---|
| ball default (on a base) | 552 | 579k | 195.6 x 196.6 x 188.8 | lithophane VALID (575k), base VALID (3.7k) |
| ball standalone + cable hole | 4471 | 574k | 195.6 x 196.6 x 182.8 | lithophane VALID |
| ball, wrap-around band | 272 | 579k | 199.6 x 196.5 x 188.8 | lithophane VALID, base VALID |
| heart default (on a base) | 1941 | 78k | 120 x 77.9 x 116 | lithophane VALID (77k), base VALID (0.9k) |
| heart plain + hanging loop | 1794 | 77k | 120 x 3.2 x 110 | lithophane VALID |

VALID means 0 open edges, 0 non-manifold edges, 0 winding errors, 0 zero-area triangles, one solid, positive volume.

## Definitions of size
- Ball: diameter is the outside diameter where the plastic is thickest (full thickness `T`); plain thin areas sit up to `T - tMin` lower, so the reported width is below the diameter unless the photo is dark at the equator. Height is measured from the flat cut to the top of the full-thickness sphere; the plain thin cap is `T - tMin` lower. The ball stands 4 mm (groove depth) inside its base.
- Heart: width and height are exact (outline bounding box); the flat bottom stands inside the groove of the foot.

## Mapping (verified by tests)
- Ball front window: a round mark in the middle of the photo lands centred on the front of the band (within 1 degree) as a disc 24.5 degrees in radius in every direction (not stretched).
- Ball wrap-around band: the left third of the photo lands on the viewer's left, only between longitude -90 and -23 degrees and inside the band latitudes.
- Heart: the photo area is the heart's bounding box minus the border; a 29 mm mark stays a 29 mm circle (all four reaches within 1.6 mm) and the border band is full thickness all round; no vertex lies outside the outline.

## Problems met and how they were solved
- Heart loop joined as a separate 3D solid left 10 collinear sliver triangles (flush faces). Fixed by adding the loop and its hole to the 2D outline the relief is cut to, with the relief built tall enough to cover it: no 3D union remains.
- Standalone ball cable hole: `manifoldToMesh` (simplify) took 5.8 s and decimated the relief; a plain conversion was fast but left 4 slivers. Now plain conversion + `collapseSlivers` (merges the middle vertex of any triangle thinner than 0.02 mm): 3.5-4.5 s, VALID, full relief kept.
- Heart and base meshes go through `manifoldToMesh`, which simplifies within 0.02 mm (far below a printable layer): flat plateaus and very gentle relief use fewer triangles. This is why the heart is ~77k triangles, not ~165k.

## Registration snippet (the coordinator applies it)
`shapes/generators.ts`:
```ts
import { generate as generateBall } from './ball'
import { generate as generateHeart } from './heart'
// in GENERATORS:
  ball: generateBall,
  heart: generateHeart,
```
`shapes/registry.ts`: replace the `ball` and `heart` entries of `SHAPE_DEFINITIONS` with
```ts
import { definition as ballDefinition } from './ball'
import { definition as heartDefinition } from './heart'
// ... in the array, where the old entries were:
  ballDefinition,
  heartDefinition,
```
(`ball.ts` and `heart.ts` import only from `../engine/*`, `../types`, `./common` and `./ballHeartKit`, so there is no circular import with registry.ts.) The registry test (implemented flags vs GENERATORS) will then agree.

## Tests run
- `shapesBallHeart.test.ts`: 57/57 pass (about 45 s).
- All lamp-creator module tests: 329/330 pass; the one failure is `ornament: the largest ornament with a detailed photo ...`, from another agent's shape, not from these files.
- photoLampStudio + qrStandStudio: 94/94 pass.
- `npm run build`: passes.

## Limitations
- Not built (spec geometry NOT VERIFIED or out of scope): the ball's back photo, socket-inside-the-ball plate, feet, base text; the heart's upright light holder (spec's "stand") and "lies flat" foot, and a heart-shaped printing aid.
- The ball's groove is cylindrical while the ball flares outwards above the cut, so the ball sits with some play in its groove.
- Front projection beyond 90 degrees from the photo centre with low "edge correction" clamps the straight-on view (slight smear at the extreme edge of very wide windows).
- Standalone ball with the cable hole takes about 4 s (one boolean on a 575k-triangle shell); everything else builds in under 2 s.
- Not browser-tested here (the coordinator does one combined pass).
