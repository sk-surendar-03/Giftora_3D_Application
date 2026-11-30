import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultParams, resolveParams } from '../engine/params'
import { getShapeDefinition } from '../shapes/registry'
import { panelShape } from '../lithobox/shapes/panel'
import { studioShape } from '../lithobox/studioShapes'
import { LAMP_ENABLED_SHAPES } from '../../../config/features'
import { boxOf, analyzePart, markerGrid, partOf, runShape, useNodeManifold } from './shapeTestUtils'
import type { LampPart, LampPartName } from '../types'

useNodeManifold()

// Numbers recorded by running Lithobox Creator's own, unmodified engine (commit 3049a2e, src/shapes/panel and
// src/litho, in node, support fins off) on the same 200 x 260 marker photo (contain fit), Normal detail (0.3 mm):
// triangles and bounds of each part, in place.
type Ref = Record<string, { tris: number; min: number[]; max: number[] }>
const CASES: { name: string; params: Record<string, string | number | boolean>; ref: Ref; names: Record<string, LampPartName> }[] = [
  {
    name: 'light box (default)',
    params: {},
    names: { base: 'base', hood: 'lid', 'litho-front': 'lithophane' },
    ref: {
      base: { tris: 2016, min: [-83, -39.9, 0], max: [83, 39.9, 10] },
      hood: { tris: 1456, min: [-83, -39.9, 6], max: [83, 39.9, 160.5] },
      'litho-front': { tris: 506000, min: [-75, -38.4, 7.5], max: [75, -35.2, 157.5] },
    },
  },
  {
    name: 'open stand',
    params: { lighting: 'stand' },
    names: { base: 'base', holder: 'holder', 'litho-front': 'lithophane' },
    ref: {
      base: { tris: 204, min: [-78.35, -29.9, 0], max: [78.35, 29.9, 10] },
      holder: { tris: 764, min: [-34.4, 15.15, 1.2], max: [34.4, 25.55, 116.9] },
      'litho-front': { tris: 506000, min: [-75, -28.4, 7.5], max: [75, -25.2, 157.5] },
    },
  },
  {
    name: 'picture alone with a loop',
    params: { lighting: 'plain', loop: true },
    names: { loop: 'loop', 'litho-front': 'lithophane' },
    ref: {
      loop: { tris: 280, min: [-5, -1.6, 148], max: [5, 1.6, 158.5] },
      'litho-front': { tris: 506000, min: [-75, -1.6, 0], max: [75, 1.6, 150] },
    },
  },
  {
    name: 'LED frame',
    params: { lighting: 'frame' },
    names: { frame: 'frame', back: 'back', foot: 'base', 'litho-front': 'lithophane' },
    ref: {
      frame: { tris: 48, min: [-83, -12.5, 3], max: [83, 10.1, 169] },
      back: { tris: 612, min: [-83, -6.6, 3], max: [83, 12.5, 169] },
      foot: { tris: 188, min: [-86, -32.5, 0], max: [86, 32.5, 8] },
      'litho-front': { tris: 506000, min: [-75, -10.15, 11], max: [75, -6.95, 161] },
    },
  },
  {
    name: 'light box 120 x 180, Draft',
    params: { widthMm: 120, heightMm: 180, quality: 'draft' },
    names: { base: 'base', hood: 'lid', 'litho-front': 'lithophane' },
    ref: {
      base: { tris: 2014, min: [-68, -39.9, 0], max: [68, 39.9, 10] },
      hood: { tris: 1440, min: [-68, -39.9, 6], max: [68, 39.9, 190.5] },
      'litho-front': { tris: 176400, min: [-60, -38.4, 7.5], max: [60, -35.2, 187.5] },
    },
  },
]

for (const c of CASES) {
  test(`the flat picture reproduces Lithobox: ${c.name}`, async () => {
    const r = await runShape('flat', markerGrid(200, 260), { params: { quality: 'normal', ...c.params } })
    const exported = r.parts.map((p) => p.name).sort()
    assert.deepEqual(exported, Object.values(c.names).sort(), 'the exported parts')
    // match each Lithobox part to ours by its name, in Lithobox's order within a name
    const used = new Set<LampPart>()
    for (const [id, want] of Object.entries(c.ref)) {
      const part = r.parts.find((p) => p.name === c.names[id] && !used.has(p))!
      used.add(part)
      assert.equal(part.indices.length / 3, want.tris, `${id} triangles`)
      const b = boxOf(part)
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(b.min[i] - want.min[i]) < 0.011, `${id} min[${i}] ${b.min[i]} vs ${want.min[i]}`)
        assert.ok(Math.abs(b.max[i] - want.max[i]) < 0.011, `${id} max[${i}] ${b.max[i]} vs ${want.max[i]}`)
      }
    }
    // the 3D check: every part VALID (or flagged, never silently broken)
    for (const p of r.parts) {
      const a = analyzePart(p)
      assert.notEqual(a.status, 'INVALID', `${p.name}: ${a.issues.map((i) => i.message).join('; ')}`)
    }
    assert.ok(r.lithobox === undefined)
  })
}

test('the light box prints its hood upside down; the stand holder lies back; nothing else turns', async () => {
  const box = await runShape('flat', markerGrid(200, 260), { params: { quality: 'draft' } })
  assert.deepEqual(box.printRotationXDeg, { lid: 180 })
  const stand = await runShape('flat', markerGrid(200, 260), { params: { lighting: 'stand', quality: 'draft' } })
  assert.deepEqual(stand.printRotationXDeg, { holder: -90 })
  const plain = await runShape('flat', markerGrid(200, 260), { params: { lighting: 'plain', quality: 'draft' } })
  assert.equal(plain.printRotationXDeg, undefined)
})

test('the live preview of the flat picture carries the viewer payload with its ghost picture and lamp', async () => {
  const live = await runShape('flat', markerGrid(200, 260), { params: { quality: 'preview' } })
  assert.ok(live.lithobox)
  assert.ok(live.lithobox.parts.some((p) => p.id === 'litho-front' && p.relief))
  assert.ok(live.lithobox.parts.some((p) => p.id === 'lamp'))
  assert.ok(live.previewParts?.some((p) => p.name === 'lamp'))
  assert.ok(!live.parts.some((p) => p.name === 'lamp'))
})

test('flat picture settings: Lithobox groups, text and power base included, no colour or fin settings', () => {
  const keys = getShapeDefinition('flat').params.map((p) => p.key)
  for (const k of ['widthMm', 'heightMm', 'maxThicknessMm', 'lighting', 'baseHeightMm', 'minThicknessMm', 'marginMm', 'curve', 'quality', 'photoFit']) assert.ok(keys.includes(k), k)
  // Giftora text and power base (dated 2026-11-30, see MODIFICATIONS): now wired into the
  // part list by shapes/lithoboxBuild.ts, so their settings are shown and kept.
  for (const k of ['baseText', 'baseTextStyle', 'baseTextSize', 'textFont', 'textDepth', 'powerBase', 'powerHeight', 'powerJoint']) assert.ok(keys.includes(k), k)
  for (const k of ['lithoColour', 'lithoSupports', 'filamentCyan']) assert.ok(!keys.includes(k), k)
  const d = defaultParams('flat')
  assert.equal(d.widthMm, 150)
  assert.equal(d.heightMm, 150)
  assert.equal(d.lighting, 'box')
  assert.equal(resolveParams('flat', { widthMm: 9999 }).params.widthMm, 300)
  assert.deepEqual(panelShape.presets?.map((p) => p.id), ['square', 'landscape', 'portrait'])
  assert.equal(studioShape('flat').id, 'panel')
})

test('the shape list: Flat picture, Cylinder lamp, Polygon lamp, in that order', () => {
  assert.deepEqual(LAMP_ENABLED_SHAPES.slice(0, 3), ['flat', 'cylinder', 'polygon'])
  assert.deepEqual(LAMP_ENABLED_SHAPES.map((id) => getShapeDefinition(id as 'flat').label), ['Flat picture', 'Cylinder lamp', 'Polygon lamp'])
})

test('a saved draft of the polygon lamp or the flat picture restores its own shape', async () => {
  const { sanitizeLampDraft, buildLampDraftData } = await import('../lampDraftData.js')
  for (const shapeId of ['flat', 'cylinder', 'polygon'] as const) {
    const saved = buildLampDraftData({ shapeId, params: defaultParams(shapeId), tone: {}, transform: {}, photo: null, title: 'x' })
    const back = sanitizeLampDraft(saved, LAMP_ENABLED_SHAPES)!
    assert.equal(back.shapeId, shapeId)
    assert.equal(back.params.quality, defaultParams(shapeId).quality)
  }
  assert.equal(sanitizeLampDraft({ shapeId: 'heart', params: { a: 1 } }, LAMP_ENABLED_SHAPES)!.shapeId, 'flat')
})
