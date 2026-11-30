# Export verification: STL and 3MF

Module: `apps/customer-frontend/src/features/lithophaneLamp/engine/export/`
Date: 2026-11-28. Local verification only.

## What exists

| File | Purpose |
|---|---|
| `validate.ts` | `checkParts`, `ExportError` (`EMPTY`, `INVALID_MESH`, `TOO_LARGE`), limits |
| `stl.ts` | `buildBinaryStl(parts, { solidName? }) -> Uint8Array` |
| `threeMf.ts` | `buildThreeMf(result, opts?) -> Promise<Uint8Array>`, `planLayout` |
| `zip.ts` | `zipFiles` (wraps `fflate`, already a project dependency; fixed timestamps so output is repeatable) |
| `download.ts` | `downloadBytes(bytes, filename, mime)`, `safeFilename(base, ext)` |
| `index.ts` | re-exports, plus `buildPartStlZip(parts, baseName)` (one STL per part in a ZIP) |

No new dependency was added. Nothing is uploaded anywhere: files are built in memory and downloaded by the browser.

### Behaviour

- **STL:** binary, little-endian, millimetres, Z up. 80-byte header that starts with `GIFTORA` (never `solid`). Normals are recomputed from the winding (a zero vector for a degenerate triangle). Attribute bytes are zero. Written into one preallocated buffer with scalar variables, so there are no per-triangle objects.
- **3MF (default, plain core package):** `[Content_Types].xml` first, `_rels/.rels`, `3D/3dmodel.model` with `unit="millimeter"`, one `object` per part (unique ids and names), `basematerials` colours taken from each part's `colorHint`, and one `build` `item` per part. Parts are placed side by side along X with a 10 mm gap, resting on `z = 0`, centred on a 256 mm bed. The mesh XML is written in chunks of 20,000 elements.
- **Print orientation:** each part keeps the orientation the shape builder produced unless the caller passes `partRotationXDeg` (degrees about X, per part name). The transform is a proper rotation (determinant +1), so the winding stays outward.
- **`Metadata/project_settings.config`:** written only when `projectSettingsJson` is supplied.
- **Slicer-style 3MF (`layout: 'bambu'`, opt-in, off by default):** implemented from the layout facts in section 4.3 of `ALGORITHM_SPEC.md` (production extension, component objects in `3D/Objects/*.model`, `Metadata/model_settings.config` with one plate per object, plates 1.2 x bed apart). **It has never been opened in a slicer.**
- **Limits:** a warning above 1,000,000 triangles (the shop's upload limit is also 1,000,000), a hard refusal above 5,000,000. Empty input, `NaN`/`Infinity` coordinates, malformed arrays and out-of-range triangle indices are refused with a readable message.

## Verified by tests (all run locally with `npx --no-install tsx --test`)

`src/features/lithophaneLamp/__tests__/export*.test.ts`: **32 tests, 32 pass, 0 fail** (12 STL, 16 3MF, 3 test-reader self-checks, 1 performance run).

| Area | What is checked |
|---|---|
| STL round trip (12 tests) | Parsed back from bytes: triangle count, exact byte length, header rules, bounding box, volume (box 6000 mm3; cylinder against the closed-form polygon area), unit-length outward normals, zero normal for degenerate triangles, identical bytes for identical input, header sanitising of hostile names |
| STL validity | Parsed-back closed box and cylinder pass the existing Giftora mesh validator (status VALID, 0 open edges, 0 non-manifold edges, positive volume); a box with one triangle removed is correctly reported as not VALID |
| 3MF structure (16 tests) | Unzipped with an independent ZIP reader (central directory, deflate, CRC checked): content-types part first, relationship type and target, `unit`, namespace, metadata with XML escaping, unique object ids across all resources, unique names, vertex and triangle counts equal to the input, vertex coordinates within 1e-5, triangle indices and winding identical to the input and in range, colour handling and fallbacks, build items reference existing objects with 12-number transforms |
| 3MF placement | Each part rests on z = 0, parts do not overlap and keep the 10 mm gap, the arrangement is centred on the bed, sizes and volumes are preserved, a 90 degree X rotation keeps the shape and stays a proper rotation, parsed-back placed parts pass the mesh validator, a layout warning appears when parts cannot fit the bed |
| 3MF slicer-style layout | Structure only: required parts and relationships exist, identifiers are unique, every component points at an existing mesh file, plates and model instances reference existing objects, object settings are written |
| Errors | `EMPTY`, `INVALID_MESH` (NaN, Infinity, bad lengths, out-of-range index, non-typed arrays) and `TOO_LARGE` for > 5,000,000 triangles; a warning for > 1,000,000 |
| Test-reader self-checks (3 tests) | The XML reader rejects 10 kinds of malformed document, the ZIP reader rejects a corrupted byte (CRC) and a truncated package, the STL reader rejects a truncated file, so a green export test means something |

### Performance and memory (500,000 triangles, Node 26, this machine)

| Step | Result |
|---|---|
| `buildBinaryStl` | 39 ms, 23.8 MB output |
| `buildThreeMf` | 1,187 ms, 3.5 MB zipped (33.3 MB of XML before compression), about 100 MB resident-memory growth |
| Independent unzip + CRC of that 3MF | 154 ms |
| Mesh validator on the same mesh | 277 ms, VALID |

Resident-memory deltas are coarse (garbage-collector timing), so treat them as indicative. These are Node figures; a phone browser will be slower, so large exports should run in the worker (planned) and the UI should show progress.

## NOT verified

1. **Opening the files in Bambu Studio, OrcaSlicer, PrusaSlicer or Cura.** No slicer is installed on this machine. Everything above checks the files against the 3MF core structure and against the project's own mesh validator, not against a slicer.
2. **The slicer-style 3MF layout (`layout: 'bambu'`) entirely.** Details taken from public conventions and not confirmed: the config metadata key names other than those in the spec, the content type used for `.config` parts, the row direction of the plate grid (rows run towards -Y here), and whether a slicer wants the production-extension attributes exactly as written. Keep it off in production until it has been opened successfully.
3. **Print orientation per shape.** The export does not know which way each shape should print; the caller must supply `partRotationXDeg` once the shape builders define it.
4. **TypeScript types.** The project has no TypeScript compiler installed. `tsx` strips types without checking them, and the production build does not yet import these files, so the build does not cover them either.
5. **Real browsers.** `downloadBytes` (Blob, temporary anchor, URL revocation) has not been run in a browser.
6. **Very large files on phones.** Memory and time for 500,000+ triangles were measured in Node only.

## Manual checklist for a machine with a slicer

Export both formats from a finished lamp (for example a cylinder with a base and lid) and repeat in **Bambu Studio** and **OrcaSlicer** (and PrusaSlicer if available). Record the slicer version.

1. **Opens without any repair or error prompt.** Note any "geometry data only", "non-manifold" or "mesh errors" dialog; take a screenshot.
2. **Units and size.** The overall size shown in the slicer matches the lamp's dimensions in the app (check width, depth and height in mm). Nothing is 25.4 times too big or small, and nothing is 1000 times off.
3. **Orientation.** Each part sits the intended way up, resting flat on the bed. Parts are not mirrored: text or a photo relief reads correctly, and the lithophane face is on the expected side.
4. **Objects and names.** One object per part, with the names `lithophane`, `base`, `lid`, and no duplicate or merged objects.
5. **Colours.** Parts carry their colours (the 3MF colour hints) or the slicer's default filament without errors.
6. **Plate placement.** The parts lie side by side on the plate, inside the printable area, with a gap and without overlapping. For the slicer-style layout: one plate per object, each centred.
7. **No repair needed.** Run the slicer's mesh check or "fix model": zero errors and zero warnings. Slice the plate and scrub the preview: the walls are closed and no layers are missing or flipped.
8. **Wall and relief thickness.** In the slice preview, the thinnest lithophane areas are at least the minimum thickness set in the app (and printable with the nozzle in use).
9. **STL.** Import the STL (and the per-part STL ZIP contents) the same way: same size, same orientation, no repair prompt.
10. **Re-export test.** Export the same lamp twice: file sizes are identical (the output is repeatable).

If anything fails, note the slicer, version, file and the exact message, and attach the file; then fix the writer before enabling the downloads for customers.
