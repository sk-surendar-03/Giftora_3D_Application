import test from 'node:test'
import assert from 'node:assert/strict'
import type { LampPart } from '../types'
import { checkLampParts, exportDecision, lampFilename, partStatusList, readableLampError } from '../lampExport.js'
import { markerGrid, runShape, useNodeManifold } from './shapeTestUtils'

useNodeManifold()

test('VALID exports normally, WARNING exports with a recorded notice', () => {
  const valid = exportDecision('VALID')
  assert.deepEqual({ ...valid }, { status: 'VALID', allowed: true, suffix: '', notice: null })
  const warn = exportDecision('WARNING')
  assert.equal(warn.allowed, true)
  assert.equal(warn.suffix, '')
  assert.match(warn.notice ?? '', /issues/i)
})

test('NEEDS_REVIEW exports but is labelled "needs review" in the file name and the notice', () => {
  const d = exportDecision('NEEDS_REVIEW')
  assert.equal(d.allowed, true)
  assert.equal(d.suffix, '-needs-review')
  assert.match(d.notice ?? '', /needs review/i)
  assert.equal(lampFilename('cylinder', { widthMm: 108.7, depthMm: 108.7, heightMm: 138 }, d.suffix, 'stl'), 'giftora-lamp-cylinder-109x109x138mm-needs-review.stl')
})

test('INVALID is never exported, and a missing check is not a pass', () => {
  const invalid = exportDecision('INVALID')
  assert.equal(invalid.allowed, false)
  assert.match(invalid.notice ?? '', /cannot be downloaded/i)
  assert.match(invalid.suffix, /not-for-production/)
  for (const status of [undefined, null, '', 'banana']) {
    assert.equal(exportDecision(status as never).allowed, false, String(status))
  }
})

test('the real check passes a clean lamp and reports every file separately', async () => {
  const r = await runShape('cylinder', markerGrid())
  const report = checkLampParts(r.parts)
  assert.equal(report.status, 'VALID')
  const list = partStatusList(report)
  assert.deepEqual(list.map((p) => p.key), ['panel', 'base', 'cap'])
  assert.ok(list.every((p) => p.status === 'VALID'))
  assert.equal(exportDecision(report.status).allowed, true)
})

test('the real check blocks a lamp with a hole in it (never exported as a validated file)', async () => {
  const r = await runShape('flat', markerGrid())
  const panel = r.parts[0]
  // Remove a few triangles: the surface now has open edges.
  const broken: LampPart = { ...panel, indices: panel.indices.slice(0, panel.indices.length - 3 * 40) }
  const report = checkLampParts([broken])
  assert.notEqual(report.status, 'VALID')
  const decision = exportDecision(report.status)
  assert.ok(report.openEdgeCount > 0)
  if (report.status === 'INVALID') assert.equal(decision.allowed, false)
  else assert.equal(decision.suffix, '-needs-review')
})

test('an inside-out lamp is INVALID and cannot be exported', async () => {
  const r = await runShape('flat', markerGrid())
  const panel = r.parts[0]
  const flipped = new Uint32Array(panel.indices.length)
  for (let i = 0; i < panel.indices.length; i += 3) {
    flipped[i] = panel.indices[i]
    flipped[i + 1] = panel.indices[i + 2]
    flipped[i + 2] = panel.indices[i + 1]
  }
  const report = checkLampParts([{ ...panel, indices: flipped }])
  assert.equal(report.status, 'INVALID')
  assert.equal(exportDecision(report.status).allowed, false)
})

test('no parts at all is INVALID, never a pass', () => {
  const report = checkLampParts([])
  assert.equal(report.status, 'INVALID')
  assert.equal(exportDecision(report.status).allowed, false)
})

test('file names are safe and carry the size', () => {
  assert.equal(lampFilename('flat', { widthMm: 100, depthMm: 3.2, heightMm: 128.8 }, '', 'stl'), 'giftora-lamp-flat-100x3x129mm.stl')
  assert.match(lampFilename('../../etc/passwd', { widthMm: 1, depthMm: 1, heightMm: 1 }, '', '3mf'), /^[a-z0-9._-]+$/i)
  assert.doesNotMatch(lampFilename('a/b\\c', undefined, '', 'zip'), /[\\/]/)
})

test('errors are shown as plain sentences, never raw JSON', () => {
  assert.equal(readableLampError(new Error('The lamp is too big.')), 'The lamp is too big.')
  assert.equal(readableLampError(new Error('{"error":"x"}')), 'Something went wrong. Please try again.')
  assert.equal(readableLampError(null), 'Something went wrong. Please try again.')
  assert.equal(readableLampError('Plain text'), 'Plain text')
})
