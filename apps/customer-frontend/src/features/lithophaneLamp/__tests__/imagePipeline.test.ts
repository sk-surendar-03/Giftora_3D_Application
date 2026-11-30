import test from 'node:test'
import assert from 'node:assert/strict'
import {
  UPLOAD_LIMITS,
  sniffImageType,
  validateImageBytes,
  validateImageDimensions,
  validateUploadFile,
  workingSize,
} from '../engine/uploadValidation'
import { DEFAULT_TONE, applyTone, outputSize, toPreviewPixels, toThicknessGrid } from '../engine/tone'

const file = (over: Partial<{ name: string; type: string; size: number }> = {}) => ({
  name: 'photo.jpg',
  type: 'image/jpeg',
  size: 1024,
  ...over,
})

test('accepts JPG, JPEG, PNG and WebP files', () => {
  assert.equal(validateUploadFile(file()).ok, true)
  assert.equal(validateUploadFile(file({ name: 'a.JPEG' })).ok, true)
  assert.equal(validateUploadFile(file({ name: 'a.png', type: 'image/png' })).ok, true)
  assert.equal(validateUploadFile(file({ name: 'a.webp', type: 'image/webp' })).ok, true)
})

test('rejects missing, empty, wrong-type and oversized files with readable messages', () => {
  const cases: [Parameters<typeof validateUploadFile>[0], string][] = [
    [null, 'NO_FILE'],
    [file({ size: 0 }), 'EMPTY_FILE'],
    [file({ name: 'a.gif', type: 'image/gif' }), 'BAD_TYPE'],
    [file({ name: 'a.jpg', type: 'application/pdf' }), 'BAD_TYPE'],
    [file({ name: 'a.exe', type: 'image/jpeg' }), 'BAD_TYPE'],
    [file({ size: UPLOAD_LIMITS.maxBytes + 1 }), 'TOO_LARGE'],
  ]
  for (const [input, code] of cases) {
    const r = validateUploadFile(input)
    assert.equal(r.ok, false)
    if (!r.ok) {
      assert.equal(r.code, code)
      assert.ok(r.message.length > 10)
    }
  }
  assert.equal(validateUploadFile(file({ size: UPLOAD_LIMITS.maxBytes })).ok, true)
})

test('sniffs real image signatures and rejects disguised files', () => {
  assert.equal(sniffImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg')
  assert.equal(sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png')
  assert.equal(sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'webp')
  assert.equal(sniffImageType(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])), null)
  assert.equal(sniffImageType(new Uint8Array(0)), null)
  assert.equal(validateImageBytes(Uint8Array.from([0x4d, 0x5a, 0x90, 0x00])).ok, false)
})

test('validates image dimensions', () => {
  assert.equal(validateImageDimensions(1200, 800).ok, true)
  assert.equal(validateImageDimensions(199, 800).ok, false)
  assert.equal(validateImageDimensions(6001, 800).ok, false)
  assert.equal(validateImageDimensions(6000, 200).ok, true)
  assert.equal(validateImageDimensions(0, 0).ok, false)
  assert.equal(validateImageDimensions(Number.NaN, 400).ok, false)
})

test('working size downscales only large photos and keeps the shape', () => {
  assert.deepEqual(workingSize(1000, 500), { width: 1000, height: 500, scale: 1 })
  const big = workingSize(6000, 3000)
  assert.equal(big.width, 2000)
  assert.equal(big.height, 1000)
  const tall = workingSize(1500, 4000)
  assert.equal(tall.height, 2000)
  assert.equal(tall.width, 750)
})

const flat = { ...DEFAULT_TONE, contrast: 0 }

test('tone: identity at neutral settings, and brighter or darker with exposure', () => {
  assert.ok(Math.abs(applyTone(0.5, flat) - 0.5) < 1e-9)
  assert.ok(Math.abs(applyTone(0.25, { ...flat, exposureStops: 1 }) - 0.5) < 1e-9)
  assert.ok(Math.abs(applyTone(0.5, { ...flat, exposureStops: -1 }) - 0.25) < 1e-9)
  assert.equal(applyTone(0.9, { ...flat, exposureStops: 3 }), 1)
})

test('tone: output is always clamped to 0..1 and monotonic in luma', () => {
  const extremes = [-100, 0, 100]
  for (const b of extremes) {
    for (const c of extremes) {
      let prev = -1
      for (let i = 0; i <= 20; i++) {
        const v = applyTone(i / 20, { brightness: b, contrast: c, exposureStops: 0, gamma: 1.3, invert: false })
        assert.ok(v >= 0 && v <= 1)
        assert.ok(v >= prev - 1e-12)
        prev = v
      }
    }
  }
})

test('tone: invert flips and gamma lifts midtones', () => {
  assert.ok(Math.abs(applyTone(0.2, { ...flat, invert: true }) - 0.8) < 1e-9)
  assert.ok(applyTone(0.5, { ...flat, gamma: 2 }) > 0.5)
})

test('thickness grid: bright pixels are thin, dark pixels are thick, transparency counts as white', () => {
  const rgba = Uint8ClampedArray.from([
    255, 255, 255, 255, // white  -> thin
    0, 0, 0, 255, // black -> thick
    0, 0, 0, 0, // transparent black -> white -> thin
    128, 128, 128, 255,
  ])
  const grid = toThicknessGrid(rgba, 2, 2, flat)
  assert.equal(grid.width, 2)
  assert.equal(grid.data.length, 4)
  assert.ok(grid.data[0] < 0.01)
  assert.ok(grid.data[1] > 0.99)
  assert.ok(grid.data[2] < 0.01)
  assert.ok(grid.data[3] > 0.3 && grid.data[3] < 0.7)
  for (const v of grid.data) assert.ok(v >= 0 && v <= 1)
})

test('preview pixels use the same tone maths as the grid', () => {
  const rgba = Uint8ClampedArray.from([200, 200, 200, 255])
  const grid = toThicknessGrid(rgba, 1, 1, DEFAULT_TONE)
  const preview = toPreviewPixels(rgba, DEFAULT_TONE)
  assert.ok(Math.abs(preview[0] / 255 - (1 - grid.data[0])) < 0.01)
  assert.equal(preview[3], 255)
})

test('output size follows rotation and crop shape', () => {
  assert.deepEqual(outputSize(400, 200, 0, 'free', 200), { width: 200, height: 100 })
  assert.deepEqual(outputSize(400, 200, 90, 'free', 200), { width: 100, height: 200 })
  assert.deepEqual(outputSize(400, 200, 0, '1:1', 200), { width: 200, height: 200 })
  assert.deepEqual(outputSize(400, 200, 0, '9:16', 160), { width: 90, height: 160 })
})
