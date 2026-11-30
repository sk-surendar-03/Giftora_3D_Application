import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBinaryStl } from '../engine/export/stl'
import { buildPartStlZip } from '../engine/export'
import { safeFilename } from '../engine/export/download'
import {
  checkParts,
  ExportError,
  MAX_EXPORT_TRIANGLES,
  WARN_TRIANGLES,
} from '../engine/export/validate'
import type { LampPart } from '../types'
import { analyzeMesh } from '../../photoLampStudio/geometry/meshValidator'
import {
  boundsOf,
  makeBox,
  makeCylinder,
  parseStl,
  readZip,
  signedVolumeSoup,
  toGeometry,
} from './exportTestUtils'

function expectedCylinderVolume(r: number, h: number, seg: number): number {
  // Area of a regular polygon inscribed in the circle, times height.
  return 0.5 * seg * r * r * Math.sin((2 * Math.PI) / seg) * h
}

test('STL: layout, header and triangle count', () => {
  const box = makeBox(10, 20, 30)
  const bytes = buildBinaryStl([box], { solidName: 'panel' })
  const stl = parseStl(bytes) // throws if length does not match the count
  assert.equal(stl.triangleCount, 12)
  assert.equal(bytes.byteLength, 84 + 12 * 50)
  assert.equal(stl.header.length, 80)
  const headerText = new TextDecoder().decode(stl.header)
  assert.ok(!headerText.toLowerCase().startsWith('solid'), 'binary STL header must not start with "solid"')
  assert.ok(headerText.startsWith('GIFTORA'))
  assert.ok(stl.attributes.every((a) => a === 0))
})

test('STL: header sanitises hostile names and stays 80 bytes', () => {
  const bytes = buildBinaryStl([makeBox(5, 5, 5)], { solidName: 'solid \u0000é\n'.repeat(20) })
  const stl = parseStl(bytes)
  assert.equal(stl.header.length, 80)
  assert.ok(stl.header.every((b) => b >= 0x20 && b <= 0x7e))
  assert.ok(!new TextDecoder().decode(stl.header).toLowerCase().startsWith('solid'))
})

test('STL: round trip keeps bounds, volume and per-triangle normals (box)', () => {
  const box = makeBox(10, 20, 30)
  const stl = parseStl(buildBinaryStl([box]))
  const bounds = boundsOf(stl.vertices)
  assert.deepEqual(bounds.min, [-5, -10, 0])
  assert.deepEqual(bounds.max, [5, 10, 30])
  assert.ok(Math.abs(signedVolumeSoup(stl.vertices) - 10 * 20 * 30) < 1e-3)

  // Every normal is a unit vector and matches the face direction (outward).
  for (let t = 0; t < stl.triangleCount; t++) {
    const nx = stl.normals[t * 3], ny = stl.normals[t * 3 + 1], nz = stl.normals[t * 3 + 2]
    assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-5, `triangle ${t} normal is not unit length`)
    // Centroid relative to the box centre must lie on the same side as the normal.
    const cx = (stl.vertices[t * 9] + stl.vertices[t * 9 + 3] + stl.vertices[t * 9 + 6]) / 3
    const cy = (stl.vertices[t * 9 + 1] + stl.vertices[t * 9 + 4] + stl.vertices[t * 9 + 7]) / 3
    const cz = (stl.vertices[t * 9 + 2] + stl.vertices[t * 9 + 5] + stl.vertices[t * 9 + 8]) / 3 - 15
    assert.ok(nx * cx + ny * cy + nz * cz > 0, `triangle ${t} normal points inward`)
  }
})

test('STL: multi-part round trip keeps triangle count, bounds and volume', () => {
  const box = makeBox(40, 40, 10, 'lithophane')
  const cyl = makeCylinder(12, 25, 64, 'base')
  const stl = parseStl(buildBinaryStl([box, cyl]))
  // Box 12 + cylinder (2 side triangles per segment + 2 cap triangles per segment).
  assert.equal(stl.triangleCount, 12 + 2 * 64 + 2 * 64)
  const expected = 40 * 40 * 10 + expectedCylinderVolume(12, 25, 64)
  assert.ok(Math.abs(signedVolumeSoup(stl.vertices) - expected) < 0.5, 'combined volume')
  const b = boundsOf(stl.vertices)
  assert.deepEqual(b.max.map((v) => Math.round(v * 1000) / 1000), [20, 20, 25])
})

test('STL: degenerate triangle gets a zero normal, not NaN', () => {
  const part: LampPart = {
    name: 'lithophane',
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]),
    indices: new Uint32Array([0, 1, 2]),
    colorHint: '#fff',
  }
  const stl = parseStl(buildBinaryStl([part]))
  assert.deepEqual([...stl.normals], [0, 0, 0])
})

test('STL: identical input gives identical bytes', () => {
  const a = buildBinaryStl([makeBox(10, 10, 10)])
  const b = buildBinaryStl([makeBox(10, 10, 10)])
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0)
})

test('STL: parsed-back closed shapes pass the Giftora mesh validator', () => {
  for (const part of [makeBox(30, 30, 20), makeCylinder(15, 40, 48)]) {
    const stl = parseStl(buildBinaryStl([part]))
    const analysis = analyzeMesh(toGeometry(new Float32Array(stl.vertices)))
    assert.equal(analysis.openEdgeCount, 0, `${part.name} open edges`)
    assert.equal(analysis.nonManifoldEdgeCount, 0, `${part.name} non-manifold edges`)
    assert.ok(analysis.signedVolumeMm3 > 0, `${part.name} volume should be positive`)
    assert.equal(analysis.status, 'VALID', `${part.name}: ${analysis.issues.map((i) => i.message).join('; ')}`)
  }
})

test('STL: a mesh with a missing triangle is NOT reported valid after the round trip', () => {
  const box = makeBox(30, 30, 20)
  const broken: LampPart = { ...box, indices: box.indices.slice(0, box.indices.length - 3) }
  const stl = parseStl(buildBinaryStl([broken]))
  const analysis = analyzeMesh(toGeometry(new Float32Array(stl.vertices)))
  assert.ok(analysis.openEdgeCount > 0)
  assert.notEqual(analysis.status, 'VALID')
})

test('export errors: empty, malformed, NaN and out-of-range input are refused with readable messages', () => {
  const expectCode = (fn: () => unknown, code: string): void => {
    assert.throws(fn, (err: unknown) => err instanceof ExportError && err.code === code && err.message.length > 10)
  }
  expectCode(() => buildBinaryStl([]), 'EMPTY')
  expectCode(() => buildBinaryStl(undefined as unknown as LampPart[]), 'EMPTY')

  const good = makeBox(10, 10, 10)
  expectCode(() => buildBinaryStl([{ ...good, positions: new Float32Array(0) }]), 'INVALID_MESH')
  expectCode(() => buildBinaryStl([{ ...good, positions: new Float32Array(10) }]), 'INVALID_MESH')
  expectCode(() => buildBinaryStl([{ ...good, indices: new Uint32Array(0) }]), 'INVALID_MESH')
  expectCode(() => buildBinaryStl([{ ...good, indices: new Uint32Array(4) }]), 'INVALID_MESH')
  expectCode(
    () => buildBinaryStl([{ ...good, positions: good.positions.map((v, i) => (i === 5 ? NaN : v)) }]),
    'INVALID_MESH',
  )
  expectCode(
    () => buildBinaryStl([{ ...good, positions: good.positions.map((v, i) => (i === 5 ? Infinity : v)) }]),
    'INVALID_MESH',
  )
  expectCode(() => buildBinaryStl([{ ...good, indices: new Uint32Array([0, 1, 99]) }]), 'INVALID_MESH')
  expectCode(
    () => buildBinaryStl([{ ...good, positions: [1, 2, 3] as unknown as Float32Array }]),
    'INVALID_MESH',
  )
})

test('export limits: warns above 1,000,000 triangles and refuses above the hard cap', () => {
  const tinyPositions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const warnPart: LampPart = {
    name: 'lithophane',
    positions: tinyPositions,
    indices: new Uint32Array((WARN_TRIANGLES + 1) * 3), // all zeros: valid indices, degenerate triangles
    colorHint: '#fff',
  }
  const check = checkParts([warnPart])
  assert.equal(check.triangleCount, WARN_TRIANGLES + 1)
  assert.equal(check.warnings.length, 1)
  assert.match(check.warnings[0], /large/i)

  const hugePart: LampPart = { ...warnPart, indices: new Uint32Array((MAX_EXPORT_TRIANGLES + 1) * 3) }
  assert.throws(
    () => buildBinaryStl([hugePart]),
    (err: unknown) => err instanceof ExportError && err.code === 'TOO_LARGE' && /Lower the detail/.test(err.message),
  )
})

test('per-part STL zip: one valid STL per part with unique safe names', () => {
  const zip = readZip(buildPartStlZip([makeBox(10, 10, 10, 'lithophane'), makeCylinder(5, 10, 16, 'base'), makeBox(4, 4, 4, 'base')], 'My Lamp!'))
  assert.equal(zip.length, 3)
  assert.equal(new Set(zip.map((f) => f.path)).size, 3, 'file names are unique')
  for (const file of zip) {
    assert.match(file.path, /^[a-z0-9._-]+\.stl$/)
    const stl = parseStl(file.data)
    assert.ok(stl.triangleCount > 0)
  }
})

test('safeFilename: strips unsafe characters, keeps a usable name', () => {
  assert.equal(safeFilename('My Lamp / v2: "Heart"', 'STL'), 'my-lamp-v2-heart.stl')
  assert.equal(safeFilename('../../etc/passwd', '.stl'), 'etc-passwd.stl')
  assert.equal(safeFilename('', '3mf'), 'lithophane-lamp.3mf')
  assert.equal(safeFilename('Été café', 'stl'), 'ete-cafe.stl')
  assert.ok(safeFilename('x'.repeat(300), 'stl').length <= 64)
  assert.equal(safeFilename('a b', ''), 'a-b')
})
