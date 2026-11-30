import test from 'node:test'
import assert from 'node:assert/strict'
import type { LampParams } from '../types'
import * as ball from '../shapes/ball'
import * as heart from '../shapes/heart'
import { heartOutline } from '../shapes/heart'
import { boxOf, circleGrid, fingerprint, makeGrid, markerGrid } from './shapeTestUtils'
import { assertClean, checkParamIntegrity, defaultsOf, partNamed, run, triangleArea, vertexCount } from './shapesBallHeartKit'

const D2R = Math.PI / 180

// ================================================================================================
// Ball lamp
// ================================================================================================

test('ball: parameter list is consistent', () => {
  assert.equal(ball.definition.id, 'ball')
  assert.equal(ball.definition.implemented, true)
  checkParamIntegrity(ball.definition)
})

test('ball: every part is a valid closed solid at default settings (base mount)', async () => {
  const r = await run(ball, markerGrid())
  assert.deepEqual(r.parts.map((p) => p.name), ['lithophane', 'base'])
  for (const p of r.parts) assertClean(`ball/${p.name}`, p)
  assert.equal(r.triangleCount, r.parts.reduce((s, p) => s + p.indices.length / 3, 0))
  assert.ok(r.triangleCount <= 650_000, `triangle budget: ${r.triangleCount}`)
  assert.equal(r.printRotationXDeg, undefined, 'the ball prints upright on its rim')
})

const BALL_VARIANTS: Partial<LampParams>[] = [
  { diameterMm: 60, heightMm: 40, quality: 'draft' },
  { diameterMm: 60, heightMm: 300, quality: 'draft' },
  { diameterMm: 300, heightMm: 280, quality: 'preview' },
  { diameterMm: 80, heightMm: 70, maxThicknessMm: 8, minThicknessMm: 3, quality: 'draft' },
  { projection: 'band', wrapDeg: 360, blendPct: 100, quality: 'preview' },
  { projection: 'band', wrapDeg: 60, blendPct: 0, quality: 'preview' },
  { projection: 'conformal', wrapDeg: 360, bandBottomDeg: -80, bandTopDeg: 85, quality: 'preview' },
  { projection: 'front', frontWidthDeg: 160, blendPct: 0, quality: 'preview' },
  { projection: 'front', frontWidthDeg: 30, blendPct: 100, quality: 'preview' },
  { photoFit: 'contain', curve: 'linear', quality: 'preview' },
  { mount: 'standalone', cableHole: false, quality: 'preview' },
  { mount: 'standalone', cableHole: true, quality: 'preview' },
  { cableMode: 'side', lampDiameterMm: 200, quality: 'preview' },
  { cableMode: 'none', cableChannel: false, lampSeatDepthMm: 0, quality: 'preview' },
  { baseHeightMm: 5, grooveDepthMm: 10, quality: 'preview' },
  { baseRimMm: 30, quality: 'preview' },
  { marginMm: 10, quality: 'preview' },
  { bandBottomDeg: 70, bandTopDeg: -70, quality: 'preview' },
]

for (const over of BALL_VARIANTS) {
  test(`ball: ${JSON.stringify(over)} gives valid solids`, async () => {
    const r = await run(ball, markerGrid(), over)
    for (const p of r.parts) assertClean(`ball/${p.name}`, p)
    assert.ok(r.triangleCount > 0 && r.triangleCount < 1_300_000, `triangle budget: ${r.triangleCount}`)
  })
}

test('ball: a wrap-around band that is fully dark reaches the full diameter, height follows the cut', async () => {
  const dark = makeGrid(100, 100, () => 1)
  const D = 200
  const H = 185
  const T = 3.2
  const tMin = 1
  const r = await run(ball, dark, {
    mount: 'standalone',
    cableHole: false,
    projection: 'band',
    wrapDeg: 360,
    bandBottomDeg: -50,
    bandTopDeg: 60,
    quality: 'draft',
  })
  const b = boxOf(partNamed(r, 'lithophane'))
  const Ro = D / 2
  const Ri = Ro - T
  const c = H - Ro
  assert.ok(Math.abs(b.max[0] - b.min[0] - D) < 0.2, `width ${b.max[0] - b.min[0]}`)
  assert.ok(Math.abs(b.max[1] - b.min[1] - D) < 0.2, `depth ${b.max[1] - b.min[1]}`)
  assert.ok(Math.abs(b.min[2]) < 1e-3, `rests on the flat cut (z ${b.min[2]})`)
  assert.ok(Math.abs(b.max[2] - (c + Ri + tMin)) < 0.05, `top ${b.max[2]} vs ${c + Ri + tMin}`)
})

test('ball: the cut rim is perfectly flat and the shell is hollow', async () => {
  const r = await run(ball, markerGrid(), { mount: 'standalone', cableHole: false, quality: 'preview' })
  const part = partNamed(r, 'lithophane')
  const P = part.positions
  let low = 0
  for (let i = 0; i < P.length; i += 3) {
    if (P[i + 2] < 0.5) {
      low++
      assert.equal(P[i + 2], 0, 'every vertex at the cut lies in the plane z = 0')
    }
  }
  assert.ok(low > 100, 'the rim has many vertices')
  // A hollow shell has much less volume than a solid ball of the same size.
  const a = assertCleanVolume(part)
  const solidBall = (4 / 3) * Math.PI * Math.pow(100, 3)
  assert.ok(a < 0.2 * solidBall, `hollow: ${a} < ${0.2 * solidBall}`)
})

function assertCleanVolume(part: { positions: Float32Array; indices: Uint32Array }): number {
  const P = part.positions
  const I = part.indices
  let sum = 0
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3
    const b = I[t + 1] * 3
    const c = I[t + 2] * 3
    sum +=
      P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) -
      P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) +
      P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])
  }
  return sum / 6
}

test('ball: no sliver triangles at the pole, and no folded triangles anywhere', async () => {
  const r = await run(ball, markerGrid(), { mount: 'standalone', cableHole: false, quality: 'draft' })
  const part = partNamed(r, 'lithophane')
  const top = boxOf(part).max[2]
  let nearPole = 0
  let smallest = Infinity
  for (let t = 0; t < part.indices.length / 3; t++) {
    const z = Math.max(part.positions[part.indices[t * 3] * 3 + 2], part.positions[part.indices[t * 3 + 1] * 3 + 2], part.positions[part.indices[t * 3 + 2] * 3 + 2])
    if (z > top - 3) {
      nearPole++
      smallest = Math.min(smallest, triangleArea(part, t))
    }
  }
  assert.ok(nearPole > 6, 'the pole cap exists')
  assert.ok(smallest > 1e-3, `smallest triangle at the pole is ${smallest} mm2`)
})

// Directions on the ball: longitude from the front (towards +X is positive), latitude from the equator.
function outerVertices(part: { positions: Float32Array }, centreZ: number, Ri: number, Ro: number) {
  const out: { lon: number; lat: number; r: number; x: number; y: number; z: number; thick: boolean }[] = []
  const P = part.positions
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i]
    const y = P[i + 1]
    const z = P[i + 2]
    const r = Math.hypot(x, y, z - centreZ)
    if (r < Ri + 0.5 || z < 8) continue // inner surface and the rim strip
    out.push({
      lon: Math.atan2(x, -y),
      lat: Math.asin((z - centreZ) / r),
      r,
      x,
      y,
      z,
      thick: r > Ro - 0.02,
    })
  }
  return out
}

test('ball: a round mark in the middle of the photo lands, round, on the front of the band', async () => {
  const Ro = 100
  const Ri = Ro - 3.2
  const c = 85
  const r = await run(ball, circleGrid(200, 200, 0.25), {
    mount: 'standalone',
    cableHole: false,
    quality: 'draft',
  })
  const verts = outerVertices(partNamed(r, 'lithophane'), c, Ri, Ro)
  const phiM = ((-40 + 55) / 2) * D2R
  const centre = [0, -Math.cos(phiM), Math.sin(phiM)]
  const angleTo = (v: { x: number; y: number; z: number; r: number }) => {
    const d = (v.x * centre[0] + v.y * centre[1] + (v.z - c) * centre[2]) / v.r
    return Math.acos(Math.max(-1, Math.min(1, d)))
  }
  const thick = verts.filter((v) => v.thick)
  assert.ok(thick.length > 200, `a mark exists (${thick.length} vertices)`)
  assert.ok(thick.every((v) => v.y < 0), 'the mark is on the front half of the ball')

  // The mark is a disc about 24.5 degrees in radius: everything well inside it is thick and
  // everything well outside it is thin, in every direction (so it is round, not stretched).
  for (const v of verts) {
    const a = angleTo(v) / D2R
    if (a < 22) assert.ok(v.thick, `inside the mark but thin at ${a.toFixed(1)} degrees`)
    if (a > 27) assert.ok(!v.thick, `outside the mark but thick at ${a.toFixed(1)} degrees`)
  }
  let mx = 0
  let my = 0
  let mz = 0
  for (const v of thick) {
    mx += v.x / v.r
    my += v.y / v.r
    mz += (v.z - c) / v.r
  }
  const len = Math.hypot(mx, my, mz)
  const off = Math.acos(Math.max(-1, Math.min(1, (mx * centre[0] + my * centre[1] + mz * centre[2]) / len))) / D2R
  assert.ok(off < 1, `the mark is centred on the middle of the band (off by ${off.toFixed(2)} degrees)`)
})

test('ball: wrap-around band puts the left of the photo on the left of the ball, only inside the wrap angle', async () => {
  const Ro = 100
  const Ri = Ro - 3.2
  const c = 85
  const leftDark = makeGrid(120, 120, (u) => (u < 0.33 ? 1 : 0))
  const r = await run(ball, leftDark, {
    mount: 'standalone',
    cableHole: false,
    projection: 'band',
    wrapDeg: 180,
    bandBottomDeg: -40,
    bandTopDeg: 55,
    quality: 'draft',
  })
  const thick = outerVertices(partNamed(r, 'lithophane'), c, Ri, Ro).filter((v) => v.thick)
  assert.ok(thick.length > 500)
  for (const v of thick) {
    assert.ok(v.x < 0, 'the dark left third is on the viewer\'s left')
    assert.ok(v.lon / D2R <= -23 && v.lon / D2R >= -90.5, `longitude ${(v.lon / D2R).toFixed(1)}`)
    assert.ok(v.lat / D2R >= -41 && v.lat / D2R <= 56, `latitude ${(v.lat / D2R).toFixed(1)}`)
  }
})

test('ball: plain areas are thin, the photo never goes outside the thickness limits', async () => {
  const T = 3.2
  const tMin = 1
  const r = await run(ball, markerGrid(), { mount: 'standalone', cableHole: false, quality: 'draft' })
  const part = partNamed(r, 'lithophane')
  const verts = outerVertices(part, 85, 96.8, 100)
  for (const v of verts) {
    assert.ok(v.r >= 96.8 + tMin - 0.02 && v.r <= 96.8 + T + 0.02, `radius ${v.r}`)
  }
})

test('ball: on a base the ball stands in the groove and the base has the light recess', async () => {
  const r = await run(ball, markerGrid(), { quality: 'draft' })
  const lith = boxOf(partNamed(r, 'lithophane'))
  const base = boxOf(partNamed(r, 'base'))
  assert.ok(Math.abs(base.min[2]) < 1e-3 && Math.abs(base.max[2] - 10) < 1e-3, 'base is 10 mm high')
  assert.ok(Math.abs(lith.min[2] - 6) < 1e-3, `ball rim stands 4 mm inside the groove (z ${lith.min[2]})`)
  const baseHalf = (base.max[0] - base.min[0]) / 2
  assert.ok(baseHalf > 52.7, `the base is wider than the ball's rim (${baseHalf})`)
  const baseVolume = assertCleanVolume(partNamed(r, 'base'))
  const disc = Math.PI * baseHalf * baseHalf * 10
  assert.ok(baseVolume < disc * 0.95, 'the groove and light recess take material out of the base')
})

test('ball: same input, same mesh; cancelling stops the build', async () => {
  const a = await run(ball, markerGrid(), { quality: 'preview' })
  const b = await run(ball, markerGrid(), { quality: 'preview' })
  for (const name of ['lithophane', 'base'] as const) {
    assert.equal(fingerprint(partNamed(a, name)), fingerprint(partNamed(b, name)))
  }
  await assert.rejects(run(ball, markerGrid(), { quality: 'preview' }, { cancelled: () => true }))
})

test('ball: finer detail gives a denser relief, and a heavy request is lowered to the triangle budget', async () => {
  const draft = await run(ball, markerGrid(), { mount: 'standalone', cableHole: false, quality: 'preview' })
  const fine = await run(ball, markerGrid(), { mount: 'standalone', cableHole: false, quality: 'fine' })
  assert.ok(fine.triangleCount > draft.triangleCount * 2)
  assert.ok(fine.triangleCount < 1_000_000, `fine stays within budget: ${fine.triangleCount}`)
  assert.ok(fine.warnings.some((w) => /detail was lowered/i.test(w)))
})

// ================================================================================================
// Heart lamp
// ================================================================================================

test('heart: parameter list is consistent', () => {
  assert.equal(heart.definition.id, 'heart')
  assert.equal(heart.definition.implemented, true)
  checkParamIntegrity(heart.definition)
})

test('heart outline: exact size, centred, counter-clockwise, smooth, with a flat bottom', () => {
  for (const [W, H, flat] of [
    [120, 110, 25],
    [40, 40, 0],
    [300, 300, 80],
    [40, 300, 10],
    [300, 40, 60],
  ] as [number, number, number][]) {
    const o = heartOutline(W, H, flat)
    const xs = o.points.map((p) => p[0])
    const ys = o.points.map((p) => p[1])
    assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - W) < 1e-6, `${W}x${H}/${flat}: width`)
    assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - H) < 1e-6, `${W}x${H}/${flat}: height`)
    assert.ok(Math.abs(Math.max(...xs) + Math.min(...xs)) < 1e-6, 'centred in x')
    assert.ok(Math.abs(Math.max(...ys) + Math.min(...ys)) < 1e-6, 'centred in y')
    let area = 0
    for (let i = 0; i < o.points.length; i++) {
      const a = o.points[i]
      const b = o.points[(i + 1) % o.points.length]
      area += a[0] * b[1] - b[0] * a[1]
    }
    assert.ok(area > 0, 'counter-clockwise')
    if (flat > 0) {
      const bottom = o.points.filter((p) => Math.abs(p[1] - o.bottomY) < 1e-6)
      assert.equal(bottom.length, 2, `${W}x${H}/${flat}: flat bottom has two corners`)
      const width = Math.abs(bottom[0][0] - bottom[1][0])
      assert.ok(Math.abs(width - Math.min(flat, 0.85 * W)) < 0.6, `flat width ${width} for ${flat}`)
    } else {
      const bottom = o.points.filter((p) => Math.abs(p[1] - o.bottomY) < 1e-6)
      assert.equal(bottom.length, 1, 'pointed bottom')
    }
  }
})

test('heart outline has no staircase: the direction changes gently along the curve', () => {
  const o = heartOutline(120, 110, 25)
  const n = o.points.length
  let sharp = 0
  for (let i = 0; i < n; i++) {
    const a = o.points[(i + n - 1) % n]
    const b = o.points[i]
    const c = o.points[(i + 1) % n]
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0])
    const a2 = Math.atan2(c[1] - b[1], c[0] - b[0])
    let d = Math.abs(a2 - a1)
    if (d > Math.PI) d = 2 * Math.PI - d
    if (d > 12 * D2R) sharp++
  }
  // Only the dip at the top and the two corners of the flat bottom are corners.
  assert.ok(sharp <= 3, `${sharp} sharp turns`)
})

test('heart: every part is a valid closed solid at default settings (base)', async () => {
  const r = await run(heart, markerGrid())
  assert.deepEqual(r.parts.map((p) => p.name), ['lithophane', 'base'])
  for (const p of r.parts) assertClean(`heart/${p.name}`, p)
  assert.deepEqual(r.printRotationXDeg, { lithophane: -90 })
})

const HEART_VARIANTS: Partial<LampParams>[] = [
  { widthMm: 40, heightMm: 40, flatBottomMm: 0 },
  { widthMm: 300, heightMm: 300, quality: 'preview' },
  { widthMm: 40, heightMm: 300 },
  { widthMm: 300, heightMm: 40, quality: 'draft' },
  { flatBottomMm: 80 },
  { flatBottomMm: 0 },
  { lighting: 'plain', hangLoop: true, loopHoleMm: 2 },
  { lighting: 'plain', hangLoop: true, loopHoleMm: 12 },
  { lighting: 'plain', hangLoop: false },
  { lighting: 'plain', hangLoop: true, widthMm: 40, heightMm: 40 },
  { maxThicknessMm: 8, minThicknessMm: 3 },
  { marginMm: 10 },
  { photoFit: 'contain', curve: 'linear' },
  { cableMode: 'side', lampDiameterMm: 200 },
  { cableMode: 'none', cableChannel: false, lampSeatDepthMm: 0 },
  { baseHeightMm: 5, grooveDepthMm: 10 },
  { baseRimMm: 2 },
  { baseRimMm: 20 },
]

for (const over of HEART_VARIANTS) {
  test(`heart: ${JSON.stringify(over)} gives valid solids`, async () => {
    const r = await run(heart, markerGrid(), over)
    for (const p of r.parts) assertClean(`heart/${p.name}`, p)
    assert.ok(r.triangleCount > 0 && r.triangleCount < 1_300_000, `triangle budget: ${r.triangleCount}`)
  })
}

test('heart: exact size, thickness and position (plain, with and without a base)', async () => {
  const plain = await run(heart, markerGrid(), { lighting: 'plain', hangLoop: false })
  const b = boxOf(partNamed(plain, 'lithophane'))
  assert.ok(Math.abs(b.max[0] - b.min[0] - 120) < 0.15, `width ${b.max[0] - b.min[0]}`)
  assert.ok(Math.abs(b.max[2] - b.min[2] - 110) < 0.15, `height ${b.max[2] - b.min[2]}`)
  assert.ok(Math.abs(b.max[1] - b.min[1] - 3.2) < 0.01, `thickness ${b.max[1] - b.min[1]}`)
  assert.ok(Math.abs(b.min[2]) < 0.05, 'stands on z = 0 when there is no base')

  const based = await run(heart, markerGrid())
  const hb = boxOf(partNamed(based, 'lithophane'))
  const foot = boxOf(partNamed(based, 'base'))
  assert.ok(Math.abs(hb.max[2] - hb.min[2] - 110) < 0.15)
  assert.ok(Math.abs(hb.min[2] - 6) < 0.05, `the heart's flat bottom stands 4 mm inside the groove (z ${hb.min[2]})`)
  assert.ok(Math.abs(foot.max[2] - 10) < 1e-3, 'foot is 10 mm high')
  assert.ok(foot.max[0] - foot.min[0] >= 64 + 8 - 1e-6, 'the foot is wide enough for the light recess')
})

// Distance from a point to a closed polygon (used to find the border band in the mesh).
function nearestEdge(points: [number, number][], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    let k = len2 > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / len2 : 0
    k = Math.max(0, Math.min(1, k))
    const px = a[0] + k * dx - x
    const py = a[1] + k * dy - y
    best = Math.min(best, Math.hypot(px, py))
  }
  return best
}

function insidePolygon(points: [number, number][], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]
    const b = points[j]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

test('heart: solid border all round, round mark stays round, nothing outside the outline', async () => {
  const T = 3.2
  const tMin = 1
  const margin = 2
  const W = 120
  const H = 110
  const o = heartOutline(W, H, 25)
  const r = await run(heart, circleGrid(200, 200, 0.25), { lighting: 'plain', hangLoop: false, quality: 'draft' })
  const P = partNamed(r, 'lithophane').positions
  const cz = H / 2 // plain: the heart's bottom is on z = 0
  const front = -T / 2

  let borderChecked = 0
  let thinChecked = 0
  const ring: [number, number][] = []
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i]
    const y = P[i + 1]
    const sy = P[i + 2] - cz
    // Nothing sticks out of the outline.
    assert.ok(insidePolygon(o.points, x, sy) || nearestEdge(o.points, x, sy) < 0.06, `vertex outside the heart at ${x}, ${sy}`)
    if (y > T / 2 - 1e-3) continue // flat back
    const thickness = T / 2 - y
    const d = nearestEdge(o.points, x, sy)
    if (d < margin - 0.3) {
      borderChecked++
      assert.ok(Math.abs(y - front) < 0.02, `border band is full thickness (${thickness})`)
    } else if (d > margin + 1) {
      // The mark: a 29 mm disc in the middle of the picture; white elsewhere.
      const rad = Math.hypot(x, sy)
      if (rad < 40 && thickness > T - 0.02) ring.push([x, sy])
      if (rad < 27) {
        assert.ok(Math.abs(thickness - T) < 0.02, `inside the mark: ${thickness}`)
      } else if (rad > 31) {
        thinChecked++
        assert.ok(Math.abs(thickness - tMin) < 0.05, `outside the mark: ${thickness}`)
      }
    }
  }
  assert.ok(borderChecked > 100, `border vertices checked: ${borderChecked}`)
  assert.ok(thinChecked >= 4, `plain vertices checked: ${thinChecked}`)
  // The flat top of the mark is simplified away; its edge remains and must be a circle of 29 mm
  // radius (a 200 px photo over 116 mm: 50 px at 0.58 mm) in every direction.
  assert.ok(ring.length > 20, `vertices of the mark: ${ring.length}`)
  for (const [x, sy] of ring) {
    const rad = Math.hypot(x, sy)
    assert.ok(rad < 29.4, `nothing thick outside the mark (radius ${rad})`)
  }
  const reach = (f: (p: [number, number]) => number) => Math.max(...ring.map(f))
  const reaches = [reach((p) => p[0]), reach((p) => -p[0]), reach((p) => p[1]), reach((p) => -p[1])]
  for (const e of reaches) assert.ok(e > 27 && e < 29.4, `the mark reaches ${e} mm in each direction`)
  assert.ok(Math.max(...reaches) - Math.min(...reaches) < 1.6, `round, not stretched: reaches ${reaches.join(', ')}`)
})

test('heart: the hanging loop sits above the dip, has an open hole and is one solid with the heart', async () => {
  const hole = 6
  const o = heartOutline(120, 110, 25)
  const width = hole + 2 * Math.max(2.5, hole / 2)
  let hi = -Infinity
  for (let s = 0; s <= 40; s++) hi = Math.max(hi, o.topEdgeAt(-width / 2 + (width * s) / 40))
  const ringY = hi + 1 + hole / 2

  const withLoop = await run(heart, markerGrid(), { lighting: 'plain', hangLoop: true, loopHoleMm: hole })
  const without = await run(heart, markerGrid(), { lighting: 'plain', hangLoop: false })
  const a = partNamed(withLoop, 'lithophane')
  assertClean('heart/loop', a)
  assert.ok(assertCleanVolume(a) > assertCleanVolume(partNamed(without, 'lithophane')), 'the loop adds material')

  const cz = 55
  let ringVertices = 0
  for (let i = 0; i < a.positions.length; i += 3) {
    const x = a.positions[i]
    const sy = a.positions[i + 2] - cz
    const d = Math.hypot(x, sy - ringY)
    assert.ok(d > hole / 2 - 0.06, `nothing inside the hole (${d})`)
    if (d < width / 2 + 0.1 && sy > hi) ringVertices++
  }
  assert.ok(ringVertices > 20, `loop vertices above the dip: ${ringVertices}`)
  // The loop stays inside the heart's own height, so the lamp is still 110 mm tall.
  const b = boxOf(a)
  assert.ok(b.max[2] - b.min[2] >= 110 - 0.15)
})

test('heart: only the lithophane part prints lying down; same input gives the same mesh; cancel works', async () => {
  const a = await run(heart, markerGrid(), { quality: 'preview' })
  const b = await run(heart, markerGrid(), { quality: 'preview' })
  for (const name of ['lithophane', 'base'] as const) {
    assert.equal(fingerprint(partNamed(a, name)), fingerprint(partNamed(b, name)))
  }
  assert.equal(a.printRotationXDeg?.base, undefined)
  await assert.rejects(run(heart, markerGrid(), {}, { cancelled: () => true }))
})

test('heart: a photo with real detail builds within the triangle budget at default settings', async () => {
  const detail = makeGrid(240, 220, (u, v) => 0.5 + 0.5 * Math.sin(u * 40) * Math.cos(v * 33))
  const r = await run(heart, detail)
  for (const p of r.parts) assertClean(`heart/${p.name}`, p)
  assert.ok(r.triangleCount <= 650_000, `triangle budget: ${r.triangleCount}`)
  // The cut shape is simplified within 0.02 mm (far below a printable layer), so smooth areas of the
  // relief use fewer triangles; a photo with detail still keeps a dense mesh.
  assert.ok(r.triangleCount > 20_000, `the relief keeps its detail: ${r.triangleCount}`)
  assert.ok(vertexCount(partNamed(r, 'lithophane')) > 10_000)
})

test('definitions carry usable defaults for the form', () => {
  assert.equal(typeof defaultsOf(ball.definition).diameterMm, 'number')
  assert.equal(typeof defaultsOf(heart.definition).widthMm, 'number')
})
