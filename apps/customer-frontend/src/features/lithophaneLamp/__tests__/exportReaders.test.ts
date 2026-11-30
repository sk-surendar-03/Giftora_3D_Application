// Proves the independent readers used by the export tests actually reject bad input,
// so a green export test means something.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildThreeMf } from '../engine/export/threeMf'
import { buildBinaryStl } from '../engine/export/stl'
import { makeBox, parseStl, parseXml, readZip } from './exportTestUtils'
import type { LampResult } from '../types'

const result = (): LampResult => ({
  shapeId: 'flat',
  parts: [makeBox(10, 10, 10)],
  dimensionsMm: { widthMm: 10, depthMm: 10, heightMm: 10 },
  triangleCount: 12,
  warnings: [],
})

test('XML reader rejects malformed documents', () => {
  const bad = [
    '<a><b></a></b>', // crossed tags
    '<a>', // unclosed
    '<a></a><b></b>', // two roots
    '<a x="1" x="2"/>', // duplicate attribute
    '<a x=1/>', // unquoted attribute
    '<a>fish & chips</a>', // bare ampersand
    '<a x="<"/>', // < in attribute
    '<a>\u0001</a>', // control character
    '</a>', // stray end tag
    'plain text',
  ]
  for (const xml of bad) assert.throws(() => parseXml(xml), undefined, `should reject: ${xml}`)
  assert.doesNotThrow(() => parseXml('<?xml version="1.0"?><a x="1 &amp; 2"><b/>t&lt;</a>'))
})

test('ZIP reader rejects a corrupted package (CRC) and a truncated one', async () => {
  const bytes = await buildThreeMf(result(), { creationDate: '2026-11-28' })
  assert.doesNotThrow(() => readZip(bytes))

  const corrupted = bytes.slice()
  corrupted[Math.floor(corrupted.length / 3)] ^= 0xff
  assert.throws(() => readZip(corrupted))

  assert.throws(() => readZip(bytes.slice(0, bytes.length - 30)))
})

test('STL reader rejects a truncated file', () => {
  const stl = buildBinaryStl([makeBox(1, 1, 1)])
  assert.doesNotThrow(() => parseStl(stl))
  assert.throws(() => parseStl(stl.slice(0, stl.length - 10)))
})
