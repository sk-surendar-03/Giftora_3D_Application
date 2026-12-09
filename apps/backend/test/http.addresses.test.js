import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeDb, startHarness } from './support/httpHarness.js'

// Addresses over real HTTP: login required, validation, "exactly one default", and one customer can never touch another's.
const good = { fullName: ' Priya Rao ', phone: '9876500001', line1: '12 Lake Road', city: 'Salem', state: 'Tamil Nadu', postalCode: '636005', country: 'India' }

describe('addresses (HTTP)', () => {
  let fake, h, me, other
  before(async () => {
    fake = createFakeDb()
    h = await startHarness(fake)
  })
  after(() => h.stop())
  beforeEach(() => {
    fake.tables.user = []
    fake.tables.address = []
    me = h.makeUser({ name: 'Me' })
    other = h.makeUser({ name: 'Other' })
  })

  it('needs a login: no token, a made-up token and a deactivated account are all refused', async () => {
    assert.equal((await h.get('/api/v1/addresses')).status, 401)
    assert.equal((await h.get('/api/v1/addresses', { token: 'not.a.token' })).status, 401)
    const gone = h.makeUser({ isActive: false })
    assert.equal((await h.get('/api/v1/addresses', { token: gone.token })).status, 403)
  })

  it('creates an address, trims the text, and the first one becomes the default', async () => {
    const r = await h.post('/api/v1/addresses', { token: me.token, body: good })
    assert.equal(r.status, 201)
    assert.equal(r.json.address.fullName, 'Priya Rao')
    assert.equal(r.json.address.isDefault, true)
    assert.equal(r.json.address.userId, me.user.id)
  })

  it('keeps exactly one default when a new default is chosen', async () => {
    await h.post('/api/v1/addresses', { token: me.token, body: good })
    const second = await h.post('/api/v1/addresses', { token: me.token, body: { ...good, line1: '99 Hill St', isDefault: true } })
    assert.equal(second.json.address.isDefault, true)
    const list = (await h.get('/api/v1/addresses', { token: me.token })).json.addresses
    assert.equal(list.length, 2)
    assert.equal(list.filter((a) => a.isDefault).length, 1)
    assert.equal(list[0].line1, '99 Hill St') // the default is listed first
  })

  it('refuses bad input with a clear message', async () => {
    const cases = [
      [{ ...good, fullName: '' }, /Full name/],
      [{ ...good, phone: 'abc' }, /phone/i],
      [{ ...good, line1: undefined }, /line 1/i],
      [{ ...good, city: '  ' }, /City/],
      [{ ...good, state: '' }, /State/],
      [{ ...good, postalCode: '!!' }, /postal/i],
      [{ ...good, country: '' }, /Country/],
      [{ ...good, isDefault: 'yes' }, /boolean/],
      [{ ...good, fullName: 'x'.repeat(101) }, /Full name/],
    ]
    for (const [body, pattern] of cases) {
      const r = await h.post('/api/v1/addresses', { token: me.token, body })
      assert.equal(r.status, 400, JSON.stringify(body))
      assert.match(r.json.error, pattern)
    }
    assert.equal(fake.tables.address.length, 0, 'nothing is saved when the input is refused')
  })

  it('cannot be tricked into saving under someone else (extra fields are ignored)', async () => {
    const r = await h.post('/api/v1/addresses', { token: me.token, body: { ...good, userId: other.user.id, id: 'chosen-id', role: 'ADMIN' } })
    assert.equal(r.status, 201)
    assert.equal(r.json.address.userId, me.user.id)
    assert.notEqual(r.json.address.id, 'chosen-id')
  })

  it('lists only the caller\'s own addresses', async () => {
    await h.post('/api/v1/addresses', { token: me.token, body: good })
    await h.post('/api/v1/addresses', { token: other.token, body: { ...good, fullName: 'Someone Else' } })
    const mine = (await h.get('/api/v1/addresses', { token: me.token })).json.addresses
    assert.deepEqual(mine.map((a) => a.fullName), ['Priya Rao'])
  })

  it('updates part of an address, and refuses someone else\'s with 404 (no hint that it exists)', async () => {
    const created = (await h.post('/api/v1/addresses', { token: me.token, body: good })).json.address
    const ok = await h.patch(`/api/v1/addresses/${created.id}`, { token: me.token, body: { city: 'Chennai' } })
    assert.equal(ok.status, 200)
    assert.equal(ok.json.address.city, 'Chennai')
    assert.equal(ok.json.address.line1, '12 Lake Road') // untouched
    const theirs = await h.patch(`/api/v1/addresses/${created.id}`, { token: other.token, body: { city: 'Hacked' } })
    assert.equal(theirs.status, 404)
    assert.equal(fake.tables.address[0].city, 'Chennai')
    assert.equal((await h.patch('/api/v1/addresses/nope', { token: me.token, body: { city: 'X' } })).status, 404)
    assert.equal((await h.patch(`/api/v1/addresses/${created.id}`, { token: me.token, body: { phone: 'bad!' } })).status, 400)
  })

  it('deletes an address; someone else cannot; deleting the default promotes the next one', async () => {
    const a = (await h.post('/api/v1/addresses', { token: me.token, body: good })).json.address
    const b = (await h.post('/api/v1/addresses', { token: me.token, body: { ...good, line1: 'Second St' } })).json.address
    assert.equal((await h.del(`/api/v1/addresses/${a.id}`, { token: other.token })).status, 404)
    assert.equal(fake.tables.address.length, 2)
    assert.equal((await h.del(`/api/v1/addresses/${a.id}`, { token: me.token })).status, 204)
    const left = (await h.get('/api/v1/addresses', { token: me.token })).json.addresses
    assert.deepEqual(left.map((x) => [x.id, x.isDefault]), [[b.id, true]])
    assert.equal((await h.del(`/api/v1/addresses/${a.id}`, { token: me.token })).status, 404) // already gone
  })
})
