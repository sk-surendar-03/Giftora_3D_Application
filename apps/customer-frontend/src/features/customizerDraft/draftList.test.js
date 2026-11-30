import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDraftList } from './draftManager.js'

const recs = {
  keychain: { data: { text: 'Asha' }, savedAt: 100 },
  nameplate: { data: { lines: [{ text: 'DR. RAO' }] }, savedAt: 300 },
  qrstand: { data: { name: 'Cafe QR' }, savedAt: 200 },
  photolamp: null,
}

test('lists existing drafts newest first with product titles', () => {
  const list = buildDraftList((t) => recs[t])
  assert.deepEqual(list.map((d) => d.productType), ['nameplate', 'qrstand', 'keychain'])
  assert.equal(list[0].title, 'DR. RAO')
  assert.equal(list[0].url, '/customise/nameplate')
})

test('caps at max and survives odd data', () => {
  const list = buildDraftList((t) => ({ data: { lines: 5, name: {} }, savedAt: t.length }), 2)
  assert.equal(list.length, 2)
  assert.equal(list[0].title, '')
})

test('empty when nothing saved', () => {
  assert.deepEqual(buildDraftList(() => null), [])
})
