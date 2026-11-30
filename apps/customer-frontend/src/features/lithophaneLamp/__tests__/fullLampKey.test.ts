import test from 'node:test'
import assert from 'node:assert/strict'
import { fullLampKey } from '../hooks/useFullLamp.js'

const base = {
  shapeId: 'cylinder',
  params: { diameterMm: 100, quality: 'normal' },
  wantedQuality: 'normal',
  maxPanelBytes: undefined,
  photo: { id: 1, name: 'a.jpg', source: { width: 800, height: 600 } },
  transform: { zoom: 1, rotationDeg: 0 },
  tone: { gamma: 1 },
}

test('the same inputs give the same key, so one build serves STL, 3MF and the cart', () => {
  assert.equal(fullLampKey(base), fullLampKey({ ...base, params: { ...base.params } }))
})

test('any change to the lamp, the photo, its edits or the order limit gives a new key', () => {
  const key = fullLampKey(base)
  assert.notEqual(fullLampKey({ ...base, shapeId: 'arc' }), key)
  assert.notEqual(fullLampKey({ ...base, params: { ...base.params, diameterMm: 101 } }), key)
  assert.notEqual(fullLampKey({ ...base, wantedQuality: 'fine' }), key)
  assert.notEqual(fullLampKey({ ...base, maxPanelBytes: 1000 }), key)
  assert.notEqual(fullLampKey({ ...base, photo: { ...base.photo, id: 2 } }), key)
  assert.notEqual(fullLampKey({ ...base, transform: { zoom: 2, rotationDeg: 0 } }), key)
  assert.notEqual(fullLampKey({ ...base, tone: { gamma: 1.2 } }), key)
})

test('no photo is a valid key (nothing is built without one)', () => {
  assert.equal(typeof fullLampKey({ ...base, photo: null }), 'string')
})
