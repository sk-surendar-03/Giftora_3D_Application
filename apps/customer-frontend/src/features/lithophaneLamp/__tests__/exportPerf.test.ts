// Performance and memory of the exporters at 500,000 triangles. Numbers are printed for the report;
// the assertions only use generous limits so slow machines do not make the suite flaky.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBinaryStl } from '../engine/export/stl'
import { buildThreeMf } from '../engine/export/threeMf'
import { analyzeMesh } from '../../photoLampStudio/geometry/meshValidator'
import { makeCylinderGrid, parseStl, readZip, toGeometry } from './exportTestUtils'
import type { LampResult } from '../types'

const mb = (n: number): string => (n / 1048576).toFixed(1)

function bigLamp(): LampResult {
  const part = makeCylinderGrid(40, 120, 500, 499, 'lithophane') // 2*500*499 + 2*500 = 500,000 triangles
  return {
    shapeId: 'cylinder',
    parts: [part],
    dimensionsMm: { widthMm: 80, depthMm: 80, heightMm: 120 },
    triangleCount: part.indices.length / 3,
    warnings: [],
  }
}

test('perf: 500,000-triangle STL and 3MF', async () => {
  const lamp = bigLamp()
  assert.equal(lamp.triangleCount, 500_000)
  const report: string[] = []

  globalThis.gc?.()
  const rssBefore = process.memoryUsage().rss
  let t = performance.now()
  const stl = buildBinaryStl(lamp.parts)
  const stlMs = performance.now() - t
  const stlRssPeak = process.memoryUsage().rss - rssBefore
  report.push(`STL: ${stlMs.toFixed(0)} ms, ${mb(stl.byteLength)} MB, rss delta ${mb(stlRssPeak)} MB`)
  assert.equal(stl.byteLength, 84 + 500_000 * 50)
  assert.equal(parseStl(stl).triangleCount, 500_000)
  assert.ok(stlMs < 5000, `STL took ${stlMs} ms`)

  const rssBefore3mf = process.memoryUsage().rss
  t = performance.now()
  const threeMf = await buildThreeMf(lamp, { creationDate: '2026-11-28' })
  const mfMs = performance.now() - t
  const mfRssDelta = process.memoryUsage().rss - rssBefore3mf
  report.push(`3MF: ${mfMs.toFixed(0)} ms, ${mb(threeMf.byteLength)} MB zipped, rss delta ${mb(mfRssDelta)} MB`)
  assert.ok(mfMs < 30000, `3MF took ${mfMs} ms`)

  t = performance.now()
  const files = readZip(threeMf)
  const model = files.find((f) => f.path === '3D/3dmodel.model')!
  report.push(`3MF model XML: ${mb(model.data.byteLength)} MB uncompressed; independent unzip+CRC ${(performance.now() - t).toFixed(0)} ms`)
  const xml = new TextDecoder().decode(model.data)
  assert.equal((xml.match(/<triangle /g) ?? []).length, 500_000)

  // Validator on the 500k mesh (the same check the shop runs on upload).
  t = performance.now()
  const analysis = analyzeMesh(toGeometry(lamp.parts[0].positions, lamp.parts[0].indices))
  report.push(`mesh validator: ${(performance.now() - t).toFixed(0)} ms, status ${analysis.status}, open edges ${analysis.openEdgeCount}`)
  assert.equal(analysis.openEdgeCount, 0)

  console.log(`\n[export perf]\n  ${report.join('\n  ')}\n`)
})
