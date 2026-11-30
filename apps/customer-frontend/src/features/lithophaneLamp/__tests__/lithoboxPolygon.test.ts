import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultParams, resolveParams } from '../engine/params'
import { getShapeDefinition } from '../shapes/registry'
import { polygonShape } from '../lithobox/shapes/polygon'
import { analyzePart, boxOf, markerGrid, runShape, useNodeManifold } from './shapeTestUtils'
import type { LampPartName } from '../types'

useNodeManifold()

// Numbers recorded by running Lithobox Creator's own, unmodified engine (commit 3049a2e, src/shapes/polygon and
// src/litho, in node, support fins off) on the same 200 x 260 marker photo (contain fit): triangles and bounds, in place.
type B = [number[], number[]]
interface Ref { name: LampPartName; tris: number; b: B }
const L = (tris: number, ...bs: B[]): Ref[] => bs.map((b) => ({ name: 'lithophane' as const, tris, b }))
const CASES: { name: string; params: Record<string, string | number | boolean>; ref: Ref[] }[] = [
  {
    name: 'six sides (default), Normal',
    params: { quality: 'normal' },
    ref: [
      ...L(181422,
        [[-40, -88.2, 7.5], [40, -85, 107.5]], [[53.61, -78.74, 7.5], [96.39, -7.86, 107.5]], [[53.61, 7.86, 7.5], [96.39, 78.74, 107.5]],
        [[-40, 85, 7.5], [40, 88.2, 107.5]], [[-96.39, 7.86, 7.5], [-53.61, 78.74, 107.5]], [[-96.39, -78.74, 7.5], [-53.61, -7.86, 107.5]]),
      { name: 'base', tris: 2996, b: [[-103.11, -89.7, 0], [103.11, 89.7, 104.5]] },
      { name: 'lid', tris: 1848, b: [[-103.11, -89.7, 100.5], [103.11, 89.7, 110.5]] },
    ],
  },
  {
    name: 'eight sides 70 x 150 with a top picture, Normal',
    params: { sides: '8', topPanel: true, widthMm: 70, heightMm: 150, quality: 'normal' },
    ref: [
      ...L(237398,
        [[-35, -110.24, 7.5], [35, -107.04, 157.5]], [[50.94, -102.7, 7.5], [102.7, -50.94, 157.5]], [[107.04, -35, 7.5], [110.24, 35, 157.5]],
        [[50.94, 50.94, 7.5], [102.7, 102.7, 157.5]], [[-35, 107.04, 7.5], [35, 110.24, 157.5]], [[-102.7, 50.94, 7.5], [-50.94, 102.7, 157.5]],
        [[-110.24, -35, 7.5], [-107.04, 35, 157.5]], [[-102.7, -102.7, 7.5], [-50.94, -50.94, 157.5]]),
      { name: 'lithophane', tris: 817894, b: [[-105.14, -105.14, 155.7], [105.14, 105.14, 158.9]] },
      { name: 'base', tris: 3522, b: [[-111.74, -111.74, 0], [111.74, 111.74, 154.5]] },
      { name: 'lid', tris: 2432, b: [[-111.74, -111.74, 150.5], [111.74, 111.74, 160.5]] },
    ],
  },
  {
    name: 'three sides, Draft',
    params: { sides: '3', quality: 'draft' },
    ref: [
      ...L(79558, [[-48.25, -36.67, 7.5], [48.25, -33.47, 107.5]], [[4.86, -25.05, 7.5], [55.89, 60.12, 107.5]], [[-55.89, -25.05, 7.5], [-4.86, 60.12, 107.5]]),
      { name: 'base', tris: 1946, b: [[-63.92, -38.17, 0], [63.92, 73.34, 104.5]] },
      { name: 'lid', tris: 1008, b: [[-63.92, -38.17, 100.5], [63.92, 73.34, 110.5]] },
    ],
  },
]

for (const c of CASES) {
  test(`the polygon lamp reproduces Lithobox: ${c.name}`, async () => {
    const r = await runShape('polygon', markerGrid(200, 260), { params: c.params })
    assert.equal(r.parts.length, c.ref.length)
    const byName = (n: string) => r.parts.filter((p) => p.name === n)
    const taken: Record<string, number> = {}
    for (const want of c.ref) {
      // Lithobox's order within a name is kept (sides 1..n, then the top picture)
      const part = byName(want.name)[(taken[want.name] = (taken[want.name] ?? -1) + 1)]
      assert.ok(part, want.name)
      assert.equal(part.indices.length / 3, want.tris, `${want.name} #${taken[want.name]} triangles`)
      const b = boxOf(part)
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(b.min[i] - want.b[0][i]) < 0.011, `${want.name} min[${i}] ${b.min[i]} vs ${want.b[0][i]}`)
        assert.ok(Math.abs(b.max[i] - want.b[1][i]) < 0.011, `${want.name} max[${i}] ${b.max[i]} vs ${want.b[1][i]}`)
      }
    }
    // 3D check: closed and manifold; a few zero-area triangles are only flagged
    for (const p of r.parts) {
      const a = analyzePart(p)
      assert.equal(a.openEdgeCount, 0, p.name)
      assert.equal(a.nonManifoldEdgeCount, 0, p.name)
      assert.ok(a.status === 'VALID' || (a.status === 'WARNING' && a.issues.every((i) => i.code === 'degenerate_triangles')), `${p.name}: ${a.status}`)
    }
  })
}

test('the polygon lid prints upside down; the body and pictures print as built', async () => {
  const r = await runShape('polygon', markerGrid(200, 260), { params: { quality: 'draft' } })
  assert.deepEqual(r.printRotationXDeg, { lid: 180 })
})

test('the live preview of the polygon lamp carries the viewer payload (ghost pictures, lamp)', async () => {
  const live = await runShape('polygon', markerGrid(200, 260), { params: { quality: 'preview' } })
  assert.ok(live.lithobox)
  assert.equal(live.lithobox.slots.length, 6)
  assert.ok(live.lithobox.parts.some((p) => p.id === 'lamp'))
  assert.ok(live.previewParts?.some((p) => p.name === 'lamp'))
})

test('polygon settings: Lithobox groups and defaults, text and power base included, no colour or fin settings', () => {
  const keys = getShapeDefinition('polygon').params.map((p) => p.key)
  for (const k of ['sides', 'widthMm', 'heightMm', 'maxThicknessMm', 'lighting', 'topPanel', 'minThicknessMm', 'quality', 'photoFit']) {
    if (k === 'lighting') continue // the polygon always has its base
    assert.ok(keys.includes(k), k)
  }
  // Giftora text and power base (dated 2026-11-30, see MODIFICATIONS): now wired into the
  // part list by shapes/lithoboxBuild.ts, so their settings are shown and kept.
  for (const k of ['baseText', 'baseTextStyle', 'baseTextSize', 'topText', 'topTextStyle', 'topTextSize', 'textFont', 'textDepth', 'powerBase', 'powerHeight', 'powerJoint']) assert.ok(keys.includes(k), k)
  for (const k of ['lithoColour', 'lithoSupports']) assert.ok(!keys.includes(k), k)
  const d = defaultParams('polygon')
  assert.equal(d.sides, '6')
  assert.equal(d.widthMm, 80)
  assert.equal(d.heightMm, 100)
  assert.equal(resolveParams('polygon', { sides: '7' }).params.sides, '6')
  assert.deepEqual(polygonShape.presets?.map((p) => p.id), ['small', 'medium', 'lantern'])
})
