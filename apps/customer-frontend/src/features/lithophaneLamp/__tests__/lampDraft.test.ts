import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LAMP_DRAFT_KEY,
  LAMP_DRAFT_MAX_AGE_MS,
  LAMP_DRAFT_MAX_PHOTO_CHARS,
  clearLampDraft,
  loadLampDraft,
  saveLampDraft,
} from '../lampDraft.js'

class MemoryStorage {
  map = new Map<string, string>()
  getItem(k: string) {
    return this.map.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.map.set(k, v)
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
}

const PHOTO = { name: 'me.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }

test('a draft survives the sign-in round trip with its photo', () => {
  const s = new MemoryStorage()
  assert.equal(saveLampDraft(s, { shapeId: 'cylinder', params: { diameterMm: 90 }, tone: { gamma: 1 }, transform: { zoom: 2 }, photo: PHOTO }, 1000), true)
  const d = loadLampDraft(s, 2000)
  assert.ok(d)
  assert.equal(d.shapeId, 'cylinder')
  assert.deepEqual(d.params, { diameterMm: 90 })
  assert.deepEqual(d.tone, { gamma: 1 })
  assert.deepEqual(d.transform, { zoom: 2 })
  assert.deepEqual(d.photo, PHOTO)
})

test('an old, damaged or unknown draft is ignored', () => {
  const s = new MemoryStorage()
  saveLampDraft(s, { shapeId: 'flat', params: {}, photo: null }, 1000)
  assert.equal(loadLampDraft(s, 1000 + LAMP_DRAFT_MAX_AGE_MS + 1), null, 'too old')
  s.setItem(LAMP_DRAFT_KEY, '{not json')
  assert.equal(loadLampDraft(s), null, 'damaged')
  s.setItem(LAMP_DRAFT_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), shapeId: 'teapot', params: {} }))
  assert.equal(loadLampDraft(s), null, 'unknown shape')
  s.setItem(LAMP_DRAFT_KEY, JSON.stringify({ v: 2, savedAt: Date.now(), shapeId: 'flat', params: {} }))
  assert.equal(loadLampDraft(s), null, 'unknown version')
})

test('only image data URLs are restored as a photo', () => {
  const s = new MemoryStorage()
  s.setItem(LAMP_DRAFT_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), shapeId: 'flat', params: {}, photo: { name: 'x', dataUrl: 'javascript:alert(1)' } }))
  assert.equal(loadLampDraft(s)?.photo, null)
})

test('an oversized photo is dropped rather than risking the browser quota; the settings are kept', () => {
  const s = new MemoryStorage()
  const huge = { name: 'big.jpg', dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(LAMP_DRAFT_MAX_PHOTO_CHARS) }
  assert.equal(saveLampDraft(s, { shapeId: 'arc', params: { widthMm: 120 }, photo: huge }), true)
  const d = loadLampDraft(s)
  assert.equal(d?.photo, null)
  assert.deepEqual(d?.params, { widthMm: 120 })
})

test('storage failures never throw', () => {
  const broken = {
    getItem() {
      throw new Error('blocked')
    },
    setItem() {
      throw new Error('quota')
    },
    removeItem() {
      throw new Error('blocked')
    },
  }
  assert.equal(saveLampDraft(broken, { shapeId: 'flat', params: {} }), false)
  assert.equal(loadLampDraft(broken), null)
  assert.doesNotThrow(() => clearLampDraft(broken))
  assert.equal(saveLampDraft(null, { shapeId: 'flat', params: {} }), false)
  assert.equal(saveLampDraft(new MemoryStorage(), { shapeId: 'nope', params: {} } as never), false)
})

test('clear removes the draft', () => {
  const s = new MemoryStorage()
  saveLampDraft(s, { shapeId: 'flat', params: {} })
  clearLampDraft(s)
  assert.equal(loadLampDraft(s), null)
})
