# Shape builder guide

For whoever builds the next shapes (box, polygon, lampshade, ornament, ball, heart). Four shapes already exist and pass the project's mesh validator: flat, frame, cylinder, arc. Copy their pattern.

Work only from `ALGORITHM_SPEC.md` and Giftora code. Do not open the reference project's source.

All code is under `apps/customer-frontend/src/features/lithophaneLamp/`.

## 1. Adding a shape (exact steps)

1. **Registry.** In `shapes/registry.ts`, give the shape its real parameters and set `implemented: true`. Parameters use `num()`, `sel()`, `tog()`. Spread `...commonParams({})` for the shared ones and `...lampBaseParams(grooveDefault)` if the shape stands in a lamp base. The form is generated from this list, so no UI code is needed.
2. **Generator.** Create `shapes/<id>.ts` exporting a `GenerateFn` (see `shapes/cylinder.ts` for a complete example).
3. **Register.** Add it to `GENERATORS` in `shapes/generators.ts`. A test fails if `implemented` and `GENERATORS` disagree.
4. **Tests.** Add the id to `FOUR` and a few extreme-parameter rows to `VARIANTS` in `__tests__/shapes.test.ts`, plus a size test and a "round marker stays round" test if the photo is mapped onto a new surface. Every part must report `VALID` from `analyzePart`.

## 2. The generator contract

```ts
type GenerateFn = (ctx: GenerateContext) => Promise<LampResult> | LampResult
// ctx.params       resolved, in range, every key present (never undefined)
// ctx.thickness    ThicknessGrid { width, height, data }, 0 = brightest (thin), 1 = darkest (thick)
// ctx.onProgress   (fraction, label): also the cancellation check, it throws when cancelled
// ctx.isCancelled  call it inside long loops and throw (any error) when it returns true
```

Return `finish(shapeId, parts, warnings, printRotationXDeg?)`. Parts are millimetres, Z up, counter-clockwise outward. The worker transfers the typed arrays, so do not keep references to them.

## 3. Coordinate conventions

- Units are millimetres, **Z up**. The viewer is at **-Y**: the picture's front faces -Y.
- Round shapes: angle `theta = 0` faces the viewer; `x = r sin(theta)`, `y = -r cos(theta)`. Increasing theta moves to the viewer's right. The photo's middle faces the viewer; a full wrap puts its seam at the back.
- A flat picture is built in "slot space" (x right, y up, z out of the picture toward the viewer) and stands up in the world as `(x, centreY - z, centreZ + y)`.
- Parts are built in the **assembled** pose, resting on the floor (z = 0) or standing in their base groove.
- Every part must be one closed, outward-facing solid (the validator checks edge use, winding, volume and pieces).

## 4. Print orientation

Parts are built assembled; the export module places them for printing. A generator says how by returning `printRotationXDeg`, a map from part name to degrees. Pass it straight to the export as `partRotationXDeg`.

The rotation is about +X: `y' = y cos a - z sin a`, `z' = y sin a + z cos a`.

| Part | Degrees | Meaning |
|---|---|---|
| Upright panel or tube, base | none | prints as built (no supports needed for a tube) |
| Ring / lid printed upside down | `180` | the roof lands on the bed |
| Frame printed face down | `90` | the front (-Y) face lands on the bed |
| Plate printed on its back | `-90` | the back (+Y) face lands on the bed |
| Picture lying flat, front up | `-90` | the front (-Y) face points up |

A part that is not listed prints as built. See the tests "print orientation" for how to check a rotation.

## 5. Helper APIs

### `shapes/common.ts`
- `num(params, key)`, `flag(params, key)`, `choice(params, key)`: typed reads from `ctx.params`.
- `thicknessSettings(ctx)` returns `{ maxMm (T), minMm, marginMm, curve, fit, pitchMm }`. The thinnest value is already limited to `T - 0.2`.
- `baseSettings(params)` returns the lamp-base settings (keys `baseHeightMm`, `lampDiameterMm`, `lampSeatDepthMm`, `grooveDepthMm`, `baseRimMm`, `cableMode`, `cableChannel`).
- `part(name, rawMesh)`, `finish(...)`, `croppedShare(gridAspect, areaAspect)`.

### `engine/thickness.ts`
- `thicknessFromDarkness(darkness, minMm, maxMm, curve)` the spec's light law (`ABSORPTION_PER_MM = 1.55`, an estimate), or a linear ramp.
- `makeSampler(grid, areaWidthMm, areaHeightMm, 'cover' | 'contain')` returns `{ at(u, v) }` giving darkness at a point of the picture area (u left to right, v top to bottom). Samples are square, so the photo is never stretched.
- `pitchForQuality(q)` (preview 1.0, draft 0.6, normal 0.4, fine 0.25 mm) and `planPitch(pitch, areaMm2, maxTriangles)` which coarsens the pitch to stay inside a triangle budget (tell the user when `lowered` is true).

### `engine/meshBuilder.ts`
- `new MeshBuilder()`: `vertex(x, y, z)` returns an index; `tri(a, b, c, hx, hy, hz)` adds a triangle wound so its normal agrees with the outward hint `(hx, hy, hz)`; `quad(...)`; `strip(chainP, chainQ, hx, hy, hz)` triangulates between two vertex chains of different lengths (used to close walls without T-junctions); `build()` returns `{ positions, indices }`.
- `weldAndClean(positions, indices, epsilon)` merges near-coincident vertices and drops collapsed triangles (already applied to boolean output).
- `boundsOf(parts)`, `signedVolume(positions, indices)`.

### `engine/panels.ts` (no booleans, closed by construction)
- `buildFlatPanel({ widthMm, heightMm, thicknessMm, minThicknessMm, marginMm, pitchMm, curve, sampler, isCancelled, centreYMm, centreZMm })`.
- `buildWrappedPanel({ mode: 'tube' | 'arc', backRadiusMm, heightMm, zTopMm, halfAngleRad?, ... })`. The tube drops the duplicate seam column; the arc has flat end walls. A cone (lampshade) needs the radius to vary with z and the relief to be offset along the surface normal (`t / s`, `s = sqrt(1 + slope^2)`): extend this function rather than copying it.

### `engine/manifold.ts` (the geometry kernel)
- `getManifold()` loads manifold-3d once per worker. The worker entry registers `setManifoldLoader(...)` using `/manifold.wasm` (the file `public/manifold.wasm`, also used by the keychain builder). Tests call `useNodeManifold()` from `__tests__/shapeTestUtils.ts`.
- `new Scope()` tracks WASM objects; call `scope.dispose()` in a `finally` so repeated edits never leak memory.
- `new Solids(wasm, scope)`: `box(x0,x1,y0,y1,z0,z1)`, `cylinder(cx,cy,r,z0,z1)`, `cylinderY(cx,cz,r,y0,y1)`, `prism(points, z0, z1)` (counter-clockwise polygon), `union`, `subtract`, `intersect`, `cut(solid, cutters[])`.
- `manifoldToMesh(solid)` returns a clean `{ positions, indices }` (merges sliver edges under 0.02 mm).
- `roundedRectPoints(...)`, `circleSegments(radius)`.

### `engine/lampBase.ts`
- `fitBaseSettings(settings, maxLampRadius)` clamps a base so it stays buildable and returns warnings.
- `lampCutters(solids, cfg, cx, cy, backEdgeY)`: light recess, cable hole and underside channel.
- `buildRoundBase`, `buildArcBase`, `buildFlatFoot`. Fit clearances are exported constants (`GROOVE_HALF_PLAY_MM`, ...).

## 6. Rules that avoid the bugs already hit

- Never let two cutters share a face (start a channel a millimetre inside the hole it joins): coplanar faces leave sliver triangles. Always pass boolean output through `manifoldToMesh`.
- Build lithophane relief with `MeshBuilder`, not booleans. Share vertices so the surface is closed, and fan a wall's long boundary chain across the few back vertices with `strip` (no extra back surface needed for flat backs).
- Keep a triangle budget (`planPitch`, about 1.2 million) and warn when you lower the detail.
- Check `ctx.isCancelled` at least every few rows of any long loop.
- Parts must each be one watertight solid. If two physical pieces are separate, make them two parts.

## 7. Not done in stage 1

More than one picture per lamp (`pictureCount`), base text, steel-disc recess, battery tray, breakaway support fins, the light-box hood, and the stand holder (their geometry is NOT VERIFIED in the spec). The flat shape's "Standing foot" is a simple slotted block, with no light holder.
