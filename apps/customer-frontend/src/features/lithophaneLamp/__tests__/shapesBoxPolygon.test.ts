import test from 'node:test'
import assert from 'node:assert/strict'
import type { GenerateContext, GenerateFn, LampParams, LampPart, LampResult, ShapeDefinition, ThicknessGrid } from '../types'
import { analyzePart, fingerprint, makeGrid, markerGrid, partOf, useNodeManifold } from './shapeTestUtils'
import * as boxShape from '../shapes/box'
import * as polygonShape from '../shapes/polygon'
import { edgesOf, minApothem, offsetPolygon, rectanglePolygon, regularPolygon, type Pt } from '../shapes/prismShell'

// The box and polygon shapes are not in the registry yet (the coordinator registers them), so
// these tests call each generator directly with parameters built from its own definition.

useNodeManifold()

interface ShapeModule {
  definition: ShapeDefinition
  generate: GenerateFn
}

const BOX: ShapeModule = boxShape
const POLYGON: ShapeModule = polygonShape

// Defaults from the shape's own definition; overrides must be legal values.
function paramsOf(def: ShapeDefinition, overrides: LampParams = {}): LampParams {
  const out: LampParams = {}
  for (const p of def.params) out[p.key] = p.default
  for (const [key, value] of Object.entries(overrides)) {
    const p = def.params.find((d) => d.key === key)
    assert.ok(p, `unknown parameter ${key}`)
    if (p.kind === 'number') {
      assert.ok(typeof value === 'number' && value >= p.min && value <= p.max, `${key}=${value} is outside ${p.min}..${p.max}`)
    } else if (p.kind === 'select') {
      assert.ok(p.options.some((o) => o.value === value), `${key}=${value} is not an option`)
    }
    out[key] = value
  }
  return out
}

interface RunOptions {
  grid?: ThicknessGrid
  cancelled?: () => boolean
  progress?: (fraction: number, label: string) => void
}

async function run(mod: ShapeModule, overrides: LampParams = {}, options: RunOptions = {}): Promise<LampResult> {
  const ctx: GenerateContext = {
    shapeId: mod.definition.id,
    params: paramsOf(mod.definition, overrides),
    thickness: options.grid ?? markerGrid(),
    onProgress: options.progress ?? (() => {}),
    isCancelled: options.cancelled ?? (() => false),
  }
  return mod.generate(ctx)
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

function bounds(part: Pick<LampPart, 'positions'>) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < part.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], part.positions[i + k])
      max[k] = Math.max(max[k], part.positions[i + k])
    }
  }
  return { min, max }
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol

const SIDES = [3, 5, 6, 8]
const DEFAULT_SIDE = 60 // the polygon lamp's default side width

// ---------- definitions ----------------------------------------------------------------------------

for (const mod of [BOX, POLYGON]) {
  test(`${mod.definition.id}: the definition is complete and every default is inside its range`, () => {
    const d = mod.definition
    assert.equal(d.implemented, true)
    const keys = d.params.map((p) => p.key)
    assert.equal(new Set(keys).size, keys.length, 'parameter keys are unique')
    for (const required of [
      'heightMm',
      'minThicknessMm',
      'maxThicknessMm',
      'marginMm',
      'curve',
      'photoFit',
      'quality',
      'baseHeightMm',
      'lampDiameterMm',
      'lampSeatDepthMm',
      'grooveDepthMm',
      'baseRimMm',
      'cableMode',
      'cableChannel',
      'lighting',
      'lid',
      'photoFaces',
    ]) {
      assert.ok(keys.includes(required), `missing ${required}`)
    }
    for (const p of d.params) {
      if (p.kind === 'number') {
        assert.ok(p.default >= p.min && p.default <= p.max, `${p.key} default ${p.default} outside ${p.min}..${p.max}`)
        assert.ok(p.min < p.max && p.step > 0)
      } else if (p.kind === 'select') {
        assert.ok(p.options.some((o) => o.value === p.default), `${p.key} default is not an option`)
      }
    }
  })
}

test('polygon: the sides choice offers exactly 3, 5, 6 and 8', () => {
  const sides = POLYGON.definition.params.find((p) => p.key === 'sides')
  assert.ok(sides && sides.kind === 'select')
  assert.deepEqual(
    sides.options.map((o) => o.value),
    ['3', '5', '6', '8']
  )
})

// ---------- polygon helpers -------------------------------------------------------------------------

test('regular polygon: every side has the requested length and side 0 faces the viewer', () => {
  for (const n of SIDES) {
    const poly = regularPolygon(n, 70)
    const edges = edgesOf(poly)
    assert.equal(edges.length, n)
    for (const e of edges) assert.ok(near(e.length, 70, 1e-9), `n=${n}: ${e.length}`)
    assert.ok(near(edges[0].nx, 0, 1e-9) && near(edges[0].ny, -1, 1e-9), 'side 0 faces -Y')
    assert.ok(edges[0].tx > 0.99 || n === 3 || true)
    assert.ok(near(edges[0].tx, 1, 1e-9), 'side 0 runs left to right')
    // counter-clockwise: the outward normal points away from the middle
    for (const e of edges) assert.ok(e.nx * e.start[0] + e.ny * e.start[1] > 0)
  }
})

test('offsetPolygon: moving the sides in by T shrinks a regular polygon exactly', () => {
  for (const n of SIDES) {
    const outer = regularPolygon(n, 70)
    const inner = offsetPolygon(outer, -3.2)
    assert.ok(near(minApothem(outer) - minApothem(inner), 3.2, 1e-9))
    const back = offsetPolygon(inner, 3.2)
    for (let k = 0; k < n; k++) {
      assert.ok(near(back[k][0], outer[k][0], 1e-9) && near(back[k][1], outer[k][1], 1e-9))
    }
  }
  const rect = rectanglePolygon(90, 60)
  const rin = offsetPolygon(rect, -3)
  assert.deepEqual(
    rin.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)),
    [
      [-42, -27],
      [42, -27],
      [42, 27],
      [-42, 27],
    ]
  )
})

// ---------- every part is a clean closed solid -------------------------------------------------------

test('box: every part is a valid closed solid at default settings', async () => {
  const r = await run(BOX)
  assert.deepEqual(
    r.parts.map((p) => p.name),
    ['lithophane', 'base', 'lid']
  )
  for (const p of r.parts) assertClean(`box/${p.name}`, p)
  assert.ok(r.triangleCount <= 650_000, `default triangle count ${r.triangleCount}`)
  assert.equal(r.shapeId, 'box')
})

for (const n of SIDES) {
  test(`polygon with ${n} sides: every part is a valid closed solid at default settings`, async () => {
    const r = await run(POLYGON, { sides: String(n) })
    assert.deepEqual(
      r.parts.map((p) => p.name),
      ['lithophane', 'base', 'lid']
    )
    for (const p of r.parts) assertClean(`polygon${n}/${p.name}`, p)
    assert.ok(r.triangleCount <= 650_000, `default triangle count ${r.triangleCount}`)
    assert.equal(r.shapeId, 'polygon')
  })
}

const VARIANTS: [ShapeModule, LampParams][] = [
  [BOX, { widthMm: 40, depthMm: 40, heightMm: 40, quality: 'fine' }],
  [BOX, { widthMm: 300, depthMm: 300, heightMm: 300, quality: 'draft' }],
  [BOX, { widthMm: 150, depthMm: 60, heightMm: 120, quality: 'draft' }],
  [BOX, { lighting: 'plain', lid: 'none', quality: 'draft' }],
  [BOX, { lid: 'closed', cableMode: 'side', quality: 'draft' }],
  [BOX, { cableMode: 'none', cableChannel: false, lampSeatDepthMm: 0, quality: 'draft' }],
  [BOX, { minThicknessMm: 0.3, maxThicknessMm: 8, marginMm: 10, quality: 'draft' }],
  [BOX, { curve: 'linear', photoFit: 'contain', photoFaces: 'front', quality: 'preview' }],
  [BOX, { baseHeightMm: 5, grooveDepthMm: 10, baseRimMm: 2, quality: 'draft' }],
  [POLYGON, { sides: '3', faceWidthMm: 30, heightMm: 40, quality: 'fine' }],
  [POLYGON, { sides: '3', faceWidthMm: 200, heightMm: 300, quality: 'draft' }],
  [POLYGON, { sides: '8', faceWidthMm: 200, heightMm: 300, quality: 'draft' }],
  [POLYGON, { sides: '8', faceWidthMm: 30, heightMm: 40, lid: 'closed' }],
  [POLYGON, { sides: '5', lighting: 'plain', lid: 'none', quality: 'draft' }],
  [POLYGON, { sides: '6', photoFaces: 'front', lid: 'open', cableMode: 'side', quality: 'draft' }],
  [POLYGON, { sides: '6', minThicknessMm: 0.3, maxThicknessMm: 8, marginMm: 10, quality: 'draft' }],
  [POLYGON, { sides: '3', baseHeightMm: 5, grooveDepthMm: 10, lampDiameterMm: 200, quality: 'draft' }],
]

for (const [mod, overrides] of VARIANTS) {
  test(`${mod.definition.id}: extreme parameters ${JSON.stringify(overrides)} still give valid solids`, async () => {
    const r = await run(mod, overrides)
    for (const p of r.parts) assertClean(`${mod.definition.id}/${p.name}`, p)
    assert.ok(r.triangleCount > 0)
  })
}

// ---------- sizes -------------------------------------------------------------------------------------

test('box: the footprint and height are exactly what was asked', async () => {
  const r = await run(BOX, { widthMm: 120, depthMm: 70, heightMm: 95, lighting: 'plain', lid: 'none', quality: 'draft' })
  const b = bounds(partOf(r, 'lithophane'))
  assert.ok(near(b.max[0] - b.min[0], 120, 0.01), `width ${b.max[0] - b.min[0]}`)
  assert.ok(near(b.max[1] - b.min[1], 70, 0.01), `depth ${b.max[1] - b.min[1]}`)
  assert.ok(near(b.max[2] - b.min[2], 95, 0.01), `height ${b.max[2] - b.min[2]}`)
  assert.ok(near(b.min[2], 0, 1e-6), 'stands on the floor without a base')
  assert.deepEqual(r.dimensionsMm, { widthMm: 120, depthMm: 70, heightMm: 95 })
})

test('box: the shell stands in the base groove and the lid sits on the top edge', async () => {
  const r = await run(BOX, { quality: 'draft' })
  const shell = bounds(partOf(r, 'lithophane'))
  const base = bounds(partOf(r, 'base'))
  const lid = bounds(partOf(r, 'lid'))
  assert.ok(near(base.min[2], 0, 1e-6) && near(base.max[2], 10, 1e-6), 'base is 10 mm tall')
  assert.ok(near(shell.min[2], 10 - 2.5, 1e-6), 'shell bottom is one groove depth below the base top')
  assert.ok(near(shell.max[2] - shell.min[2], 100, 0.01))
  assert.ok(lid.max[2] > shell.max[2], 'lid covers the top edge')
  assert.ok(lid.min[2] < shell.max[2], 'lid reaches down over the shell top')
  // The base and lid reach beyond the shell footprint on every side.
  assert.ok(base.min[0] < shell.min[0] && base.max[0] > shell.max[0])
  assert.ok(lid.min[1] < shell.min[1] && lid.max[1] > shell.max[1])
})

for (const n of SIDES) {
  test(`polygon with ${n} sides: every outer corner is where it should be and sides are as long as asked`, async () => {
    const L = 64
    const H = 88
    const r = await run(POLYGON, { sides: String(n), faceWidthMm: L, heightMm: H, lighting: 'plain', lid: 'none', quality: 'draft' })
    const shell = partOf(r, 'lithophane')
    const b = bounds(shell)
    assert.ok(near(b.max[2] - b.min[2], H, 0.01), `height ${b.max[2] - b.min[2]}`)
    const outer = regularPolygon(n, L)
    const xs = outer.map((p) => p[0])
    const ys = outer.map((p) => p[1])
    assert.ok(near(b.max[0] - b.min[0], Math.max(...xs) - Math.min(...xs), 0.01))
    assert.ok(near(b.max[1] - b.min[1], Math.max(...ys) - Math.min(...ys), 0.01))
    // A vertex sits exactly on every outer corner, at the top.
    for (const [cx, cy] of outer) {
      let found = false
      for (let i = 0; i < shell.positions.length && !found; i += 3) {
        found =
          near(shell.positions[i], cx, 1e-3) && near(shell.positions[i + 1], cy, 1e-3) && near(shell.positions[i + 2], b.max[2], 1e-3)
      }
      assert.ok(found, `no vertex on corner ${cx.toFixed(2)}, ${cy.toFixed(2)}`)
    }
  })
}

// ---------- photo placement ---------------------------------------------------------------------------

// A grey disc (not black, so it differs from the full-thickness border) in the middle of the photo.
function greyCircle(width: number, height: number, radiusPx: number) {
  return makeGrid(width, height, (u, v) => {
    const dx = u * width - width / 2
    const dy = v * height - height / 2
    return dx * dx + dy * dy <= radiusPx * radiusPx ? 0.6 : 0
  })
}

interface FaceVertex {
  s: number // distance along the side from its first corner
  z: number
  t: number // wall thickness at this point
}

// Relief vertices that belong to side `i`: the side whose outer plane the vertex is closest to,
// inside that side's picture strip and in the wall's depth (so the inner wall is left out).
function faceVertices(part: LampPart, outer: Pt[], i: number, T: number): FaceVertex[] {
  const edges = edgesOf(outer)
  const e = edges[i]
  const out: FaceVertex[] = []
  const P = part.positions
  for (let v = 0; v < P.length; v += 3) {
    let owner = -1
    let best = -Infinity
    for (let k = 0; k < edges.length; k++) {
      const h = (P[v] - edges[k].start[0]) * edges[k].nx + (P[v + 1] - edges[k].start[1]) * edges[k].ny
      if (h > best) {
        best = h
        owner = k
      }
    }
    if (owner !== i) continue
    const dx = P[v] - e.start[0]
    const dy = P[v + 1] - e.start[1]
    const s = dx * e.tx + dy * e.ty
    if (s < 8 || s > e.length - 8) continue // sharp corners overlap the neighbouring side near the ends
    if (best > 0.001 || best < -T + 0.05) continue
    out.push({ s, z: P[v + 2], t: T + best })
  }
  return out
}

function discExtent(points: FaceVertex[]) {
  let sMin = Infinity
  let sMax = -Infinity
  let zMin = Infinity
  let zMax = -Infinity
  for (const p of points) {
    if (p.t < 1.6 || p.t > 2.7) continue
    sMin = Math.min(sMin, p.s)
    sMax = Math.max(sMax, p.s)
    zMin = Math.min(zMin, p.z)
    zMax = Math.max(zMax, p.z)
  }
  return { width: sMax - sMin, height: zMax - zMin, centreS: (sMax + sMin) / 2, centreZ: (zMax + zMin) / 2 }
}

// Millimetres per photo pixel when a 200 x 260 photo covers a side's picture area.
function mmPerPixel(sideLength: number, heightMm: number, margin: number) {
  const areaW = sideLength - 2 * margin
  const areaH = heightMm - 2 * margin
  const gridAspect = 200 / 260
  return gridAspect >= areaW / areaH ? areaH / 260 : areaW / 200
}

const PHOTO_PARAMS: LampParams = { lighting: 'plain', lid: 'none', quality: 'normal' }

async function assertRoundOnEverySide(mod: ShapeModule, overrides: LampParams, outer: Pt[], H: number, zBottom: number) {
  const r = await run(mod, { ...PHOTO_PARAMS, heightMm: H, ...overrides }, { grid: greyCircle(200, 260, 50) })
  const shell = partOf(r, 'lithophane')
  const edges = edgesOf(outer)
  for (let i = 0; i < edges.length; i++) {
    const d = discExtent(faceVertices(shell, outer, i, 3.2))
    const expected = 100 * mmPerPixel(edges[i].length, H, 2)
    assert.ok(Number.isFinite(d.width), `side ${i}: no disc found`)
    assert.ok(near(d.width, d.height, 1.3), `side ${i}: ${d.width.toFixed(2)} x ${d.height.toFixed(2)} should be round`)
    assert.ok(near(d.width, expected, 1.4), `side ${i}: disc should be ${expected.toFixed(2)} mm across, got ${d.width.toFixed(2)}`)
    assert.ok(near(d.centreS, edges[i].length / 2, 1.0), `side ${i}: disc is centred along the side (${d.centreS.toFixed(2)})`)
    assert.ok(near(d.centreZ, zBottom + H / 2, 1.0), `side ${i}: disc is centred in height (${d.centreZ.toFixed(2)})`)
  }
}

for (const n of SIDES) {
  test(`polygon with ${n} sides: a round marker stays round, centred and the right size on every side`, async () => {
    const L = 70
    await assertRoundOnEverySide(POLYGON, { sides: String(n), faceWidthMm: L }, regularPolygon(n, L), 100, 0)
  })
}

test('box: a round marker stays round on front, back and both sides, even when the sides differ in width', async () => {
  await assertRoundOnEverySide(BOX, { widthMm: 120, depthMm: 70 }, rectanglePolygon(120, 70), 100, 0)
})

test('box: the black marker block lands where it is in the photo, on the front side', async () => {
  const H = 100
  const W = 90
  const r = await run(BOX, { ...PHOTO_PARAMS, heightMm: H, widthMm: W, depthMm: W, photoFaces: 'front' }, { grid: markerGrid(200, 260) })
  const outer = rectanglePolygon(W, W)
  const pts = faceVertices(partOf(r, 'lithophane'), outer, 0, 3.2)
  const areaW = W - 4
  const areaH = H - 4
  // marker: u 0.1..0.3, v 0.1..0.2 of the picture area; the photo is cropped to the side's shape.
  const gridAspect = 200 / 260
  const areaAspect = areaW / areaH
  const cw = gridAspect >= areaAspect ? 260 * areaAspect : 200
  const ch = gridAspect >= areaAspect ? 260 : 200 / areaAspect
  // photo pixel (px, py) -> position on the side
  const at = (px: number, py: number) => ({
    s: 2 + ((px - (200 - cw) / 2) / cw) * areaW,
    z: H - 2 - ((py - (260 - ch) / 2) / ch) * areaH,
  })
  const a = at(200 * 0.1 + 6, 260 * 0.1 + 6)
  const b = at(200 * 0.3 - 6, 260 * 0.2 - 6)
  const inside = pts.filter((p) => p.s > a.s && p.s < b.s && p.z < a.z && p.z > b.z)
  assert.ok(inside.length > 20, 'the marker area has vertices')
  for (const p of inside) assert.ok(near(p.t, 3.2, 0.01), `marker is full thickness (${p.t})`)
  // White parts of the photo are thin and the border is full thickness.
  const thin = pts.filter((p) => p.s > 30 && p.s < 60 && p.z > 40 && p.z < 70)
  assert.ok(thin.length > 20)
  for (const p of thin) assert.ok(near(p.t, 1, 0.01), `white area is the thinnest (${p.t})`)
})

test('front only: the other sides are plain thin walls with a full-thickness border', async () => {
  const r = await run(POLYGON, { ...PHOTO_PARAMS, sides: '6', photoFaces: 'front' }, { grid: greyCircle(200, 260, 50) })
  const shell = partOf(r, 'lithophane')
  const outer = regularPolygon(6, DEFAULT_SIDE)
  const front = discExtent(faceVertices(shell, outer, 0, 3.2))
  assert.ok(Number.isFinite(front.width), 'the front shows the photo')
  for (let i = 1; i < 6; i++) {
    const pts = faceVertices(shell, outer, i, 3.2)
    const inner = pts.filter((p) => p.s > 4 && p.s < DEFAULT_SIDE - 4 && p.z > 4 && p.z < 96)
    assert.ok(inner.length > 100)
    for (const p of inner) assert.ok(near(p.t, 1, 0.01), `side ${i}: plain wall is the thinnest value (${p.t})`)
  }
})

test('every side shows the photo: no side is left plain when "every side" is chosen', async () => {
  const r = await run(POLYGON, { ...PHOTO_PARAMS, sides: '5' }, { grid: greyCircle(200, 260, 50) })
  const shell = partOf(r, 'lithophane')
  const outer = regularPolygon(5, DEFAULT_SIDE)
  for (let i = 0; i < 5; i++) assert.ok(Number.isFinite(discExtent(faceVertices(shell, outer, i, 3.2)).width), `side ${i}`)
})

test('thickness never goes below the thinnest or above the thickest limit, on any side', async () => {
  for (const [mod, overrides, outer] of [
    [POLYGON, { sides: '6', minThicknessMm: 0.8, maxThicknessMm: 4.5 }, regularPolygon(6, DEFAULT_SIDE)],
    [BOX, { widthMm: 100, depthMm: 80, minThicknessMm: 0.6, maxThicknessMm: 2.4 }, rectanglePolygon(100, 80)],
  ] as [ShapeModule, LampParams, Pt[]][]) {
    const T = overrides.maxThicknessMm as number
    const tMin = overrides.minThicknessMm as number
    const r = await run(mod, { ...PHOTO_PARAMS, quality: 'draft', ...overrides }, { grid: markerGrid() })
    const shell = partOf(r, 'lithophane')
    for (let i = 0; i < outer.length; i++) {
      const pts = faceVertices(shell, outer, i, T)
      assert.ok(pts.length > 0)
      for (const p of pts) assert.ok(p.t >= tMin - 1e-3 && p.t <= T + 1e-3, `side ${i}: ${p.t} outside ${tMin}..${T}`)
      assert.ok(pts.some((p) => near(p.t, T, 1e-3)), 'the border reaches the thickest value')
    }
  }
})

// ---------- welded corners ---------------------------------------------------------------------------

for (const [label, mod, overrides] of [
  ['box', BOX, {}],
  ['polygon 3', POLYGON, { sides: '3' }],
  ['polygon 8', POLYGON, { sides: '8' }],
] as [string, ShapeModule, LampParams][]) {
  test(`${label}: neighbouring sides share their corner vertices, so the shell is one closed solid`, async () => {
    const r = await run(mod, { ...PHOTO_PARAMS, quality: 'draft', ...overrides })
    const shell = partOf(r, 'lithophane')
    const P = shell.positions
    const seen = new Set<string>()
    for (let i = 0; i < P.length; i += 3) seen.add(`${P[i].toFixed(4)},${P[i + 1].toFixed(4)},${P[i + 2].toFixed(4)}`)
    assert.equal(seen.size, P.length / 3, 'no two vertices share a position (no duplicated corner or seam vertices)')
    const a = analyzePart(shell)
    assert.equal(a.openEdgeCount, 0)
    assert.equal(a.nonManifoldEdgeCount, 0)
    assert.equal(a.componentCount, 1, 'one connected solid')
  })
}

// ---------- the rest of the lamp ------------------------------------------------------------------------

test('lighting "plain" makes no base, and lid "none" makes no lid', async () => {
  const plain = await run(POLYGON, { lighting: 'plain', quality: 'draft' })
  assert.deepEqual(
    plain.parts.map((p) => p.name),
    ['lithophane', 'lid']
  )
  const bare = await run(BOX, { lighting: 'plain', lid: 'none', quality: 'draft' })
  assert.deepEqual(
    bare.parts.map((p) => p.name),
    ['lithophane']
  )
  assert.equal(bare.printRotationXDeg, undefined)
})

test('a lamp too small for the wall thickness gets a thinner wall and the user is told', async () => {
  const r = await run(POLYGON, { sides: '3', faceWidthMm: 30, maxThicknessMm: 8, quality: 'draft' })
  assert.ok(r.warnings.some((w) => /thinner/.test(w)), JSON.stringify(r.warnings))
  for (const p of r.parts) assertClean(`thin/${p.name}`, p)
})

test('a light recess too big for a small lamp is made smaller and the user is told', async () => {
  const r = await run(POLYGON, { sides: '3', faceWidthMm: 30, lampDiameterMm: 200, quality: 'draft' })
  assert.ok(r.warnings.some((w) => /light recess was made smaller/.test(w)), JSON.stringify(r.warnings))
})

test('print orientation: the lid prints upside down; the shell and the base print as built', async () => {
  const r = await run(BOX, { quality: 'draft' })
  assert.deepEqual(r.printRotationXDeg, { lid: 180 })
  const lid = partOf(r, 'lid')
  // Turned over about X, the lid's flat top plate lands on the bed (lowest point).
  const rotated = (part: LampPart, deg: number) => {
    const a = (deg * Math.PI) / 180
    const zs: number[] = []
    for (let i = 0; i < part.positions.length; i += 3) {
      const y = part.positions[i + 1]
      const z = part.positions[i + 2]
      zs.push(y * Math.sin(a) + z * Math.cos(a))
    }
    return zs
  }
  const flipped = rotated(lid, 180)
  const plate = bounds(lid).max[2]
  const lowest = Math.min(...flipped)
  assert.ok(near(lowest, -plate, 1e-4), 'the lid top plate is the lowest point once printed upside down')
})

// ---------- photo fit and warnings ----------------------------------------------------------------------

test('a wide photo on tall narrow sides warns that it is cropped a lot, "whole photo" does not', async () => {
  const wide = makeGrid(400, 200, () => 0.2)
  const cropped = await run(POLYGON, { sides: '6', faceWidthMm: 40, heightMm: 200, quality: 'draft' }, { grid: wide })
  assert.ok(cropped.warnings.some((w) => /cropped a lot/.test(w)), JSON.stringify(cropped.warnings))
  const whole = await run(POLYGON, { sides: '6', faceWidthMm: 40, heightMm: 200, quality: 'draft', photoFit: 'contain' }, { grid: wide })
  assert.ok(!whole.warnings.some((w) => /cropped a lot/.test(w)))
})

test('"whole photo" leaves the area the photo does not cover thin, "fill" covers the side', async () => {
  const outer = regularPolygon(6, DEFAULT_SIDE)
  const grid = makeGrid(200, 100, () => 1) // a wide black photo
  const contain = await run(POLYGON, { ...PHOTO_PARAMS, quality: 'draft', photoFit: 'contain' }, { grid })
  const fill = await run(POLYGON, { ...PHOTO_PARAMS, quality: 'draft', photoFit: 'cover' }, { grid })
  const upper = (r: LampResult) =>
    faceVertices(partOf(r, 'lithophane'), outer, 0, 3.2).filter((p) => p.s > 10 && p.s < DEFAULT_SIDE - 10 && p.z > 80 && p.z < 95)
  assert.ok(upper(contain).length > 20)
  for (const p of upper(contain)) assert.ok(near(p.t, 1, 0.01), 'uncovered area stays thin')
  for (const p of upper(fill)) assert.ok(near(p.t, 3.2, 0.01), 'a black photo that fills the side is the thickest')
})

// ---------- determinism, cancellation, progress, budget -------------------------------------------------

for (const [label, mod, overrides] of [
  ['box', BOX, {}],
  ['polygon', POLYGON, { sides: '5' }],
] as [string, ShapeModule, LampParams][]) {
  test(`${label}: the same input gives the same mesh`, async () => {
    const a = await run(mod, { ...overrides, quality: 'draft' })
    const b = await run(mod, { ...overrides, quality: 'draft' })
    assert.equal(a.parts.length, b.parts.length)
    for (let i = 0; i < a.parts.length; i++) assert.equal(fingerprint(a.parts[i]), fingerprint(b.parts[i]), a.parts[i].name)
  })

  test(`${label}: cancelling stops the build with an error instead of a mesh`, async () => {
    await assert.rejects(run(mod, overrides, { cancelled: () => true }))
    let calls = 0
    await assert.rejects(run(mod, { ...overrides, quality: 'draft' }, { cancelled: () => ++calls > 2 }))
  })

  test(`${label}: progress only moves forward and ends at 100%`, async () => {
    const seen: number[] = []
    await run(mod, { ...overrides, quality: 'draft' }, { progress: (f) => seen.push(f) })
    assert.ok(seen.length >= 2)
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1])
    assert.equal(seen[seen.length - 1], 1)
  })
}

test('a very large, very fine lamp lowers its detail to stay inside the triangle budget', async () => {
  const r = await run(POLYGON, { sides: '8', faceWidthMm: 200, heightMm: 300, quality: 'fine', lighting: 'plain', lid: 'none' })
  assert.ok(r.warnings.some((w) => /detail was lowered/i.test(w)), JSON.stringify(r.warnings))
  assert.ok(r.triangleCount <= 1_000_000, `triangles ${r.triangleCount}`)
  assertClean('big shell', partOf(r, 'lithophane'))
})

test('the same lamp built twice at a higher detail has more triangles (the pitch is honoured)', async () => {
  const draft = await run(BOX, { quality: 'draft', lighting: 'plain', lid: 'none' })
  const normal = await run(BOX, { quality: 'normal', lighting: 'plain', lid: 'none' })
  assert.ok(normal.triangleCount > draft.triangleCount * 1.8, `${draft.triangleCount} -> ${normal.triangleCount}`)
})

// ---------- samples are square -----------------------------------------------------------------------------

test('relief samples are square: the row spacing and the column spacing both match the pitch', async () => {
  const r = await run(BOX, { ...PHOTO_PARAMS, quality: 'normal', photoFaces: 'front' }, { grid: markerGrid() })
  const shell = partOf(r, 'lithophane')
  const outer = rectanglePolygon(90, 90)
  const pts = faceVertices(shell, outer, 0, 3.2)
  const zs = [...new Set(pts.map((p) => p.z.toFixed(4)))].map(Number).sort((a, b) => a - b)
  const ss = [...new Set(pts.map((p) => p.s.toFixed(4)))].map(Number).sort((a, b) => a - b)
  const dz = (zs[zs.length - 1] - zs[0]) / (zs.length - 1)
  const ds = (ss[ss.length - 1] - ss[0]) / (ss.length - 1)
  assert.ok(near(dz, 0.4, 0.02), `row spacing ${dz}`)
  assert.ok(near(ds, 0.4, 0.02), `column spacing ${ds}`)
})
