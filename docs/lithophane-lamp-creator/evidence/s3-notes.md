# Lampshade and ornament shapes: notes

Built from `ALGORITHM_SPEC.md` and Giftora code only. Nothing from the reference project's source was opened.
All numbers are from Node (software run of the real generators and the real mesh validator). No browser pass was
done for these two shapes (a combined pass is planned later).

## Files (all new)

- `shapes/lampshade.ts` : `definition`, `generate`, table base (cone groove), hanging spider.
- `shapes/lampshadePanel.ts` : cone/cylinder panel built from the height grid (no booleans), optional top rim.
- `shapes/ornament.ts` : `definition`, `generate` (outline cut with the geometry kernel, loop merged in).
- `shapes/ornamentOutline.ts` : round, hexagon, star and heart outlines, picture-area test, top-edge analysis.
- `shapes/shadeOrnamentKit.ts` : parameter builders (the registry's own are private to that file).
- `shapes/sliverCleanup.ts` : removes zero-area triangles left by boolean cuts, keeps the mesh closed.
- `__tests__/shapesLampshadeOrnament.test.ts` : 63 tests.

No existing file was edited.

## Design decisions

- Lampshade picture width is the circumference at mid-wall, half way up (spec 3.7); rows run along the slant.
  The relief is placed at the same height as its row at radius `inner + t * s` (`s` = slant factor), so the
  distance to the plain inner wall is exactly `t`, and rows never fold over each other on steep cones.
- Smallest inner radius is kept at 4 mm, not the spec's 1 mm: at 1 mm neighbouring vertices of the inner ring sit
  closer than the 0.01 mm weld distance of the validator and slicers and the triangles collapse.
- Table mount: round base with a cone-shaped groove that follows the wall slope, light recess and cable cuts
  (the existing `lampCutters`). Hanging mount: 2 mm x 5 mm inward rim joined to the shade, plus a separate spider
  (ring 3 mm high, hub with 6 mm wall, 3 or 4 spokes 6 mm wide) as part `frame`. The shade prints upside down
  (`printRotationXDeg.lithophane = 180`); the spider prints as built.
- Ornament: the picture is a rectangular relief slab, then intersected with the outline prism (spec 3.0/3.8). The
  hanging loop is merged into the same solid (the exporter puts each part on its own, and a loop printed
  separately would have to be glued). The picture area is the outline shrunk by the border; the loop only adds
  material in the border band. Prints lying flat, picture up (`printRotationXDeg.lithophane = -90`).
- Ornament has no lid or closure: it is a flat keepsake in the spec.

## Bugs found and fixed while building

1. Relief triangles on a cone were oriented with a hint that had a vertical component; steep photo edges flipped
   them. The relief and inner-wall hints are now purely radial (the cylinder was never affected: slope 0).
2. Ornament outline touched the slab's edge at its extreme points (round, hexagon, star), leaving hairline
   triangles. The slab is now 1.071 mm larger on every side (the odd extra keeps rows and columns off round
   numbers).
3. Loop tab's bottom edge landed exactly on a row of the grid (`z = 118.000`), giving non-manifold edges on the
   largest, finest ornaments. The tab now reaches 0.3137 mm lower; the part inside the picture area is cut away
   again, so nothing visible changes.
4. Boolean output still had a few collinear zero-area triangles. `sliverCleanup.ts` splits the neighbouring
   triangle at the middle vertex; unit-tested on a tetrahedron with a deliberate sliver.
5. Hanging loop positions sample the outline's own corners (a star tip, a heart dip) instead of a 0.2 mm scan,
   which missed the tip by 0.24 mm.
6. Default spider socket hole was 29 mm, wider than the default 60 mm shade allows; default is now 26 mm.

## Results (Node, `quality: normal` unless stated, default photo = marker grid)

| Case | Parts | Triangles | ms | Size (mm) |
|---|---|---|---|---|
| lampshade default (table) | lithophane + base | 363,182 | 412 | 128.7 x 128.7 x 109 |
| lampshade narrow top, wide bottom, short | lithophane + base | 274,128 | 216 | 258.7 x 258.7 x 49 |
| lampshade wide top, tall (plain) | lithophane | 537,680 | 108 | 200 x 200 x 250 |
| lampshade cylinder (plain) | lithophane | 225,676 | 63 | 60 x 60 x 100 |
| lampshade pendant default | lithophane + frame | 364,020 | 170 | 120 x 120 x 100 |
| lampshade pendant, four spokes | lithophane + frame | 364,032 | 184 | 120 x 120 x 100 |
| lampshade pendant, wide top | lithophane + frame | 343,298 | 220 | 200 x 200 x 120 |
| lampshade pendant, tiny top (no spider, message) | lithophane | 313,038 | 63 | 120 x 120 x 100 |
| lampshade detailed photo (default) | lithophane + base | 363,182 | 154 | 128.7 x 128.7 x 109 |
| ornament default (round + loop) | lithophane | 2,334 | 836 | 70 x 3.2 x 77.5 |
| ornament hexagon / star / heart (with loop) | lithophane | 1,706 / 1,822 / 2,286 | 619 / 388 / 551 | see tests |
| ornament largest (120 mm) | lithophane | 2,792 | 1,066 | 120 x 3.2 x 127.5 |
| ornament detailed photo, round / star / heart / hexagon | lithophane | 44,614 / 16,324 / 30,134 / 36,074 | 820 / 470 / 629 / 802 | 70 wide |
| ornament detailed photo, 120 mm, fine (detail lowered, message) | lithophane | 186,526 | 4,461 | 120 x 3.2 x 127.5 |

Every part of every case reports `VALID` from `photoLampStudio/geometry/meshValidator.ts`: 0 open edges, 0
non-manifold edges, 0 inconsistent winding, 0 degenerate triangles, one solid, positive volume.

The ornament's low triangle counts on the simple test photo are real: the kernel merges flat areas (flat white,
flat marker). With a busy photo the counts are 16k to 45k at normal detail.

## Tests

`npx --no-install tsx --test` on the new file: 63 of 63 pass. On the whole module + Photo Lamp + QR stand test
folders: 424 of 424 pass. `npm run build`: passes.

## Limitations

- Not run in a browser yet (preview, build time on a phone, worker behaviour).
- Lampshade: a tall portrait photo wraps all the way round, so only a band of it shows (the page warns and offers
  "Whole photo"). The cone's photo is as wide as the circumference at mid-height, so it is slightly compressed at
  the narrow end and stretched at the wide end (this is how the spec defines it). Several pictures per shade, the
  lamp-socket drum base, and the lamp-foot spider are not built (NOT VERIFIED in the spec).
- Ornament: the 120 mm ornament at the finest detail has its detail lowered (about 0.31 mm instead of 0.25 mm) and
  takes about 4.5 s in Node; the boolean step is the cost. Heart outline here is a 60-point polygon (as specced).
- Nothing was checked in a slicer.
