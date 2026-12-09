import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeDb, startHarness } from './support/httpHarness.js'

describe('categories (HTTP)', () => {
  let fake, h, admin, customer
  before(async () => {
    fake = createFakeDb()
    fake.configure('category', { uniqueFields: ['slug'] })
    // like the real database: a category that still has products cannot be deleted
    fake.configure('category', {
      uniqueFields: ['slug'],
      beforeDelete: (row, tables) => {
        if ((tables.product ?? []).some((p) => p.categoryId === row.id)) throw Object.assign(new Error('FK'), { code: 'P2003' })
      },
    })
    h = await startHarness(fake)
  })
  after(() => h.stop())
  beforeEach(() => {
    for (const t of ['user', 'category', 'product']) fake.tables[t] = []
    admin = h.makeUser({ role: 'ADMIN' })
    customer = h.makeUser()
  })

  it('anyone can read the list, sorted by name', async () => {
    fake.add('category', { name: 'Statues', slug: 'statues' })
    fake.add('category', { name: 'Keychains', slug: 'keychains' })
    const r = await h.get('/api/v1/categories')
    assert.equal(r.status, 200)
    assert.deepEqual(r.json.categories.map((c) => c.name), ['Keychains', 'Statues'])
  })

  it('only an admin can create, change or delete', async () => {
    const body = { slug: 'gifts', name: 'Gifts' }
    assert.equal((await h.post('/api/v1/categories', { body })).status, 401)
    assert.equal((await h.post('/api/v1/categories', { token: customer.token, body })).status, 403)
    const made = await h.post('/api/v1/categories', { token: admin.token, body })
    assert.equal(made.status, 201)
    const id = made.json.category.id
    assert.equal((await h.patch(`/api/v1/categories/${id}`, { token: customer.token, body: { name: 'X' } })).status, 403)
    assert.equal((await h.del(`/api/v1/categories/${id}`, { token: customer.token })).status, 403)
    assert.equal(fake.tables.category.length, 1)
  })

  it('checks the slug and name, and refuses a duplicate slug (409)', async () => {
    for (const bad of [{ slug: 'Has Space', name: 'X' }, { slug: 'UPPER', name: 'X' }, { slug: '', name: 'X' }, { slug: 'ok-slug', name: '' }, { slug: '-bad-', name: 'X' }, { name: 'No slug' }]) {
      assert.equal((await h.post('/api/v1/categories', { token: admin.token, body: bad })).status, 400, JSON.stringify(bad))
    }
    assert.equal((await h.post('/api/v1/categories', { token: admin.token, body: { slug: 'gifts', name: 'Gifts' } })).status, 201)
    const dup = await h.post('/api/v1/categories', { token: admin.token, body: { slug: 'gifts', name: 'Other' } })
    assert.equal(dup.status, 409)
    assert.match(dup.json.error, /already exists/)
  })

  it('updates, reports a missing category as 404, and will not delete one that still has products', async () => {
    const cat = fake.add('category', { name: 'Gifts', slug: 'gifts' })
    const up = await h.patch(`/api/v1/categories/${cat.id}`, { token: admin.token, body: { name: '  Gift Sets ' } })
    assert.equal(up.json.category.name, 'Gift Sets')
    assert.equal((await h.patch('/api/v1/categories/nope', { token: admin.token, body: { name: 'X' } })).status, 404)
    assert.equal((await h.del('/api/v1/categories/nope', { token: admin.token })).status, 404)
    fake.add('product', { name: 'Mug', categoryId: cat.id })
    const blocked = await h.del(`/api/v1/categories/${cat.id}`, { token: admin.token })
    assert.equal(blocked.status, 409)
    assert.match(blocked.json.error, /products/)
    fake.tables.product = []
    assert.equal((await h.del(`/api/v1/categories/${cat.id}`, { token: admin.token })).status, 204)
  })
})

describe('customers, admin side (HTTP)', () => {
  let fake, h, admin, customer
  before(async () => {
    fake = createFakeDb()
    h = await startHarness(fake)
  })
  after(() => h.stop())
  beforeEach(() => {
    for (const t of ['user', 'address', 'order']) fake.tables[t] = []
    admin = h.makeUser({ role: 'ADMIN', name: 'Boss', email: 'boss@x.com' })
    customer = h.makeUser({ name: 'Priya Rao', email: 'priya@x.com', phone: '9000000001' })
    fake.add('order', { userId: customer.user.id, orderNumber: 'GFT-1', status: 'PAID', totalCents: 50000 })
    fake.add('order', { userId: customer.user.id, orderNumber: 'GFT-2', status: 'DELIVERED', totalCents: 25000 })
    fake.add('address', { userId: customer.user.id, isDefault: true, phone: '9000000001', line1: 'L1' })
  })

  it('is for admins only', async () => {
    for (const [m, p] of [['GET', '/api/v1/admin/customers'], ['GET', `/api/v1/admin/customers/${customer.user.id}`], ['PATCH', `/api/v1/admin/customers/${customer.user.id}/status`]]) {
      assert.equal((await h.request(m, p, { body: m === 'PATCH' ? { isActive: false } : undefined })).status, 401, `${m} anonymous`)
      assert.equal((await h.request(m, p, { token: customer.token, body: m === 'PATCH' ? { isActive: false } : undefined })).status, 403, `${m} as a customer`)
    }
  })

  it('lists customers only (not admins) with their order totals, and never shows a password hash', async () => {
    const r = await h.get('/api/v1/admin/customers', { token: admin.token })
    assert.equal(r.status, 200)
    assert.deepEqual(r.json.customers.map((c) => c.email), ['priya@x.com'])
    assert.equal(r.json.customers[0].orderCount, 2)
    assert.equal(r.json.customers[0].totalOrderValueCents, 75000)
    assert.ok(!/passwordHash|"x"/.test(r.text), 'no password hash in the answer')
    assert.equal(r.json.meta.total, 1)
  })

  it('searches by name or email', async () => {
    assert.equal((await h.get('/api/v1/admin/customers?search=priya', { token: admin.token })).json.customers.length, 1)
    assert.equal((await h.get('/api/v1/admin/customers?search=nobody', { token: admin.token })).json.customers.length, 0)
  })

  it('shows one customer with addresses and orders, and 404 for an admin or unknown id', async () => {
    const r = await h.get(`/api/v1/admin/customers/${customer.user.id}`, { token: admin.token })
    assert.equal(r.status, 200)
    const c = r.json.customer ?? r.json
    assert.equal(c.orders.length, 2)
    assert.equal(c.addresses.length, 1)
    assert.ok(!('passwordHash' in c))
    assert.equal((await h.get(`/api/v1/admin/customers/${admin.user.id}`, { token: admin.token })).status, 404)
    assert.equal((await h.get('/api/v1/admin/customers/nope', { token: admin.token })).status, 404)
  })

  it('deactivating a customer locks them out at once, and reactivating lets them back in', async () => {
    assert.equal((await h.get('/api/v1/addresses', { token: customer.token })).status, 200)
    const off = await h.patch(`/api/v1/admin/customers/${customer.user.id}/status`, { token: admin.token, body: { isActive: false } })
    assert.equal(off.status, 200)
    assert.equal(off.json.isActive ?? off.json.customer?.isActive ?? false, false)
    assert.equal((await h.get('/api/v1/addresses', { token: customer.token })).status, 403, 'the customer\'s existing login stops working')
    await h.patch(`/api/v1/admin/customers/${customer.user.id}/status`, { token: admin.token, body: { isActive: true } })
    assert.equal((await h.get('/api/v1/addresses', { token: customer.token })).status, 200)
  })

  it('refuses to deactivate an admin, a missing customer, or a non-true/false value', async () => {
    assert.equal((await h.patch(`/api/v1/admin/customers/${admin.user.id}/status`, { token: admin.token, body: { isActive: false } })).status, 403)
    assert.equal((await h.patch('/api/v1/admin/customers/nope/status', { token: admin.token, body: { isActive: false } })).status, 404)
    assert.equal((await h.patch(`/api/v1/admin/customers/${customer.user.id}/status`, { token: admin.token, body: { isActive: 'maybe' } })).status, 400)
  })
})
