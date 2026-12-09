import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeDb, startHarness } from './support/httpHarness.js'

describe('wishlist (HTTP)', () => {
  let fake, h, me, other, mug, keychain
  before(async () => {
    fake = createFakeDb()
    h = await startHarness(fake)
  })
  after(() => h.stop())
  beforeEach(() => {
    for (const t of ['user', 'product', 'category', 'wishlistItem']) fake.tables[t] = []
    const cat = fake.add('category', { name: 'Gifts', slug: 'gifts' })
    mug = fake.add('product', { name: '3D Mug', slug: 'mug', categoryId: cat.id })
    keychain = fake.add('product', { name: 'Keychain', slug: 'keychain', categoryId: cat.id })
    me = h.makeUser()
    other = h.makeUser()
  })

  it('needs a login', async () => {
    assert.equal((await h.get('/api/v1/wishlist')).status, 401)
    assert.equal((await h.post('/api/v1/wishlist', { body: { productId: mug.id } })).status, 401)
    assert.equal((await h.del(`/api/v1/wishlist/${mug.id}`)).status, 401)
  })

  it('starts empty, then lists what was saved with the product details', async () => {
    assert.deepEqual((await h.get('/api/v1/wishlist', { token: me.token })).json, { items: [], productIds: [] })
    const added = await h.post('/api/v1/wishlist', { token: me.token, body: { productId: mug.id } })
    assert.equal(added.status, 201)
    const list = (await h.get('/api/v1/wishlist', { token: me.token })).json
    assert.deepEqual(list.productIds, [mug.id])
    assert.equal(list.items[0].product.name, '3D Mug')
    assert.equal(list.items[0].product.category.name, 'Gifts')
  })

  it('adding the same product twice keeps one entry (double taps are harmless)', async () => {
    await h.post('/api/v1/wishlist', { token: me.token, body: { productId: mug.id } })
    const again = await h.post('/api/v1/wishlist', { token: me.token, body: { productId: mug.id } })
    assert.equal(again.status, 201)
    assert.equal(fake.tables.wishlistItem.length, 1)
  })

  it('refuses a missing, wrong-type or unknown product', async () => {
    assert.equal((await h.post('/api/v1/wishlist', { token: me.token, body: {} })).status, 400)
    assert.equal((await h.post('/api/v1/wishlist', { token: me.token, body: { productId: 123 } })).status, 400)
    assert.equal((await h.post('/api/v1/wishlist', { token: me.token, body: { productId: { $ne: 1 } } })).status, 400)
    const unknown = await h.post('/api/v1/wishlist', { token: me.token, body: { productId: 'no-such-product' } })
    assert.equal(unknown.status, 404)
    assert.equal(fake.tables.wishlistItem.length, 0)
  })

  it('each customer has their own list, and removing one product leaves the rest', async () => {
    await h.post('/api/v1/wishlist', { token: me.token, body: { productId: mug.id } })
    await h.post('/api/v1/wishlist', { token: me.token, body: { productId: keychain.id } })
    await h.post('/api/v1/wishlist', { token: other.token, body: { productId: mug.id } })
    assert.equal((await h.get('/api/v1/wishlist', { token: other.token })).json.productIds.length, 1)
    const removed = await h.del(`/api/v1/wishlist/${mug.id}`, { token: me.token })
    assert.equal(removed.status, 200)
    assert.deepEqual((await h.get('/api/v1/wishlist', { token: me.token })).json.productIds, [keychain.id])
    assert.deepEqual((await h.get('/api/v1/wishlist', { token: other.token })).json.productIds, [mug.id]) // theirs is untouched
    assert.equal((await h.del(`/api/v1/wishlist/${mug.id}`, { token: me.token })).status, 200) // removing again is harmless
  })
})
