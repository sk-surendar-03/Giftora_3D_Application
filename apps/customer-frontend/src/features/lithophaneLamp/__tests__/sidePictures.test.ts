import test from 'node:test'
import assert from 'node:assert/strict'
import { circleGrid, fingerprint, markerGrid, runShape, useNodeManifold } from './shapeTestUtils'
import { computeImageDigest } from '../lampOrder.js'

useNodeManifold()

// Enclosed volume of a part: the same wherever the side sits round the lamp, different for a different picture.
function volumeOf(part: { positions: Float32Array; indices: Uint32Array }): number {
  const v = part.positions
  let sum = 0
  for (let i = 0; i < part.indices.length; i += 3) {
    const a = part.indices[i] * 3, b = part.indices[i + 1] * 3, c = part.indices[i + 2] * 3
    sum += (v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])) / 6
  }
  return Math.round(sum * 10) / 10
}

const lithophanes = (result: Awaited<ReturnType<typeof runShape>>) => result.parts.filter((p) => p.name === 'lithophane')

test('polygon: with one picture every side shows it; with pictures of their own the sides differ', async () => {
  const first = markerGrid(120, 160)
  const second = circleGrid(120, 160)

  const same = lithophanes(await runShape('polygon', first, { params: { quality: 'preview' } }))
  assert.equal(same.length, 6)
  assert.equal(new Set(same.map(volumeOf)).size, 1, 'one picture: every side identical')

  const own = lithophanes(await runShape('polygon', { ...first, more: [second, null, null, null, null] }, { params: { quality: 'preview' } }))
  assert.equal(own.length, 6)
  assert.notEqual(volumeOf(own[0]), volumeOf(own[1]), 'side 2 shows its own picture')
  assert.equal(volumeOf(own[0]), volumeOf(same[0]), 'side 1 is still the first picture')
  assert.equal(volumeOf(own[2]), volumeOf(own[0]), 'a side without its own picture shows the first one')
})

test('round lamp: two pictures make one wrap, and the second picture changes it', async () => {
  const first = markerGrid(120, 160)
  const second = circleGrid(120, 160)
  const twoSame = lithophanes(await runShape('cylinder', first, { params: { quality: 'preview', pictureCount: 2 } }))
  const twoOwn = lithophanes(await runShape('cylinder', { ...first, more: [second] }, { params: { quality: 'preview', pictureCount: 2 } }))
  assert.equal(twoSame.length, 1)
  assert.notEqual(fingerprint(twoSame[0]), fingerprint(twoOwn[0]))
})

test('the design fingerprint covers the other pictures, and is unchanged for a single picture', async () => {
  const first = markerGrid(40, 50)
  const second = circleGrid(40, 50)
  const single = await computeImageDigest(first)
  assert.equal(await computeImageDigest({ ...first, more: undefined }), single)
  const withMore = await computeImageDigest({ ...first, more: [second] })
  assert.notEqual(withMore, single)
  assert.notEqual(await computeImageDigest({ ...first, more: [circleGrid(40, 50, 0.4)] }), withMore)
})
