import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeDb, startHarness } from './support/httpHarness.js'

describe('server-wide protections (HTTP)', () => {
  let fake, h
  before(async () => {
    fake = createFakeDb()
    h = await startHarness(fake)
  })
  after(() => h.stop())

  it('sends the standard protective headers and does not announce Express', async () => {
    const r = await h.get('/api/v1/health')
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(r.headers.get('x-frame-options'), 'DENY')
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer')
    assert.match(r.headers.get('strict-transport-security') ?? '', /max-age=\d+/)
    assert.equal(r.headers.get('x-powered-by'), null)
  })

  it('also protects error answers (a 404 and a 401 carry the headers too)', async () => {
    for (const path of ['/api/v1/nothing-here', '/api/v1/cart']) {
      const r = await h.get(path)
      assert.ok([401, 404].includes(r.status))
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path)
    }
  })

  it('answers an unknown address with a clean JSON 404', async () => {
    const r = await h.get('/api/v1/this/does/not/exist')
    assert.equal(r.status, 404)
    assert.match(r.headers.get('content-type'), /json/)
    assert.deepEqual(r.json, { error: 'Not found' })
  })

  it('refuses a forged "alg: none" admin token', async () => {
    const forged = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.' + Buffer.from(JSON.stringify({ sub: 'x', role: 'ADMIN' })).toString('base64url') + '.'
    for (const path of ['/api/v1/admin/orders', '/api/v1/admin/customers', '/api/v1/admin/wallet/settings', '/api/v1/admin/referrals']) {
      assert.equal((await h.get(path, { token: forged })).status, 401, path)
    }
  })

  it('does not leak internal details when something unexpected breaks (a generic 500)', async () => {
    fake.db.category.findMany = async () => { throw new Error('secret table name users_v2 exploded') }
    const quiet = console.error
    console.error = () => {}
    try {
      const r = await h.get('/api/v1/categories')
      assert.equal(r.status, 500)
      assert.deepEqual(r.json, { error: 'Internal server error' })
      assert.ok(!r.text.includes('exploded'))
    } finally {
      console.error = quiet
    }
  })
})
