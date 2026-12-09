import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeDb, startHarness } from './support/httpHarness.js'

const form = { name: ' Asha Menon ', email: 'Asha@Example.COM', phone: '9876500001', subject: ' Bulk order ', message: ' Hello, I need 50 keychains. ' }
const post = (h, body, headers) => h.post('/api/v1/contact', { body, headers })

describe('contact form and admin inquiries (HTTP)', () => {
  let fake, h
  before(async () => {
    fake = createFakeDb()
    h = await startHarness(fake)
  })
  after(() => h.stop())
  beforeEach(() => {
    for (const t of ['user', 'contactInquiry', 'authRateLimit']) fake.tables[t] = []
  })

  it('saves a good message, cleaned up, and says thank you', async () => {
    const r = await post(h, form)
    assert.equal(r.status, 201)
    assert.equal(r.json.ok, true)
    assert.match(r.json.message, /received/i)
    const saved = fake.tables.contactInquiry[0]
    assert.deepEqual([saved.name, saved.email, saved.subject, saved.message, saved.status], ['Asha Menon', 'asha@example.com', 'Bulk order', 'Hello, I need 50 keychains.', 'NEW'])
  })

  it('refuses each bad field and saves nothing', async () => {
    const cases = [
      [{ ...form, name: '' }, /name/i],
      [{ ...form, email: 'not-an-email' }, /email/i],
      [{ ...form, phone: 'abc' }, /phone/i],
      [{ ...form, phone: undefined }, /phone/i],
      [{ ...form, subject: '' }, /subject/i],
      [{ ...form, message: '' }, /message/i],
      [{ ...form, message: 'x'.repeat(5001) }, /message/i],
      [{ ...form, name: { first: 'x' } }, /name/i],
    ]
    let n = 0
    for (const [body, pattern] of cases) {
      const r = await post(h, body, { 'X-Forwarded-For': `192.0.2.${++n}` })
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80))
      assert.match(r.json.error, pattern)
    }
    assert.equal(fake.tables.contactInquiry.length, 0)
  })

  it('handles broken JSON and an empty body without crashing', async () => {
    const broken = await h.request('POST', '/api/v1/contact', { raw: '{"name": "x", ' })
    assert.equal(broken.status, 400)
    assert.equal((await post(h, undefined)).status, 400)
  })

  it('limits one visitor to 5 messages in 15 minutes, then answers 429 with a Retry-After', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await post(h, form, { 'X-Forwarded-For': '198.51.100.7' })).status, 201, `message ${i + 1}`)
    const sixth = await post(h, form, { 'X-Forwarded-For': '198.51.100.7' })
    assert.equal(sixth.status, 429)
    assert.match(sixth.json.error, /wait/i)
    assert.ok(Number(sixth.headers.get('retry-after')) > 0)
    assert.equal(fake.tables.contactInquiry.length, 5, 'the blocked message is not saved')
  })

  it('counts each visitor separately: the real address behind the proxy is used, not the proxy\'s', async () => {
    for (let i = 0; i < 5; i++) await post(h, form, { 'X-Forwarded-For': '198.51.100.7' })
    assert.equal((await post(h, form, { 'X-Forwarded-For': '198.51.100.7' })).status, 429)
    // a different visitor is not affected by the first one's limit
    assert.equal((await post(h, form, { 'X-Forwarded-For': '203.0.113.50' })).status, 201)
    const keys = fake.tables.authRateLimit.map((r) => r.key).sort()
    assert.deepEqual(keys, ['contact_ip:198.51.100.7', 'contact_ip:203.0.113.50'])
  })

  describe('the admin inbox', () => {
    let admin, customer
    beforeEach(() => {
      admin = h.makeUser({ role: 'ADMIN' })
      customer = h.makeUser({ role: 'CUSTOMER' })
      fake.add('contactInquiry', { name: 'A One', email: 'a@x.com', phone: '9000000001', subject: 'Order help', message: 'm1', status: 'NEW' })
      fake.add('contactInquiry', { name: 'B Two', email: 'b@x.com', phone: '9000000002', subject: 'Pricing', message: 'm2', status: 'RESOLVED' })
    })

    it('is for admins only', async () => {
      for (const [method, path] of [['GET', '/api/v1/admin/inquiries'], ['GET', '/api/v1/admin/inquiries/count'], ['GET', '/api/v1/admin/inquiries/x'], ['PATCH', '/api/v1/admin/inquiries/x']]) {
        assert.equal((await h.request(method, path, { body: method === 'PATCH' ? { status: 'RESOLVED' } : undefined })).status, 401, `${method} ${path} anonymous`)
        assert.equal((await h.request(method, path, { token: customer.token, body: method === 'PATCH' ? { status: 'RESOLVED' } : undefined })).status, 403, `${method} ${path} customer`)
      }
    })

    it('lists, filters, searches and counts', async () => {
      const all = (await h.get('/api/v1/admin/inquiries', { token: admin.token })).json
      assert.equal(all.inquiries.length, 2)
      assert.equal(all.meta.total, 2)
      assert.equal((await h.get('/api/v1/admin/inquiries?status=NEW', { token: admin.token })).json.inquiries.length, 1)
      assert.equal((await h.get('/api/v1/admin/inquiries?search=pricing', { token: admin.token })).json.inquiries[0].name, 'B Two')
      assert.equal((await h.get('/api/v1/admin/inquiries/count', { token: admin.token })).json.count, 1)
    })

    it('changes a status, refuses an unknown status, and says 404 for an unknown inquiry', async () => {
      const id = fake.tables.contactInquiry[0].id
      const ok = await h.patch(`/api/v1/admin/inquiries/${id}`, { token: admin.token, body: { status: 'IN_PROGRESS' } })
      assert.equal(ok.json.inquiry.status, 'IN_PROGRESS')
      assert.equal((await h.get('/api/v1/admin/inquiries/count', { token: admin.token })).json.count, 0)
      assert.equal((await h.patch(`/api/v1/admin/inquiries/${id}`, { token: admin.token, body: { status: 'DELETED' } })).status, 400)
      assert.equal((await h.patch('/api/v1/admin/inquiries/nope', { token: admin.token, body: { status: 'RESOLVED' } })).status, 404)
      assert.equal((await h.get('/api/v1/admin/inquiries/nope', { token: admin.token })).status, 404)
    })
  })
})
