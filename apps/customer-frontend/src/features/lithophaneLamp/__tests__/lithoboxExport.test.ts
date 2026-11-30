import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPartStlZip } from '../engine/export'
import { buildThreeMf } from '../engine/export/threeMf'
import { findAll, parseStl, parseXml, readZip } from './exportTestUtils'
import { analyzePart, markerGrid, runShape, useNodeManifold } from './shapeTestUtils'
import { checkLampParts } from '../lampExport'
import { partitionLampParts } from '../lampOrder'
import type { LampShapeId } from '../types'

useNodeManifold()

// The exports of the Lithobox shapes, read back by independent readers (exportTestUtils parses the bytes from scratch).
const CASES: [LampShapeId, Record<string, string | number | boolean>][] = [
  ['flat', {}],
  ['flat', { lighting: 'stand' }],
  ['flat', { lighting: 'plain', loop: true }],
  ['flat', { lighting: 'frame' }],
  ['polygon', {}],
  ['polygon', { sides: '3', topPanel: true }],
]

for (const [id, params] of CASES) {
  test(`${id} ${JSON.stringify(params)}: the STL zip and the 3MF open and hold every part`, async () => {
    const lamp = await runShape(id, markerGrid(120, 160), { params: { quality: 'draft', ...params } })
    const zip = readZip(buildPartStlZip(lamp.parts, 'lamp'))
    assert.equal(zip.length, lamp.parts.length)
    zip.forEach((f, i) => assert.equal(parseStl(f.data).triangleCount, lamp.parts[i].indices.length / 3, f.path))

    const files = readZip(await buildThreeMf(lamp, { title: 'Lamp', creationDate: '2026-11-30', partRotationXDeg: lamp.printRotationXDeg }))
    const model = parseXml(new TextDecoder().decode(files.find((f) => f.path === '3D/3dmodel.model')!.data))
    const objects = findAll(model, 'object')
    assert.equal(objects.length, lamp.parts.length)
    const tris = findAll(model, 'triangle').length
    assert.equal(tris, lamp.triangleCount)

    // order flow: three files (panel, base, cap), each part checked by the real 3D check
    const g = partitionLampParts(lamp.parts)
    assert.ok(g.panel.length >= 1)
    const report = checkLampParts(lamp.parts)
    // VALID for most shapes. WARNING is accepted only when every issue is a degenerate_triangle
    // (a near-zero-area triangle that slicers handle without stopping — the circular top panel of
    // the polygon lamp can produce one at its circumference that cannot be removed without opening
    // the mesh). NEEDS_REVIEW or INVALID are never acceptable for manufacturing.
    const onlyDegen = report.status === 'WARNING' && report.issues.every((i: { code: string }) => i.code === 'degenerate_triangles')
    assert.ok(report.status === 'VALID' || onlyDegen, `checkLampParts: ${report.status} ${JSON.stringify(report.issues)}`)
    for (const p of lamp.parts) assert.notEqual(analyzePart(p).status, 'INVALID', p.name)
  })
}
