import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanupAbandonedLithophaneDesigns, storageKeysOf } from '../src/modules/lithophaneDesigner/lithophaneCleanup.js'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-10T00:00:00Z')

function design(id, ageDays, extra = {}) {
  return {
    id,
    userId: 'u1',
    createdAt: new Date(NOW.getTime() - ageDays * DAY),
    stlKey: `photo-lamp-designs/u1/${id}/panel_x.stl`,
    baseStlKey: `photo-lamp-designs/u1/${id}/base_x.stl`,
    previewKey: `photo-lamp-designs/u1/${id}/preview.png`,
    stlSizeBytes: 10_000_000,
    baseStlSizeBytes: 100_000,
    previewSizeBytes: 50_000,
    designConfig: { capStl: { sha256: 'abc123', sizeBytes: 20_000 } },
    photoKeys: [],
    cartItems: [],
    orderItems: [],
    ...extra,
  }
}

// An in-memory stand-in: honours the same filter the real query uses (old enough, in no cart, on no order)
function fakes(rows) {
  const deleted = []
  const removedRows = []
  const db = {
    lithophaneDesign: {
      findMany: async ({ where, take }) =>
        rows
          .filter((d) => d.createdAt < where.createdAt.lt && d.cartItems.length === 0 && d.orderItems.length === 0)
          .slice(0, take),
      delete: async ({ where }) => {
        removedRows.push(where.id)
      },
    },
  }
  const storage = { delete: async (key) => deleted.push(key) }
  return { db, storage, deleted, removedRows }
}

test('only old designs that are in no cart and on no order are removed, with all their files', async () => {
  const rows = [
    design('old-abandoned', 30),
    design('young', 1),
    design('old-in-cart', 30, { cartItems: [{ id: 'c1' }] }),
    design('old-ordered', 30, { orderItems: [{ id: 'o1' }] }),
  ]
  const f = fakes(rows)
  const r = await cleanupAbandonedLithophaneDesigns({ olderThanDays: 14, now: NOW, db: f.db, storage: f.storage })
  assert.deepEqual(f.removedRows, ['old-abandoned'])
  assert.equal(r.deleted, 1)
  assert.equal(r.files, 4, 'panel, base, preview and the lid / frame file')
  assert.ok(f.deleted.includes('photo-lamp-designs/u1/old-abandoned/cap_abc123.stl'))
  assert.equal(r.bytes, 10_170_000)
})

test('a dry run only counts: nothing is deleted', async () => {
  const f = fakes([design('a', 30), design('b', 40)])
  const r = await cleanupAbandonedLithophaneDesigns({ olderThanDays: 14, dryRun: true, now: NOW, db: f.db, storage: f.storage })
  assert.equal(r.found, 2)
  assert.equal(r.files, 8)
  assert.equal(f.deleted.length, 0)
  assert.equal(f.removedRows.length, 0)
})

test('it refuses to touch designs younger than the minimum', async () => {
  const f = fakes([design('a', 30)])
  await assert.rejects(cleanupAbandonedLithophaneDesigns({ olderThanDays: 1, now: NOW, db: f.db, storage: f.storage }), /Refusing/)
  await assert.rejects(cleanupAbandonedLithophaneDesigns({ olderThanDays: undefined, now: NOW, db: f.db, storage: f.storage }), /Refusing/)
  assert.equal(f.removedRows.length, 0)
})

test('a design that cannot be removed is kept and the rest carry on', async () => {
  const f = fakes([design('a', 30), design('b', 30)])
  const original = f.db.lithophaneDesign.delete
  f.db.lithophaneDesign.delete = async (args) => {
    if (args.where.id === 'a') throw new Error('protected')
    return original(args)
  }
  const quiet = console.error
  console.error = () => {}
  try {
    const r = await cleanupAbandonedLithophaneDesigns({ olderThanDays: 14, now: NOW, db: f.db, storage: f.storage })
    assert.equal(r.failed, 1)
    assert.equal(r.deleted, 1)
    assert.deepEqual(f.removedRows, ['b'])
  } finally {
    console.error = quiet
  }
})

test('the files of an old photo lamp (uploaded photos) are removed too', () => {
  const keys = storageKeysOf(design('x', 30, { photoKeys: [{ photoKey: 'photo-lamp-photos/u1/p1.jpg' }, { photoKey: 'photo-lamp-photos/u1/p2.jpg' }] }))
  assert.ok(keys.includes('photo-lamp-photos/u1/p1.jpg') && keys.includes('photo-lamp-photos/u1/p2.jpg'))
})
