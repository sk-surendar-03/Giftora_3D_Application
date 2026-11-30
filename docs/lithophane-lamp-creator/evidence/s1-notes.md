# Shapes stage 1: browser notes (2026-11-28)

Headless Edge, software GL (SwiftShader), local mock API, non-localhost blocked. Photo: photo-good.png.


## 1440x900
- flat: built in 1363 ms, size 100 × 3 × 132 mm, triangles 4,24,262, longest page freeze 410 ms, warnings: []
- frame: built in 783 ms, size 128 × 67 × 149 mm, triangles 1,64,444, longest page freeze 424 ms, warnings: ["The picture border was widened to 3 mm so the frame lip does not cover the photo.","The picture border was widened to 3 mm so the frame lip does not cover the photo."]
- cylinder: built in 967 ms, size 109 × 109 × 138 mm, triangles 5,06,248, longest page freeze 686 ms, warnings: ["The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose \"Whole photo\".","The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose \"Whole photo\"."]
- arc: built in 829 ms, size 154 × 78 × 108 mm, triangles 1,91,480, longest page freeze 554 ms, warnings: []

## 390x844
- flat: built in 442 ms, size 100 × 3 × 132 mm, triangles 4,24,262, longest page freeze 160 ms, warnings: []
- frame: built in 607 ms, size 128 × 67 × 149 mm, triangles 1,64,444, longest page freeze 354 ms, warnings: ["The picture border was widened to 3 mm so the frame lip does not cover the photo.","The picture border was widened to 3 mm so the frame lip does not cover the photo."]
- cylinder: built in 653 ms, size 109 × 109 × 138 mm, triangles 5,06,248, longest page freeze 437 ms, warnings: ["The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose \"Whole photo\".","The picture wraps all the way round, so only a band of your photo is shown. Use a wide crop, or choose \"Whole photo\"."]
- arc: built in 414 ms, size 154 × 78 × 108 mm, triangles 1,91,480, longest page freeze 170 ms, warnings: []

## Options

## Latest request wins
- cylinder with Whole photo: warnings []

DONE 23/23 checks passed

## Engine notes (written after the run)
- Geometry engine WASM: the worker registers a loader that fetches /manifold.wasm (public/manifold.wasm, the same file the keychain builder uses); verified in the Vite dev server and in the built bundle (generator.worker chunk plus the wasm asset). Tests load the package's own wasm in Node.
- All parts of flat, frame, cylinder and arc report VALID from photoLampStudio/geometry/meshValidator.ts (0 open edges, 0 non-manifold, 0 degenerate, one solid, positive volume).
- Not browser-tested: real GPUs and phones (headless software rendering only), 3MF/STL export (a later stage), slicer import.
