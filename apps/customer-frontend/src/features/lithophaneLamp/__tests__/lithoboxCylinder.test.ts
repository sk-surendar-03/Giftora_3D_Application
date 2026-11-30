import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultParams, resolveParams } from '../engine/params'
import { fromLithobox, toLithobox } from '../lithobox/paramMap'
import { cylinderShape } from '../lithobox/shapes/cylinder'
import { defaultValues } from '../lithobox/core/shape'
import { boxOf, markerGrid, partOf, runShape, useNodeManifold } from './shapeTestUtils'

useNodeManifold()

// Numbers recorded by running Lithobox Creator's own, unmodified engine (commit 3049a2e, src/shapes/cylinder
// and src/litho, in node) with diameter 100, height 130, thickness 3.2, one picture, Normal detail (0.3 mm).
const REFERENCE = { base: 2216, lid: 1920, lithophane: 1_760_304, top: 140_950 }
const REF_BOUNDS = {
  base: [[-54.35, -54.35, 0], [54.35, 54.35, 10]],
  lithophane: [[-50, -50, 6], [50, 50, 136]],
}

test('the cylinder reproduces Lithobox: triangle counts and bounds at 100 x 130 x 3.2, one picture', async () => {
  const r = await runShape('cylinder', markerGrid(200, 260), {
    params: { diameterMm: 100, heightMm: 130, maxThicknessMm: 3.2, pictureCount: 1, quality: 'normal' },
  })
  const tris = (name: Parameters<typeof partOf>[1]) => partOf(r, name).indices.length / 3
  assert.equal(tris('base'), REFERENCE.base)
  assert.equal(tris('lid'), REFERENCE.lid)
  assert.equal(tris('lithophane'), REFERENCE.lithophane)
  for (const name of ['base', 'lithophane'] as const) {
    const b = boxOf(partOf(r, name))
    const want = REF_BOUNDS[name]
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(b.min[i] - want[0][i]) < 0.01, `${name} min[${i}] ${b.min[i]}`)
      assert.ok(Math.abs(b.max[i] - want[1][i]) < 0.01, `${name} max[${i}] ${b.max[i]}`)
    }
  }
  assert.ok(r.lithobox === undefined, 'a file build does not carry the viewer payload')
})

test('the top picture reproduces Lithobox too, and the preview carries the viewer payload', async () => {
  const r = await runShape('cylinder', markerGrid(200, 260), { params: { topPanel: true, quality: 'normal' } })
  const top = r.parts.find((p) => p.tag === 'top')!
  assert.equal(top.indices.length / 3, REFERENCE.top)
  const live = await runShape('cylinder', markerGrid(200, 260), { params: { quality: 'preview' } })
  assert.ok(live.lithobox && live.lithobox.parts.some((p) => p.id === 'litho-round' && p.relief))
  assert.ok(live.lithobox.slots.some((s) => s.id === 'round'))
})

test("Giftora's setting names map onto Lithobox's and back without losing anything", () => {
  const ours = resolveParams('cylinder', defaultParams('cylinder')).params
  const lb = toLithobox(ours)
  const dv = defaultValues(cylinderShape)
  assert.equal(lb.cylDiameter, dv.cylDiameter)
  assert.equal(lb.panelHeight, dv.panelHeight)
  assert.equal(lb.panelThickness, dv.panelThickness)
  assert.equal(lb.slotClearance, dv.slotClearance)
  assert.equal(lb.lithoQuality, 'normal')
  const back = fromLithobox(lb)
  for (const [k, v] of Object.entries(ours)) assert.equal(back[k], v, k)
})

test("Lithobox's presets and defaults are the cylinder's defaults", () => {
  assert.deepEqual(cylinderShape.presets?.map((p) => p.id), ['small', 'medium', 'tall'])
  const d = defaultParams('cylinder')
  assert.equal(d.diameterMm, 100)
  assert.equal(d.heightMm, 130)
  assert.equal(d.maxThicknessMm, 3.2)
  assert.equal(d.pictureCount, 1)
  assert.equal(d.topRing, true)
  assert.equal(d.topPanel, false)
})
