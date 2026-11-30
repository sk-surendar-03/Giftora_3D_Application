import test from 'node:test'
import assert from 'node:assert/strict'
import type { LampParams, LampShapeId, WorkerResponse } from '../types'
import { buildFlatPanel, buildWrappedPanel } from '../engine/panels'
import { makeSampler, thicknessFromDarkness } from '../engine/thickness'
import { runGeneration } from '../engine/dispatch'
import { getGenerator } from '../shapes/generators'
import {
  analyzePart,
  boxOf,
  circleGrid,
  fingerprint,
  makeGrid,
  markerGrid,
  partOf,
  runShape,
  useNodeManifold,
} from './shapeTestUtils'

useNodeManifold()

const FOUR: LampShapeId[] = ['flat', 'frame', 'cylinder', 'arc']

function assertClean(label: string, part: Parameters<typeof analyzePart>[0] & { tag?: string }) {
  const a = analyzePart(part)
  // Lithobox's round top picture (its relief cut to a circle by a boolean) can carry a few zero-area
  // triangles; the part is still closed and manifold, and the 3D check flags it as a WARNING, not INVALID.
  const flagged = part.tag === 'top' && a.status === 'WARNING' && a.issues.every((i) => i.code === 'degenerate_triangles')
  if (!flagged) assert.equal(a.status, 'VALID', `${label}: ${a.status} ${JSON.stringify(a.issues.map((i) => i.code))}`)
  assert.equal(a.openEdgeCount, 0, `${label}: open edges`)
  assert.equal(a.nonManifoldEdgeCount, 0, `${label}: non-manifold edges`)
  assert.equal(a.inconsistentWindingEdgeCount, 0, `${label}: winding`)
  if (!flagged) assert.equal(a.degenerateTriangleCount, 0, `${label}: degenerate triangles`)
  assert.equal(a.componentCount, 1, `${label}: one solid`)
  assert.ok(a.signedVolumeMm3 > 0, `${label}: outward orientation (volume ${a.signedVolumeMm3})`)
}

// ---------- every part is a clean closed solid -------------------------------------------------

for (const id of FOUR) {
  test(`${id}: every part is a valid closed solid at default settings`, async () => {
    const r = await runShape(id, markerGrid())
    assert.ok(r.parts.length >= 1)
    assert.equal(r.parts[0].name, 'lithophane')
    for (const p of r.parts) assertClean(`${id}/${p.name}`, p)
    assert.equal(r.triangleCount, r.parts.reduce((s, p) => s + p.indices.length / 3, 0))
  })
}

const VARIANTS: Record<string, [LampShapeId, Partial<LampParams>][]> = {
  extremes: [
    ['flat', { widthMm: 40, heightMm: 40, matchPhotoAspect: false, quality: 'fine' }],
    ['flat', { widthMm: 300, heightMm: 300, matchPhotoAspect: false, quality: 'fine' }],
    ['flat', { mount: 'foot', baseHeightMm: 5, grooveDepthMm: 10 }],
    ['flat', { minThicknessMm: 0.3, maxThicknessMm: 8, marginMm: 10 }],
    ['flat', { curve: 'linear', photoFit: 'contain', quality: 'preview' }],
    ['frame', { widthMm: 50, heightMm: 50, frameRimMm: 5, frameDepthMm: 15, foot: false, keyholes: false, ledGroove: false }],
    ['frame', { widthMm: 300, heightMm: 300, frameRimMm: 30, frameDepthMm: 60, quality: 'draft' }],
    ['frame', { foot: false, keyholes: true, ledGroove: true }],
    ['cylinder', { diameterMm: 50, heightMm: 40, lighting: 'plain', topRing: false }],
    ['cylinder', { diameterMm: 250, heightMm: 300, quality: 'draft' }],
    ['cylinder', { cableMode: 'side' }],
    ['cylinder', { cableMode: 'none', cableChannel: false, lampSeatDepthMm: 0 }],
    ['cylinder', { lampDiameterMm: 200 }],
    ['cylinder', { baseHeightMm: 5, grooveDepthMm: 10 }],
    ['cylinder', { maxThicknessMm: 8, minThicknessMm: 3 }],
    ['cylinder', { pictureCount: 4, quality: 'preview' }],
    ['cylinder', { pictureCount: 3, photoFit: 'cover', quality: 'preview' }],
    ['cylinder', { slotClearanceMm: 2, quality: 'preview' }],
    ['cylinder', { slotClearanceMm: 0, quality: 'preview' }],
    ['cylinder', { topPanel: true, quality: 'preview' }],
    ['cylinder', { topPanel: true, topLedgeMm: 20, diameterMm: 50, quality: 'preview' }],
    ['cylinder', { topPanel: true, pictureCount: 2, lighting: 'plain', quality: 'draft' }],
    ['arc', { widthMm: 300, outerRadiusMm: 40 }],
    ['arc', { widthMm: 40, heightMm: 30, outerRadiusMm: 1000 }],
    ['arc', { lighting: 'plain' }],
    ['arc', { cableMode: 'side', lampDiameterMm: 120 }],
    ['arc', { widthMm: 300, heightMm: 300, outerRadiusMm: 200, quality: 'draft' }],
  ],
}

for (const [shape, params] of VARIANTS.extremes) {
  test(`${shape}: extreme parameters ${JSON.stringify(params)} still give valid solids`, async () => {
    const r = await runShape(shape, markerGrid(), { params })
    for (const p of r.parts) assertClean(`${shape}/${p.name}`, p)
    assert.ok(r.triangleCount > 0 && r.triangleCount < (shape === 'cylinder' ? 4_500_000 : 1_600_000), `triangle budget: ${r.triangleCount}`)
  })
}

// ---------- physical size ---------------------------------------------------------------------

test('flat: the panel is exactly as wide, as tall and as thick as asked', async () => {
  const r = await runShape('flat', markerGrid(), {
    params: { widthMm: 120, heightMm: 90, matchPhotoAspect: false, maxThicknessMm: 3.2, quality: 'draft' },
  })
  const b = boxOf(partOf(r, 'lithophane'))
  assert.ok(Math.abs(b.max[0] - b.min[0] - 120) < 1e-3)
  assert.ok(Math.abs(b.max[2] - b.min[2] - 90) < 1e-3)
  assert.ok(Math.abs(b.max[1] - b.min[1] - 3.2) < 1e-3)
  assert.ok(Math.abs(b.min[2]) < 1e-3, 'bottom edge stands on the floor')
})

test('flat: matching the photo shape makes the picture area follow the photo ratio', async () => {
  const r = await runShape('flat', markerGrid(200, 260), { params: { widthMm: 100, matchPhotoAspect: true, marginMm: 2 } })
  const b = boxOf(partOf(r, 'lithophane'))
  const areaW = 96
  const expectedHeight = (areaW * 260) / 200 + 4
  assert.ok(Math.abs(b.max[2] - b.min[2] - expectedHeight) < 1e-3)
})

test('cylinder: outer diameter and height match the request, the tube sits in the base groove', async () => {
  const r = await runShape('cylinder', markerGrid(), {
    params: { diameterMm: 90, heightMm: 120, baseHeightMm: 10, grooveDepthMm: 4, quality: 'draft' },
  })
  const t = boxOf(partOf(r, 'lithophane'))
  assert.ok(Math.abs(t.max[0] - t.min[0] - 90) < 0.1, `diameter ${t.max[0] - t.min[0]}`)
  assert.ok(Math.abs(t.max[1] - t.min[1] - 90) < 0.1)
  assert.ok(Math.abs(t.max[2] - t.min[2] - 120) < 1e-3)
  assert.ok(Math.abs(t.min[2] - 6) < 1e-3, 'tube bottom is 4 mm inside the 10 mm base')
  const base = boxOf(partOf(r, 'base'))
  assert.ok(Math.abs(base.max[2] - 10) < 1e-3)
  assert.ok(base.max[0] - base.min[0] > 90, 'base is wider than the tube')
})

test('arc: width is measured along the curve and the height is exact', async () => {
  const r = await runShape('arc', markerGrid(), {
    params: { widthMm: 150, heightMm: 100, outerRadiusMm: 150, maxThicknessMm: 3.2, lighting: 'plain', quality: 'draft' },
  })
  const b = boxOf(partOf(r, 'lithophane'))
  const Rm = 150 - 1.6
  const half = 150 / (2 * Rm)
  const chord = 2 * 150 * Math.sin(half)
  assert.ok(Math.abs(b.max[0] - b.min[0] - chord) < 0.2, `chord ${b.max[0] - b.min[0]} vs ${chord}`)
  assert.ok(Math.abs(b.max[2] - b.min[2] - 100) < 1e-3)
})

test('arc: an arc wider than a half circle is shortened and the user is told', async () => {
  const r = await runShape('arc', markerGrid(), { params: { widthMm: 300, outerRadiusMm: 40, lighting: 'plain', quality: 'draft' } })
  assert.ok(r.warnings.some((w) => /half circle/.test(w)))
})

test('frame: parts fit together (insert inside the cavity, lip over the border)', async () => {
  const r = await runShape('frame', markerGrid(), { params: { widthMm: 100, heightMm: 130, frameRimMm: 8, frameDepthMm: 25, quality: 'draft' } })
  const panel = boxOf(partOf(r, 'lithophane'))
  const frame = boxOf(partOf(r, 'frame'))
  const lid = boxOf(partOf(r, 'lid'))
  assert.ok(Math.abs(frame.max[0] - frame.min[0] - 116) < 1e-3, 'outer width = picture + 2 x border')
  assert.ok(panel.min[0] > frame.min[0] + 8 - 0.01 && panel.max[0] < frame.max[0] - 8 + 0.01, 'panel is inside the frame opening')
  assert.ok(Math.abs(panel.min[1] - (frame.min[1] + 2)) < 1e-3, 'panel front touches the back of the lip')
  assert.ok(lid.min[1] >= panel.max[1] - 1e-3, 'lid starts behind the picture')
  assert.ok(Math.abs(lid.max[1] - (frame.max[1] + 2.4)) < 1e-3, 'back plate is 2.4 mm thick')
})

// ---------- pixel pitch, aspect and placement -------------------------------------------------

test('flat panel: samples are square and match the requested pitch', () => {
  for (const pitch of [0.25, 0.4, 0.6, 1]) {
    const grid = markerGrid()
    const panel = buildFlatPanel({
      widthMm: 100,
      heightMm: 130,
      thicknessMm: 3.2,
      minThicknessMm: 1,
      marginMm: 2,
      pitchMm: pitch,
      curve: 'light',
      sampler: makeSampler(grid, 96, 126, 'cover'),
      isCancelled: () => false,
      centreYMm: 0,
      centreZMm: 65,
    })
    assert.ok(Math.abs(panel.pitchXMm - pitch) / pitch < 0.03, `x pitch ${panel.pitchXMm} for ${pitch}`)
    assert.ok(Math.abs(panel.pitchYMm - pitch) / pitch < 0.03, `y pitch ${panel.pitchYMm} for ${pitch}`)
    assert.ok(Math.abs(panel.pitchXMm - panel.pitchYMm) / pitch < 0.03, 'square samples')
  }
})

// Reads relief vertices of the standing flat panel: thickness = T/2 - y (the relief faces -Y).
function reliefPointsFlat(grid = markerGrid(), pitch = 0.5) {
  const T = 3.2
  const panel = buildFlatPanel({
    widthMm: 100,
    heightMm: 130,
    thicknessMm: T,
    minThicknessMm: 1,
    marginMm: 2,
    pitchMm: pitch,
    curve: 'light',
    sampler: makeSampler(grid, 96, 126, 'cover'),
    isCancelled: () => false,
    centreYMm: 0,
    centreZMm: 65,
  })
  const n = panel.columns * panel.rows
  const pts: { x: number; z: number; t: number }[] = []
  for (let i = 0; i < n; i++) {
    pts.push({ x: panel.positions[i * 3], z: panel.positions[i * 3 + 2], t: T / 2 - panel.positions[i * 3 + 1] })
  }
  return { panel, pts, T }
}

test('flat panel: thickness stays between the thinnest and the thickest limit', () => {
  const { pts, T } = reliefPointsFlat()
  for (const p of pts) assert.ok(p.t >= 1 - 1e-4 && p.t <= T + 1e-4, `t=${p.t}`)
  assert.ok(pts.some((p) => Math.abs(p.t - 1) < 1e-3), 'white areas reach the thinnest value')
  assert.ok(pts.some((p) => Math.abs(p.t - T) < 1e-3), 'black areas reach the thickest value')
})

test('flat panel: the black marker lands where it is in the photo, and the rest stays thin', () => {
  const grid = markerGrid(200, 260) // marker: u 0.1..0.3, v 0.1..0.2; ramp along the bottom v > 0.8
  const { pts, T } = reliefPointsFlat(grid, 0.4)
  const areaW = 96
  const areaH = 126 // 130 - 4
  const at = (u: number, v: number) => {
    const x = -areaW / 2 + u * areaW
    const z = 65 + areaH / 2 - v * areaH
    return pts.reduce((best, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(best.x - x, best.z - z) ? p : best))
  }
  assert.ok(Math.abs(at(0.2, 0.15).t - T) < 0.01, 'marker is full thickness')
  assert.ok(Math.abs(at(0.7, 0.4).t - 1) < 0.01, 'white area is the thinnest')
  assert.ok(at(0.9, 0.95).t > at(0.1, 0.95).t, 'the ramp gets darker towards the right')
  // The border stays full thickness.
  assert.ok(Math.abs(at(0.5, 0.5).t - 1) < 0.01)
  const corner = pts.find((p) => p.x < -49 && p.z > 65 + 62)
  assert.ok(corner && Math.abs(corner.t - T) < 1e-3, 'border is full thickness')
})

// A grey disc (not black, so it differs from the full-thickness border) in the middle of the photo.
function selectDisc(positions: Float32Array, n: number, accept: (i: number) => { s: number; z: number; t: number } | null) {
  let sMin = Infinity
  let sMax = -Infinity
  let zMin = Infinity
  let zMax = -Infinity
  for (let i = 0; i < n; i++) {
    const p = accept(i)
    if (!p || p.t < 1.6 || p.t > 2.7) continue
    sMin = Math.min(sMin, p.s)
    sMax = Math.max(sMax, p.s)
    zMin = Math.min(zMin, p.z)
    zMax = Math.max(zMax, p.z)
  }
  return { width: sMax - sMin, height: zMax - zMin }
}

function greyCircle(width: number, height: number, radiusPx: number) {
  return makeGrid(width, height, (u, v) => {
    const dx = u * width - width / 2
    const dy = v * height - height / 2
    return dx * dx + dy * dy <= radiusPx * radiusPx ? 0.6 : 0
  })
}

test('flat panel: a round marker stays round (the photo is never stretched)', () => {
  const grid = greyCircle(200, 260, 50)
  const T = 3.2
  const panel = buildFlatPanel({
    widthMm: 100,
    heightMm: 128.8,
    thicknessMm: T,
    minThicknessMm: 1,
    marginMm: 2,
    pitchMm: 0.4,
    curve: 'light',
    sampler: makeSampler(grid, 96, 124.8, 'cover'),
    isCancelled: () => false,
    centreYMm: 0,
    centreZMm: 64.4,
  })
  const n = panel.columns * panel.rows
  const d = selectDisc(panel.positions, n, (i) => ({
    s: panel.positions[i * 3],
    z: panel.positions[i * 3 + 2],
    t: T / 2 - panel.positions[i * 3 + 1],
  }))
  assert.ok(Math.abs(d.width - d.height) < 1.0, `${d.width} x ${d.height}`)
  assert.ok(Math.abs(d.width - 48) < 1.0, `circle should be 48 mm across, got ${d.width}`)
})

test('cylinder: a round marker stays round on the curved wall and the seam has no duplicate vertices', () => {
  const Ri = 46.8
  const T = 3.2
  const Rm = Ri + T / 2
  const Hp = 130 - 4
  const grid = greyCircle(200, 260, 25)
  const panel = buildWrappedPanel({
    mode: 'tube',
    backRadiusMm: Ri,
    thicknessMm: T,
    minThicknessMm: 1,
    marginMm: 2,
    pitchMm: 0.4,
    curve: 'light',
    sampler: makeSampler(grid, 2 * Math.PI * Rm, Hp, 'cover'),
    isCancelled: () => false,
    heightMm: 130,
    zTopMm: 136,
  })
  const n = panel.columns * panel.rows
  const P = panel.positions
  const d = selectDisc(P, n, (i) => {
    const x = P[i * 3]
    const y = P[i * 3 + 1]
    return { s: Rm * Math.atan2(x, -y), z: P[i * 3 + 2], t: Math.hypot(x, y) - Ri }
  })
  assert.ok(Math.abs(d.width - d.height) < 1.2, `${d.width} x ${d.height}`)
  const mmPerPx = (2 * Math.PI * Rm) / 200
  assert.ok(Math.abs(d.width - 50 * mmPerPx) < 2.5, `circle should be ${50 * mmPerPx} mm across, got ${d.width}`)

  const seen = new Set<string>()
  for (let i = 0; i < P.length; i += 3) seen.add(`${P[i].toFixed(4)},${P[i + 1].toFixed(4)},${P[i + 2].toFixed(4)}`)
  assert.equal(seen.size, P.length / 3, 'no two vertices share a position (no seam duplicates)')
})

test('arc: a round marker stays round on the curve', () => {
  const Ri = 146.8
  const T = 3.2
  const Rm = Ri + T / 2
  const W = 150
  const half = W / (2 * Rm)
  const grid = greyCircle(200, 260, 25)
  const panel = buildWrappedPanel({
    mode: 'arc',
    halfAngleRad: half,
    backRadiusMm: Ri,
    thicknessMm: T,
    minThicknessMm: 1,
    marginMm: 2,
    pitchMm: 0.4,
    curve: 'light',
    sampler: makeSampler(grid, W - 4, 96, 'cover'),
    isCancelled: () => false,
    heightMm: 100,
    zTopMm: 100,
  })
  const n = panel.columns * panel.rows
  const P = panel.positions
  const d = selectDisc(P, n, (i) => {
    const x = P[i * 3]
    const y = P[i * 3 + 1]
    return { s: Rm * Math.atan2(x, -y), z: P[i * 3 + 2], t: Math.hypot(x, y) - Ri }
  })
  assert.ok(Math.abs(d.width - d.height) < 1.2, `${d.width} x ${d.height}`)
})

test('photo fit: "whole photo" leaves the uncovered area thin, "fill" covers it', async () => {
  const black = makeGrid(200, 260, () => 1)
  const common = { matchPhotoAspect: false, widthMm: 100, heightMm: 100, marginMm: 2, quality: 'draft' }
  const fillRun = await runShape('flat', black, { params: { ...common, photoFit: 'cover' } })
  const wholeRun = await runShape('flat', black, { params: { ...common, photoFit: 'contain' } })
  const thicknessNear = (part: { positions: Float32Array }, x: number, z: number) => {
    const P = part.positions
    let best = Infinity
    let t = 0
    for (let i = 0; i < P.length / 3 - 4; i++) {
      const dist = Math.hypot(P[i * 3] - x, P[i * 3 + 2] - z)
      if (dist < best) {
        best = dist
        t = 1.6 - P[i * 3 + 1]
      }
    }
    return t
  }
  const edgeX = -48 + 1.5 // just inside the picture area, on the left, at mid height
  assert.ok(thicknessNear(partOf(fillRun, 'lithophane'), edgeX, 50) > 3.0, 'fill: black everywhere')
  assert.ok(thicknessNear(partOf(wholeRun, 'lithophane'), edgeX, 50) < 1.1, 'whole photo: white margin at the side')
  assert.ok(thicknessNear(partOf(wholeRun, 'lithophane'), 0, 50) > 3.0, 'whole photo: photo in the middle')
})

// ---------- thickness law ---------------------------------------------------------------------

test('thickness law: bright is thin, dark is thick, and it is monotonic', () => {
  assert.ok(Math.abs(thicknessFromDarkness(0, 1, 3.2) - 1) < 1e-9)
  assert.ok(Math.abs(thicknessFromDarkness(1, 1, 3.2) - 3.2) < 1e-9)
  let last = 0
  for (let d = 0; d <= 1.0001; d += 0.05) {
    const t = thicknessFromDarkness(d, 1, 3.2)
    assert.ok(t >= last - 1e-9, 'monotonic')
    last = t
  }
  assert.equal(thicknessFromDarkness(0.5, 2, 2), 2, 'a flat range gives the minimum')
  assert.ok(Math.abs(thicknessFromDarkness(0.5, 1, 3.2, 'linear') - 2.1) < 1e-9)
})

// ---------- determinism, cancellation, progress ----------------------------------------------

for (const id of FOUR) {
  test(`${id}: the same input gives the same mesh`, async () => {
    const a = await runShape(id, markerGrid(), { params: { quality: 'draft' } })
    const b = await runShape(id, markerGrid(), { params: { quality: 'draft' } })
    assert.equal(a.parts.length, b.parts.length)
    for (let i = 0; i < a.parts.length; i++) assert.equal(fingerprint(a.parts[i]), fingerprint(b.parts[i]), a.parts[i].name)
  })

  test(`${id}: cancelling stops the build with an error instead of a mesh`, async () => {
    await assert.rejects(runShape(id, markerGrid(), { cancelled: () => true }))
    let calls = 0
    await assert.rejects(runShape(id, markerGrid(), { cancelled: () => ++calls > 2, params: { quality: 'draft' } }))
  })

  test(`${id}: progress only moves forward and ends at 100%`, async () => {
    const seen: number[] = []
    await runShape(id, markerGrid(), { params: { quality: 'draft' }, progress: (f) => seen.push(f) })
    assert.ok(seen.length >= 2)
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1])
    assert.equal(seen[seen.length - 1], 1)
  })
}

test('a very large, very fine lamp lowers its detail to stay inside the triangle budget', async () => {
  const r = await runShape('flat', markerGrid(), {
    params: { widthMm: 300, heightMm: 300, matchPhotoAspect: false, quality: 'fine' },
  })
  assert.ok(r.warnings.some((w) => /detail was lowered/i.test(w)))
  assert.ok(r.triangleCount <= 1_300_000, `triangles: ${r.triangleCount}`)
})

test('the cylinder warns when only a band of a tall photo is visible', async () => {
  const r = await runShape('cylinder', markerGrid(200, 260), { params: { quality: 'preview', photoFit: 'cover' } })
  assert.ok(r.warnings.some((w) => /band of your photo/.test(w)))
  const wide = await runShape('cylinder', makeGrid(600, 200, () => 0.2), { params: { quality: 'preview', photoFit: 'cover' } })
  assert.ok(!wide.warnings.some((w) => /band of your photo/.test(w)))
})

// ---------- through the worker dispatch -------------------------------------------------------

test('worker dispatch builds a real lamp with default parameters for every implemented shape', async () => {
  for (const id of FOUR) {
    const out: WorkerResponse[] = []
    await runGeneration(
      { type: 'generate', id: 7, shapeId: id, params: { quality: 'draft' }, thickness: markerGrid() },
      getGenerator,
      (m) => out.push(m),
      new Set()
    )
    const last = out[out.length - 1]
    assert.equal(last.type, 'result', `${id}: ${JSON.stringify(last)}`)
    if (last.type === 'result') {
      assert.equal(last.result.shapeId, id)
      assert.ok(last.result.parts.length >= 1)
      assert.ok(last.result.triangleCount > 1000)
      assert.ok(last.result.dimensionsMm.widthMm > 20)
    }
  }
})

// ---------- print orientation -----------------------------------------------------------------

function rotateX(positions: Float32Array, deg: number): Float32Array {
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const sn = Math.sin(a)
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    out[i] = positions[i]
    out[i + 1] = positions[i + 1] * c - positions[i + 2] * sn
    out[i + 2] = positions[i + 1] * sn + positions[i + 2] * c
  }
  return out
}

function lowestFace(positions: Float32Array): { z: number; spanX: number; spanY: number } {
  let z = Infinity
  for (let i = 2; i < positions.length; i += 3) z = Math.min(z, positions[i])
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 2] - z < 0.01) {
      x0 = Math.min(x0, positions[i])
      x1 = Math.max(x1, positions[i])
      y0 = Math.min(y0, positions[i + 1])
      y1 = Math.max(y1, positions[i + 1])
    }
  }
  return { z, spanX: x1 - x0, spanY: y1 - y0 }
}

test('frame: print orientation puts the front lip and the back plate flat on the bed', async () => {
  const r = await runShape('frame', markerGrid(), { params: { quality: 'draft', widthMm: 100, heightMm: 130, frameRimMm: 8 } })
  assert.deepEqual(r.printRotationXDeg, { frame: 90, lid: -90 })
  const frame = lowestFace(rotateX(partOf(r, 'frame').positions, 90))
  assert.ok(frame.spanX > 100 && frame.spanY > 100, `frame lies on its front face: ${frame.spanX} x ${frame.spanY}`)
  const lid = lowestFace(rotateX(partOf(r, 'lid').positions, -90))
  assert.ok(lid.spanX > 100 && lid.spanY > 100, `lid lies on the back of its plate: ${lid.spanX} x ${lid.spanY}`)
})

test('cylinder: the top ring prints upside down; the tube and base print as built', async () => {
  const r = await runShape('cylinder', markerGrid(), { params: { quality: 'preview' } })
  assert.deepEqual(r.printRotationXDeg, { lid: 180 })
  const ring = lowestFace(rotateX(partOf(r, 'lid').positions, 180))
  assert.ok(ring.spanX > 100, `ring's flat top now faces the bed: span ${ring.spanX}`)
  const plain = await runShape('cylinder', markerGrid(), { params: { quality: 'preview', topRing: false } })
  assert.equal(plain.printRotationXDeg, undefined)
  const flat = await runShape('flat', markerGrid(), { params: { quality: 'preview' } })
  assert.equal(flat.printRotationXDeg, undefined)
})
