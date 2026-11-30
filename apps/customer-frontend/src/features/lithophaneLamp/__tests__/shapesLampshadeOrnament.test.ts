import test from 'node:test'
import assert from 'node:assert/strict'
import type { GenerateContext, LampParams, LampPart, LampResult, ParamDef, ParamValue, ShapeDefinition, ThicknessGrid } from '../types'
import { analyzePart, boxOf, circleGrid, fingerprint, markerGrid, partOf, useNodeManifold } from './shapeTestUtils'
import * as lampshade from '../shapes/lampshade'
import * as ornament from '../shapes/ornament'
import { thicknessFromDarkness } from '../engine/thickness'
import { removeSlivers } from '../shapes/sliverCleanup'
import { signedVolume } from '../engine/meshBuilder'

useNodeManifold()

type Generate = (ctx: GenerateContext) => Promise<LampResult> | LampResult

function defaultsOf(def: ShapeDefinition): LampParams {
  const out: LampParams = {}
  for (const d of def.params) out[d.key] = d.default
  return out
}

// Complete, in-range parameters for a shape definition (what the app's parameter resolver does).
function resolve(def: ShapeDefinition, overrides: Partial<LampParams> = {}): LampParams {
  const out: LampParams = {}
  for (const d of def.params as ParamDef[]) {
    const raw: ParamValue | undefined = overrides[d.key]
    if (d.kind === 'number') {
      const n = typeof raw === 'number' ? raw : d.default
      out[d.key] = Math.min(d.max, Math.max(d.min, n))
    } else if (d.kind === 'toggle') {
      out[d.key] = typeof raw === 'boolean' ? raw : d.default
    } else {
      out[d.key] = typeof raw === 'string' && d.options.some((o) => o.value === raw) ? raw : d.default
    }
  }
  return out
}

interface RunOptions {
  params?: Partial<LampParams>
  cancelled?: () => boolean
  progress?: (fraction: number, label: string) => void
}

async function run(
  generate: Generate,
  def: ShapeDefinition,
  grid: ThicknessGrid,
  options: RunOptions = {}
): Promise<{ result: LampResult; params: LampParams; ms: number }> {
  const params = resolve(def, options.params)
  const ctx: GenerateContext = {
    shapeId: def.id,
    params,
    thickness: grid,
    onProgress: options.progress ?? (() => {}),
    isCancelled: options.cancelled ?? (() => false),
  }
  const t0 = performance.now()
  const result = await generate(ctx)
  return { result, params, ms: performance.now() - t0 }
}

function assertClean(label: string, part: Pick<LampPart, 'positions' | 'indices'>) {
  const a = analyzePart(part)
  assert.equal(a.status, 'VALID', `${label}: ${a.status} ${JSON.stringify(a.issues.map((i) => i.code))}`)
  assert.equal(a.openEdgeCount, 0, `${label}: open edges`)
  assert.equal(a.nonManifoldEdgeCount, 0, `${label}: non-manifold edges`)
  assert.equal(a.inconsistentWindingEdgeCount, 0, `${label}: winding`)
  assert.equal(a.degenerateTriangleCount, 0, `${label}: degenerate triangles`)
  assert.equal(a.componentCount, 1, `${label}: one solid`)
  assert.ok(a.signedVolumeMm3 > 0, `${label}: outward orientation (volume ${a.signedVolumeMm3})`)
}

const near = (a: number, b: number, tol: number, label: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b} (tolerance ${tol})`)

// ============================================================================================
// LAMPSHADE
// ============================================================================================

const SHADE = lampshade.definition
const shade = (grid: ThicknessGrid, params?: Partial<LampParams>) => run(lampshade.generate, SHADE, grid, { params })


// Depth (world y) of the front-most surface at a point, found by testing every triangle. The kernel
// merges flat areas into a few big triangles, so sampling vertices would miss most of the surface.
function frontDepthAt(part: Pick<LampPart, 'positions' | 'indices'>, x: number, z: number): number | null {
  const p = part.positions
  const idx = part.indices
  let best: number | null = null
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3
    const b = idx[t + 1] * 3
    const c = idx[t + 2] * 3
    const x0 = p[a], z0 = p[a + 2], x1 = p[b], z1 = p[b + 2], x2 = p[c], z2 = p[c + 2]
    const det = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2)
    if (Math.abs(det) < 1e-12) continue
    const l0 = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / det
    const l1 = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / det
    const l2 = 1 - l0 - l1
    if (l0 < -1e-9 || l1 < -1e-9 || l2 < -1e-9) continue
    const y = l0 * p[a + 1] + l1 * p[b + 1] + l2 * p[c + 1]
    if (best === null || y < best) best = y
  }
  return best
}

const T_DEFAULT = 3.2
const TMIN_DEFAULT = 1.0

function dims(r: LampResult): string {
  return `${r.dimensionsMm.widthMm}x${r.dimensionsMm.depthMm}x${r.dimensionsMm.heightMm}`
}

// Radial thickness of the shade's wall at a point, measured at right angles to the wall.
function shadeThickness(x: number, y: number, z: number, Rb: number, slope: number, zBottom: number, T: number): number {
  const s = Math.sqrt(1 + slope * slope)
  const r = Math.hypot(x, y)
  const inner = Rb + slope * (z - zBottom) - T * s
  return (r - inner) / s
}

test('lampshade: definition defaults sit inside their ranges and the shape is marked implemented', () => {
  assert.equal(SHADE.id, 'lampshade')
  assert.equal(SHADE.implemented, true)
  const keys = new Set<string>()
  for (const d of SHADE.params) {
    assert.ok(!keys.has(d.key), `duplicate key ${d.key}`)
    keys.add(d.key)
    if (d.kind === 'number') assert.ok(d.default >= d.min && d.default <= d.max, `${d.key} default in range`)
    if (d.kind === 'select') assert.ok(d.options.some((o) => o.value === d.default), `${d.key} default is an option`)
  }
  for (const key of ['topDiameterMm', 'bottomDiameterMm', 'heightMm', 'mount', 'baseHeightMm', 'minThicknessMm', 'maxThicknessMm', 'quality']) {
    assert.ok(keys.has(key), `has ${key}`)
  }
})

test('lampshade: default (table base) gives valid closed solids', async () => {
  const { result, ms } = await shade(markerGrid())
  console.log(`TABLE lampshade default: parts=${result.parts.map((p) => p.name).join('+')} tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
  assert.equal(result.parts[0].name, 'lithophane')
  assert.deepEqual(result.parts.map((p) => p.name), ['lithophane', 'base'])
  for (const p of result.parts) assertClean(`lampshade/${p.name}`, p)
  assert.equal(result.triangleCount, result.parts.reduce((s, p) => s + p.indices.length / 3, 0))
  assert.ok(result.triangleCount <= 600_000, `default triangle budget: ${result.triangleCount}`)
  assert.equal(result.printRotationXDeg, undefined, 'table shade prints as built')
})

const SHADE_VARIANTS: [string, Partial<LampParams>][] = [
  ['narrow top, wide bottom, short', { topDiameterMm: 30, bottomDiameterMm: 250, heightMm: 40, quality: 'draft' }],
  ['wide top, narrow bottom, tall (plain)', { topDiameterMm: 200, bottomDiameterMm: 40, heightMm: 250, mount: 'plain', quality: 'draft' }],
  ['cylinder (equal diameters, plain)', { topDiameterMm: 60, bottomDiameterMm: 60, mount: 'plain' }],
  ['cylinder on a base', { topDiameterMm: 90, bottomDiameterMm: 90 }],
  ['pendant default', { mount: 'pendant' }],
  ['pendant, four spokes', { mount: 'pendant', spokes: 4 }],
  ['pendant, big socket (clamped)', { mount: 'pendant', socketDiameterMm: 60 }],
  ['pendant, wide top (rim grows)', { mount: 'pendant', topDiameterMm: 200, bottomDiameterMm: 100, heightMm: 120, quality: 'draft' }],
  ['pendant, tiny top (no spider)', { mount: 'pendant', topDiameterMm: 30, bottomDiameterMm: 120 }],
  ['table, cable out the side, big recess', { cableMode: 'side', lampDiameterMm: 200 }],
  ['table, shallow base, deep groove', { baseHeightMm: 5, grooveDepthMm: 10 }],
  ['table, no cable, no seat', { cableMode: 'none', cableChannel: false, lampSeatDepthMm: 0 }],
  ['thick wall', { maxThicknessMm: 8, minThicknessMm: 3 }],
  ['thin wall, linear curve, whole photo', { maxThicknessMm: 1.5, minThicknessMm: 0.3, curve: 'linear', photoFit: 'contain' }],
  ['big border', { marginMm: 10 }],
]

for (const [label, params] of SHADE_VARIANTS) {
  test(`lampshade: ${label} still gives valid solids`, async () => {
    const { result, ms } = await shade(markerGrid(), params)
    console.log(`TABLE lampshade ${label}: parts=${result.parts.map((p) => p.name).join('+')} tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
    for (const p of result.parts) assertClean(`lampshade[${label}]/${p.name}`, p)
    assert.ok(result.triangleCount > 0 && result.triangleCount < 1_600_000, `triangle budget: ${result.triangleCount}`)
  })
}

test('lampshade: exact outer size and height with no mount', async () => {
  const { result, params } = await shade(markerGrid(), { mount: 'plain', topDiameterMm: 60, bottomDiameterMm: 120, heightMm: 100 })
  assert.equal(result.parts.length, 1)
  const b = boxOf(partOf(result, 'lithophane'))
  near(b.max[2] - b.min[2], 100, 1e-3, 'height')
  near(b.min[2], 0, 1e-3, 'rests on z = 0')
  near(b.max[0] - b.min[0], 120, 0.15, 'width equals the bottom diameter')
  near(b.max[1] - b.min[1], 120, 0.15, 'depth equals the bottom diameter')
  assert.equal(params.mount, 'plain')
})

test('lampshade: tall cone with a wide top has its widest point at the top', async () => {
  const { result } = await shade(markerGrid(), { mount: 'plain', topDiameterMm: 160, bottomDiameterMm: 80, heightMm: 120, quality: 'draft' })
  const b = boxOf(partOf(result, 'lithophane'))
  near(b.max[0] - b.min[0], 160, 0.2, 'width equals the top diameter')
  near(b.max[2] - b.min[2], 120, 1e-3, 'height')
})

test('lampshade: with a base the shade stands in the groove and the base is sized to hold it', async () => {
  const { result, params } = await shade(markerGrid(), { topDiameterMm: 60, bottomDiameterMm: 120, heightMm: 100 })
  const lith = boxOf(partOf(result, 'lithophane'))
  const base = boxOf(partOf(result, 'base'))
  const baseHeight = params.baseHeightMm as number
  const groove = params.grooveDepthMm as number
  near(lith.min[2], baseHeight - groove, 1e-3, 'shade bottom is at the groove floor')
  near(lith.max[2] - lith.min[2], 100, 1e-3, 'shade height')
  near(base.min[2], 0, 1e-3, 'base rests on z = 0')
  near(base.max[2], baseHeight, 1e-3, 'base height')
  // Base disc = widest wall radius + groove play + rim.
  near(base.max[0] - base.min[0], 2 * (60 + 0.35 + (params.baseRimMm as number)), 0.3, 'base diameter')
})

test('lampshade: the photo is not stretched at the middle of the wall (a round marker stays round)', async () => {
  const Rt = 30
  const Rb = 60
  const H = 100
  const T = T_DEFAULT
  const { result, params } = await shade(circleGrid(540, 200, 0.25), { mount: 'plain', topDiameterMm: 2 * Rt, bottomDiameterMm: 2 * Rb, heightMm: H })
  const slope = (Rt - Rb) / H
  const s = Math.sqrt(1 + slope * slope)
  const margin = params.marginMm as number
  const slant = H * s
  const zMid = H / 2
  const positions = partOf(result, 'lithophane').positions
  const midWall = (z: number) => Rb + slope * z - (T * s) / 2

  // Dark (full thickness) relief vertices inside the picture area; the plain border is excluded.
  const dark: { theta: number; z: number }[] = []
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    const t = shadeThickness(x, y, z, Rb, slope, 0, T)
    if (t < 0.2) continue // inner ring vertices
    const along = (H - z) * s
    if (along < margin + 0.5 || along > slant - margin - 0.5) continue
    if (t >= T - 0.05) dark.push({ theta: Math.atan2(x, -y), z })
  }
  const row = dark.filter((d) => Math.abs(d.z - zMid) < 0.21)
  assert.ok(row.length > 10, 'dark marker found at mid-height')
  const dTheta = Math.max(...row.map((d) => d.theta)) - Math.min(...row.map((d) => d.theta))
  const arcMm = dTheta * midWall(zMid)
  const column = dark.filter((d) => Math.abs(d.theta) < 0.02)
  assert.ok(column.length > 10, 'dark marker found on the centre column')
  const dz = Math.max(...column.map((d) => d.z)) - Math.min(...column.map((d) => d.z))
  const slantMm = dz * s
  // The disc is 100 px of a 200 px tall photo mapped onto the picture height, so about half of it.
  const areaH = slant - 2 * margin
  const expected = (100 / 200) * areaH
  near(arcMm, expected, 1.6, 'marker width along the wall')
  near(slantMm, expected, 1.6, 'marker height along the wall')
  near(arcMm, slantMm, 1.6, 'marker is round (width equals height)')
})

test('lampshade: the relief steps out where the photo is dark, in the right place', async () => {
  // Picture area of an 80 mm cylinder: 2 pi x 38.4 mm wide, 96 mm tall (about 2.5 : 1).
  const { result } = await shade(markerGrid(250, 100), { mount: 'plain', topDiameterMm: 80, bottomDiameterMm: 80, heightMm: 100 })
  const positions = partOf(result, 'lithophane').positions
  const T = T_DEFAULT
  let darkAt = 0
  let whiteAt = 0
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    const t = shadeThickness(x, y, z, 40, 0, 0, T)
    if (t < 0.2) continue
    const theta = Math.atan2(x, -y) // -pi..pi, and the photo's u = (theta + pi) / 2pi
    const u = (theta + Math.PI) / (2 * Math.PI)
    const v = (100 - z - 2) / 96 // down the wall from the top edge, less the border
    if (u > 0.14 && u < 0.26 && v > 0.12 && v < 0.18 && t > T - 0.05) darkAt++
    if (u > 0.5 && u < 0.6 && v > 0.3 && v < 0.6 && Math.abs(t - TMIN_DEFAULT) < 0.05) whiteAt++
  }
  assert.ok(darkAt > 20, `dark marker block at the expected spot (${darkAt})`)
  assert.ok(whiteAt > 50, `thin (white) area elsewhere (${whiteAt})`)
})

test('lampshade: no seam vertices are duplicated and the columns are evenly spaced all the way round', async () => {
  const { result } = await shade(markerGrid(), { mount: 'plain' })
  const positions = partOf(result, 'lithophane').positions
  const zTop = 100
  const angles: number[] = []
  for (let i = 0; i < positions.length; i += 3) {
    const t = shadeThickness(positions[i], positions[i + 1], positions[i + 2], 60, (30 - 60) / 100, 0, T_DEFAULT)
    if (t < 0.2) continue
    if (Math.abs(positions[i + 2] - zTop) < 1e-4) angles.push(Math.atan2(positions[i], -positions[i + 1]))
  }
  angles.sort((a, b) => a - b)
  const n = angles.length
  assert.ok(n >= 12, 'top row found')
  const step = (2 * Math.PI) / n
  for (let k = 0; k < n - 1; k++) near(angles[k + 1] - angles[k], step, 1e-3, `gap ${k}`)
  near(angles[0] + 2 * Math.PI - angles[n - 1], step, 1e-3, 'gap across the back (the seam)')
  // The seam itself is at the back: the first column sits at theta = -pi (same point as +pi).
  near(Math.abs(angles[0]), Math.PI, 1e-3, 'first column is at the back')
})

test('lampshade: wall thickness stays between the thinnest and thickest settings', async () => {
  const slope = (30 - 60) / 100
  for (const params of [{}, { minThicknessMm: 0.5, maxThicknessMm: 6 }] as Partial<LampParams>[]) {
    const { result, params: used } = await shade(markerGrid(), { mount: 'plain', ...params })
    const T = used.maxThicknessMm as number
    const tMin = Math.min(used.minThicknessMm as number, T - 0.2)
    const positions = partOf(result, 'lithophane').positions
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < positions.length; i += 3) {
      const t = shadeThickness(positions[i], positions[i + 1], positions[i + 2], 60, slope, 0, T)
      if (t < 0.2) continue
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
    }
    assert.ok(lo >= tMin - 0.02, `thinnest ${lo} >= ${tMin}`)
    assert.ok(hi <= T + 0.02, `thickest ${hi} <= ${T}`)
    near(hi, T, 0.02, 'the border reaches the full thickness')
  }
})

test('lampshade: the wall is made thinner when the shade is too narrow to hold it', async () => {
  const { result } = await shade(markerGrid(), { mount: 'plain', topDiameterMm: 30, bottomDiameterMm: 250, heightMm: 40, maxThicknessMm: 8, minThicknessMm: 3 })
  assert.ok(result.warnings.some((w) => /thinner/.test(w)), 'warns about the thinner wall')
  for (const p of result.parts) assertClean('narrow shade', p)
})

test('lampshade: a hanging shade has a rim, a spider that sits under it, and prints upside down', async () => {
  const { result, params } = await shade(markerGrid(), { mount: 'pendant' })
  assert.deepEqual(result.parts.map((p) => p.name), ['lithophane', 'frame'])
  for (const p of result.parts) assertClean(`pendant/${p.name}`, p)
  assert.equal(result.printRotationXDeg?.lithophane, 180, 'the shade prints upside down, rim on the bed')
  assert.equal(result.printRotationXDeg?.frame, undefined, 'the spider prints as built')

  const H = params.heightMm as number
  const shadeBox = boxOf(partOf(result, 'lithophane'))
  const spiderBox = boxOf(partOf(result, 'frame'))
  near(shadeBox.max[2], H, 1e-3, 'shade top')
  // The spider's ring carries the rim: its top is the rim's underside (2 mm below the top edge).
  near(spiderBox.max[2], H - 2, 0.02, 'spider top touches the rim underside')
  near(spiderBox.max[2] - spiderBox.min[2], 3, 0.02, 'spider is 3 mm high')
  // It fits inside the shade with clearance and the socket hole has the requested size.
  const spiderPositions = partOf(result, 'frame').positions
  let maxR = 0
  let minR = Infinity
  for (let i = 0; i < spiderPositions.length; i += 3) {
    const r = Math.hypot(spiderPositions[i], spiderPositions[i + 1])
    maxR = Math.max(maxR, r)
    minR = Math.min(minR, r)
  }
  const slope = (30 - 60) / 100
  const s = Math.sqrt(1 + slope * slope)
  // The wall is wider lower down, so the tightest point is the top of the spider (2 mm below the edge).
  const innerAtSpiderTop = 60 + slope * (H - 2) - T_DEFAULT * s
  assert.ok(maxR < innerAtSpiderTop, `spider (${maxR}) fits inside the shade (${innerAtSpiderTop})`)
  near(maxR, innerAtSpiderTop - 0.5, 0.05, 'spider has 0.5 mm clearance')
  near(minR, (params.socketDiameterMm as number) / 2, 0.15, 'socket hole radius')
  // Rotating the shade 180 degrees about X puts the rim plane on the bed.
  const lith = partOf(result, 'lithophane').positions
  let rimVertices = 0
  for (let i = 0; i < lith.length; i += 3) if (Math.abs(lith[i + 2] - H) < 1e-4) rimVertices++
  assert.ok(rimVertices > 100, 'the top of the shade is a flat face that lands on the bed')
})

test('lampshade: spider spokes follow the setting and a too-small top skips the spider with a message', async () => {
  const four = await shade(markerGrid(), { mount: 'pendant', spokes: 4 })
  const three = await shade(markerGrid(), { mount: 'pendant', spokes: 3 })
  assert.ok(partOf(four.result, 'frame').indices.length !== partOf(three.result, 'frame').indices.length, 'spoke count changes the spider')
  const small = await shade(markerGrid(), { mount: 'pendant', topDiameterMm: 30, bottomDiameterMm: 120 })
  assert.equal(small.result.parts.some((p) => p.name === 'frame'), false, 'no spider fits in a 30 mm top')
  assert.ok(small.result.warnings.some((w) => /spider/.test(w)), 'explains why')
  const big = await shade(markerGrid(), { mount: 'pendant', socketDiameterMm: 60 })
  assert.ok(big.result.warnings.some((w) => /socket hole was made smaller/.test(w)), 'clamps a socket hole that does not fit')
})

test('lampshade: warns when the wall leans out steeply in print position', async () => {
  const steepAsBuilt = await shade(markerGrid(), { mount: 'plain', topDiameterMm: 200, bottomDiameterMm: 40, heightMm: 60, quality: 'draft' })
  assert.ok(steepAsBuilt.result.warnings.some((w) => /leans out steeply/.test(w)), 'wide top printed as built')
  const steepHanging = await shade(markerGrid(), { mount: 'pendant', topDiameterMm: 40, bottomDiameterMm: 200, heightMm: 60, quality: 'draft' })
  assert.ok(steepHanging.result.warnings.some((w) => /leans out steeply/.test(w)), 'wide bottom printed upside down')
  const fine = await shade(markerGrid(), {})
  assert.ok(!fine.result.warnings.some((w) => /leans out steeply/.test(w)), 'default shade is fine')
})

test('lampshade: is deterministic', async () => {
  const a = await shade(markerGrid(), {})
  const b = await shade(markerGrid(), {})
  assert.deepEqual(
    a.result.parts.map((p) => fingerprint(p)),
    b.result.parts.map((p) => fingerprint(p))
  )
})

test('lampshade: cancellation stops the build', async () => {
  await assert.rejects(
    () => run(lampshade.generate, SHADE, markerGrid(), { params: { mount: 'plain' }, cancelled: () => true }),
    (err: unknown) => err instanceof Error
  )
})

test('lampshade: the detail is lowered, with a message, when a big shade would be too heavy', async () => {
  const { result } = await shade(markerGrid(), { topDiameterMm: 200, bottomDiameterMm: 250, heightMm: 250, mount: 'plain', quality: 'fine' })
  assert.ok(result.warnings.some((w) => /detail was lowered/.test(w)))
  assert.ok(result.triangleCount < 1_700_000, `triangle budget: ${result.triangleCount}`)
  for (const p of result.parts) assertClean('big shade', p)
})

// ============================================================================================
// ORNAMENT
// ============================================================================================

const ORN = ornament.definition
const orn = (grid: ThicknessGrid, params?: Partial<LampParams>, extra: Omit<RunOptions, 'params'> = {}) =>
  run(ornament.generate, ORN, grid, { params, ...extra })

test('ornament: definition defaults sit inside their ranges and the shape is marked implemented', () => {
  assert.equal(ORN.id, 'ornament')
  assert.equal(ORN.implemented, true)
  const keys = new Set<string>()
  for (const d of ORN.params) {
    assert.ok(!keys.has(d.key), `duplicate key ${d.key}`)
    keys.add(d.key)
    if (d.kind === 'number') assert.ok(d.default >= d.min && d.default <= d.max, `${d.key} default in range`)
    if (d.kind === 'select') assert.ok(d.options.some((o) => o.value === d.default), `${d.key} default is an option`)
  }
  for (const key of ['diameterMm', 'outline', 'hangLoop', 'hangHoleMm', 'minThicknessMm', 'maxThicknessMm', 'marginMm', 'quality']) {
    assert.ok(keys.has(key), `has ${key}`)
  }
})

test('ornament: default (round with a hanging loop) is one valid closed solid', async () => {
  const { result, ms } = await orn(markerGrid(200, 200))
  console.log(`TABLE ornament default: parts=${result.parts.map((p) => p.name).join('+')} tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
  assert.deepEqual(result.parts.map((p) => p.name), ['lithophane'])
  assertClean('ornament', result.parts[0])
  assert.ok(result.triangleCount <= 600_000, `default triangle budget: ${result.triangleCount}`)
  assert.equal(result.printRotationXDeg?.lithophane, -90, 'prints lying flat, picture up')
})

const ORNAMENT_VARIANTS: [string, Partial<LampParams>][] = [
  ['round, no loop', { hangLoop: false }],
  ['hexagon', { outline: 'hexagon' }],
  ['hexagon, no loop', { outline: 'hexagon', hangLoop: false }],
  ['star', { outline: 'star' }],
  ['star, no loop', { outline: 'star', hangLoop: false }],
  ['heart', { outline: 'heart' }],
  ['heart, no loop', { outline: 'heart', hangLoop: false }],
  ['smallest', { diameterMm: 40, hangHoleMm: 2 }],
  ['largest', { diameterMm: 120, quality: 'draft' }],
  ['largest star', { diameterMm: 120, outline: 'star', quality: 'draft' }],
  ['large hole', { hangHoleMm: 10 }],
  ['thick', { maxThicknessMm: 8, minThicknessMm: 3 }],
  ['thin, linear, whole photo', { maxThicknessMm: 1.5, minThicknessMm: 0.3, curve: 'linear', photoFit: 'contain' }],
  ['border 10 mm', { marginMm: 10 }],
  ['heart, border 10 mm', { outline: 'heart', marginMm: 10 }],
  ['preview detail', { quality: 'preview' }],
]

for (const [label, params] of ORNAMENT_VARIANTS) {
  test(`ornament: ${label} still gives one valid solid`, async () => {
    const { result, ms } = await orn(markerGrid(200, 200), params)
    console.log(`TABLE ornament ${label}: parts=${result.parts.map((p) => p.name).join('+')} tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
    assert.equal(result.parts.length, 1)
    assertClean(`ornament[${label}]`, result.parts[0])
    assert.ok(result.triangleCount > 0 && result.triangleCount < 1_600_000, `triangle budget: ${result.triangleCount}`)
  })
}

test('ornament: a border wider than the picture leaves a plain solid with a message', async () => {
  const { result } = await orn(markerGrid(200, 200), { diameterMm: 40, outline: 'star', marginMm: 10, hangLoop: false })
  assert.ok(result.warnings.some((w) => /border covers the whole ornament/.test(w)), 'explains the empty picture')
  assertClean('plain star', result.parts[0])
})

test('ornament: exact size of a round ornament without and with the loop', async () => {
  const plain = await orn(markerGrid(200, 200), { diameterMm: 70, hangLoop: false })
  const pb = boxOf(plain.result.parts[0])
  near(pb.max[0] - pb.min[0], 70, 0.1, 'width')
  near(pb.max[2] - pb.min[2], 70, 0.1, 'height')
  near(pb.min[2], 0, 0.03, 'lowest point rests on z = 0')
  near(pb.min[1], -T_DEFAULT / 2, 1e-3, 'front face')
  near(pb.max[1], T_DEFAULT / 2, 1e-3, 'back face')

  const looped = await orn(markerGrid(200, 200), { diameterMm: 70, hangHoleMm: 4, hangLoop: true })
  const lb = boxOf(looped.result.parts[0])
  const loopWidth = 4 + 2 * Math.max(2.5, 4 / 2) // 9 mm
  // Ring centre = top of the outline + 1 mm + half the hole; the loop reaches half its width above that.
  const expectedTop = 70 + 1 + 2 + loopWidth / 2
  near(lb.max[2], expectedTop, 0.12, 'top of the loop')
  near(lb.max[0] - lb.min[0], 70, 0.1, 'the loop does not widen the ornament')
  near(lb.min[1], -T_DEFAULT / 2, 1e-3, 'loop is as thick as the picture (front)')
  near(lb.max[1], T_DEFAULT / 2, 1e-3, 'loop is as thick as the picture (back)')
})

test('ornament: hexagon, star and heart outlines have their documented shapes', async () => {
  const hex = boxOf((await orn(markerGrid(200, 200), { outline: 'hexagon', diameterMm: 80, hangLoop: false })).result.parts[0])
  near(hex.max[0] - hex.min[0], 80, 0.05, 'hexagon: size is across the corners')
  near(hex.max[2] - hex.min[2], 80 * Math.cos(Math.PI / 6), 0.05, 'hexagon: flat top and bottom (apothem x 2)')

  const star = boxOf((await orn(markerGrid(200, 200), { outline: 'star', diameterMm: 80, hangLoop: false })).result.parts[0])
  // Five points, one up: the height is outer radius + outer radius x cos(36 degrees); the width is 2 R sin(72).
  const R = 40
  near(star.max[2] - star.min[2], R + R * Math.cos(Math.PI / 5), 0.05, 'star: height')
  near(star.max[0] - star.min[0], 2 * R * Math.sin((2 * Math.PI) / 5), 0.05, 'star: width')

  const heart = boxOf((await orn(markerGrid(200, 200), { outline: 'heart', diameterMm: 80, hangLoop: false })).result.parts[0])
  near(heart.max[0] - heart.min[0], 80, 0.6, 'heart: width is the size')
  near(heart.max[2] - heart.min[2], 72, 0.6, 'heart: height is 0.9 x the size')
})

test('ornament: the photo lands in the right place and stays round', async () => {
  const T = T_DEFAULT
  const part = (await orn(markerGrid(200, 200), { diameterMm: 70, hangLoop: false })).result.parts[0]
  const cz = 35
  const areaW = 70 - 2 * 2
  // Marker block: u 0.1..0.3, v 0.1..0.2 of the picture; its centre is at u 0.2, v 0.15.
  const mx = -areaW / 2 + 0.2 * areaW
  const mz = cz + areaW / 2 - 0.15 * areaW
  near(frontDepthAt(part, mx, mz) ?? 99, -T / 2, 0.02, 'dark marker block is full thickness (front-most)')
  near(frontDepthAt(part, 0, cz) ?? 99, T / 2 - TMIN_DEFAULT, 0.02, 'white centre is thin')
  near(frontDepthAt(part, 0, cz + 28) ?? 99, T / 2 - TMIN_DEFAULT, 0.02, 'white area near the top is thin')

  // A black disc whose diameter is half the picture shows as a round dent of that size.
  const disc = (await orn(circleGrid(300, 300, 0.25), { diameterMm: 70, hangLoop: false })).result.parts[0]
  const scan = (alongX: boolean) => {
    let lo = Infinity
    let hi = -Infinity
    for (let k = -300; k <= 300; k++) {
      const d = k * 0.1
      const depth = alongX ? frontDepthAt(disc, d, cz) : frontDepthAt(disc, 0, cz + d)
      // Half way between the dark (full thickness) and white (thinnest) surface depth: where the edge is.
      if (depth !== null && depth < (-T / 2 + (T / 2 - TMIN_DEFAULT)) / 2) {
        lo = Math.min(lo, d)
        hi = Math.max(hi, d)
      }
    }
    return hi - lo
  }
  const expected = areaW / 2 // the disc is 150 px of 300 px
  near(scan(true), expected, 0.6, 'disc width')
  near(scan(false), expected, 0.6, 'disc height')
})

test('ornament: the loop adds material only in the border band and keeps its hole open', async () => {
  const hole = 4
  const looped = (await orn(markerGrid(200, 200), { diameterMm: 70, hangHoleMm: hole, hangLoop: true })).result.parts[0]
  const plain = (await orn(markerGrid(200, 200), { diameterMm: 70, hangLoop: false })).result.parts[0]
  const cz = 35
  const ringZ = cz + 35 + 1 + hole / 2
  // The hole is open: nothing at its centre, and its wall is at the requested radius.
  assert.equal(frontDepthAt(looped, 0, ringZ), null, 'the hole is open at its centre')
  assert.notEqual(frontDepthAt(looped, 0, ringZ + hole / 2 + 0.3), null, 'material just outside the hole')
  assert.notEqual(frontDepthAt(looped, hole / 2 + 0.3, ringZ), null, 'material beside the hole')
  assert.equal(frontDepthAt(looped, hole / 2 - 0.3, ringZ), null, 'no material just inside the hole edge')
  // Inside the picture area the loop must not change the relief at all.
  let checked = 0
  for (let ix = -6; ix <= 6; ix++) {
    for (let iz = -6; iz <= 6; iz++) {
      const x = ix * 4.5
      const z = cz + iz * 4.5
      if (Math.hypot(x, z - cz) > 28) continue
      const a = frontDepthAt(looped, x, z)
      const b = frontDepthAt(plain, x, z)
      assert.ok(a !== null && b !== null, 'surface exists')
      near(a as number, b as number, 0.005, `same relief inside the picture at (${x}, ${z - cz})`)
      checked++
    }
  }
  assert.ok(checked > 40, 'enough points checked')
})

test('ornament: loop sits on the highest and lowest points of the top edge (star tip and heart dip)', async () => {
  const star = boxOf((await orn(markerGrid(200, 200), { outline: 'star', diameterMm: 80, hangHoleMm: 4 })).result.parts[0])
  const starNoLoop = boxOf((await orn(markerGrid(200, 200), { outline: 'star', diameterMm: 80, hangLoop: false })).result.parts[0])
  // Ring centre is 1 mm + half the hole above the tip; the ring reaches half the loop width further.
  near(star.max[2] - starNoLoop.max[2], 1 + 2 + 4.5, 0.12, 'star: loop above the tip')

  const heart = boxOf((await orn(markerGrid(200, 200), { outline: 'heart', diameterMm: 80, hangHoleMm: 4 })).result.parts[0])
  const heartNoLoop = boxOf((await orn(markerGrid(200, 200), { outline: 'heart', diameterMm: 80, hangLoop: false })).result.parts[0])
  assert.ok(heart.max[2] > heartNoLoop.max[2] - 3, 'heart: loop sits at the top edge')
})

test('ornament: depth never leaves the slab, and is deterministic', async () => {
  const T = T_DEFAULT
  const a = (await orn(markerGrid(200, 200), { outline: 'star' })).result.parts[0]
  for (let i = 1; i < a.positions.length; i += 3) {
    assert.ok(a.positions[i] >= -T / 2 - 1e-4 && a.positions[i] <= T / 2 + 1e-4, 'inside the slab depth')
  }
  const b = (await orn(markerGrid(200, 200), { outline: 'star' })).result.parts[0]
  assert.equal(fingerprint(a), fingerprint(b))
})

test('ornament: cancellation stops the build', async () => {
  await assert.rejects(() => orn(markerGrid(200, 200), {}, { cancelled: () => true }), (err: unknown) => err instanceof Error)
})

test('ornament: the printed-flat rotation puts the picture face up', async () => {
  const { result } = await orn(markerGrid(200, 200), { hangLoop: false })
  const deg = result.printRotationXDeg?.lithophane ?? 0
  const a = (deg * Math.PI) / 180
  // The picture faces -Y; after rotating about X by `deg` its normal must point up (+Z).
  const nz = -1 * Math.sin(a) // z' = y sin a + z cos a with (y, z) = (-1, 0)
  assert.ok(nz > 0.999, `front face points up after the print rotation (${nz})`)
})

// ============================================================================================
// SLIVER CLEANUP
// ============================================================================================

test('sliver cleanup: a zero-area triangle on a closed mesh is removed and the mesh stays closed', () => {
  // Tetrahedron A B C D with a vertex M on edge A-B. The top face is split at M; the bottom face is
  // not, so a zero-area triangle (A, B, M) closes the gap.
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10, 5, 0, 0])
  const [A, B, C, D, M] = [0, 1, 2, 3, 4]
  const withSliver = new Uint32Array([A, C, B, A, M, D, M, B, D, A, D, C, B, C, D, A, B, M])
  const before = analyzePart({ positions, indices: withSliver })
  assert.equal(before.degenerateTriangleCount, 1, 'starts with one sliver')
  const cleaned = removeSlivers(positions, withSliver)
  const after = analyzePart({ positions, indices: cleaned })
  assert.equal(after.status, 'VALID', `after cleanup: ${after.status} ${JSON.stringify(after.issues.map((i) => i.code))}`)
  assert.equal(after.degenerateTriangleCount, 0)
  assert.equal(after.openEdgeCount, 0)
  assert.equal(after.nonManifoldEdgeCount, 0)
  assert.equal(after.inconsistentWindingEdgeCount, 0)
  assert.equal(cleaned.length, withSliver.length, 'the sliver and its neighbour are replaced by two triangles')
  near(signedVolume(positions, cleaned), 10 * 10 * 10 / 6, 1e-3, 'volume unchanged')
})

test('sliver cleanup: a mesh without slivers comes back unchanged', () => {
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10])
  const tetra = new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3])
  assert.deepEqual(Array.from(removeSlivers(positions, tetra)), Array.from(tetra))
})

// ============================================================================================
// A PHOTO WITH REAL DETAIL
// ============================================================================================

// Busy, photo-like content: rings, stripes and fine noise, so almost every cell of the relief differs.
function detailedGrid(width: number, height: number): ThicknessGrid {
  let seed = 12345
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const data = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width
      const v = y / height
      const rings = 0.5 + 0.5 * Math.sin(40 * Math.hypot(u - 0.5, v - 0.5))
      const stripes = 0.5 + 0.5 * Math.sin(60 * u + 20 * Math.sin(10 * v))
      const value = 0.45 * rings + 0.35 * stripes + 0.2 * noise()
      data[y * width + x] = Math.min(1, Math.max(0, value))
    }
  }
  return { width, height, data }
}

test('lampshade: a photo with real detail builds within the triangle budget at default settings', async () => {
  const { result, ms } = await shade(detailedGrid(700, 260))
  console.log(`TABLE lampshade detailed photo: parts=${result.parts.map((p) => p.name).join('+')} tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
  assert.ok(result.triangleCount <= 600_000, `default triangle budget: ${result.triangleCount}`)
  for (const p of result.parts) assertClean(`lampshade detailed/${p.name}`, p)
})

test('ornament: a photo with real detail builds within the triangle budget at default settings', async () => {
  for (const outline of ['round', 'star', 'heart', 'hexagon']) {
    const { result, ms } = await orn(detailedGrid(400, 400), { outline })
    console.log(`TABLE ornament detailed photo (${outline}): tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)}`)
    assert.ok(result.triangleCount <= 600_000, `${outline}: default triangle budget: ${result.triangleCount}`)
    assertClean(`ornament detailed ${outline}`, result.parts[0])
  }
})

test('ornament: the largest ornament with a detailed photo stays inside the budget and valid', async () => {
  const { result, ms } = await orn(detailedGrid(500, 500), { diameterMm: 120, quality: 'fine' })
  console.log(`TABLE ornament detailed largest fine: tris=${result.triangleCount} ms=${ms.toFixed(0)} dims=${dims(result)} warnings=${result.warnings.length}`)
  assert.ok(result.triangleCount <= 1_200_000, `triangle budget: ${result.triangleCount}`)
  assertClean('ornament detailed largest', result.parts[0])
})
