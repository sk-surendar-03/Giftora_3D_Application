import test from 'node:test'
import assert from 'node:assert/strict'
import { LAMP_DRAFT_PHOTO_MAX_BYTES, buildLampDraftData, dataUrlBytes, sanitizeLampDraft } from '../lampDraftData.js'
import { buildDraftList } from '../../customizerDraft/draftManager.js'

const SMALL = { name: 'me.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }
const bigUrl = (bytes: number) => 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((bytes * 4) / 3) + 4)

test('a draft keeps shape, settings, tone, transform and a small photo', () => {
  const d = buildLampDraftData({ shapeId: 'cylinder', params: { diameterMm: 90 }, tone: { gamma: 1 }, transform: { zoom: 2 }, photo: SMALL, title: 'Cylinder lamp' })
  const back = sanitizeLampDraft(JSON.parse(JSON.stringify(d)), ['cylinder'])
  assert.equal(back?.shapeId, 'cylinder')
  assert.deepEqual(back?.params, { diameterMm: 90 })
  assert.deepEqual(back?.tone, { gamma: 1 })
  assert.deepEqual(back?.transform, { zoom: 2 })
  assert.deepEqual(back?.photo, SMALL)
})

test('a photo over the size cap is left out, the rest is kept', () => {
  assert.ok(dataUrlBytes(bigUrl(LAMP_DRAFT_PHOTO_MAX_BYTES + 10_000)) > LAMP_DRAFT_PHOTO_MAX_BYTES)
  const d = buildLampDraftData({ shapeId: 'cylinder', params: { a: 1 }, photo: { name: 'x', dataUrl: bigUrl(LAMP_DRAFT_PHOTO_MAX_BYTES + 10_000) } })
  assert.equal(d.photo, null)
  assert.deepEqual(d.params, { a: 1 })
  const ok = buildLampDraftData({ shapeId: 'cylinder', photo: { name: 'x', dataUrl: bigUrl(LAMP_DRAFT_PHOTO_MAX_BYTES - 10_000) } })
  assert.ok(ok.photo)
})

test('a missing, odd or non-image photo gives a draft without one', () => {
  for (const photo of [undefined, null, 5, {}, { dataUrl: 'http://x/y.jpg' }, { dataUrl: 'data:text/html;base64,AAAA' }]) {
    assert.equal(buildLampDraftData({ shapeId: 'cylinder', photo }).photo, null)
    assert.equal(sanitizeLampDraft({ shapeId: 'cylinder', photo }, ['cylinder'])?.photo, null)
  }
})

test('a shape that is not launched falls back to the first launched one without its settings', () => {
  const back = sanitizeLampDraft({ shapeId: 'heart', params: { sizeMm: 5 }, tone: { gamma: 2 } }, ['cylinder'])
  assert.equal(back?.shapeId, 'cylinder')
  assert.deepEqual(back?.params, {})
  assert.deepEqual(back?.tone, { gamma: 2 })
})

test('damaged drafts are refused', () => {
  assert.equal(sanitizeLampDraft(null, ['cylinder']), null)
  assert.equal(sanitizeLampDraft('x', ['cylinder']), null)
  assert.equal(sanitizeLampDraft({ shapeId: 'cylinder' }, []), null)
  const back = sanitizeLampDraft({ shapeId: 'cylinder', params: [1], tone: 'x', transform: 3 }, ['cylinder'])
  assert.deepEqual(back?.params, {})
  assert.equal(back?.tone, null)
  assert.equal(back?.transform, null)
})

test('the Drafts menu lists the lamp with its title', () => {
  const list = buildDraftList((t) => (t === 'lamp' ? { data: { title: 'Cylinder lamp 100 x 130 mm' }, savedAt: 5 } : null))
  assert.equal(list.length, 1)
  assert.equal(list[0].url, '/lithophane-lamp')
  assert.equal(list[0].product, 'Lithophane Lamp')
  assert.equal(list[0].title, 'Cylinder lamp 100 x 130 mm')
})
