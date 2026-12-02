import test from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../src/config/db.js'
import {
  validSubscription,
  saveSubscription,
  removeSubscription,
  countSubscriptions,
  notifyAdmins,
  notifyNewOrder,
  setPushSender,
  isPushConfigured,
} from '../src/modules/push/pushService.js'

// An in-memory stand-in for the `settings` table (the subscriptions are stored there).
function useFakeSettings() {
  const rows = new Map()
  const fake = {
    findUnique: async ({ where }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null),
    upsert: async ({ where, create, update }) => {
      rows.set(where.key, rows.has(where.key) ? update.value : create.value)
    },
  }
  const original = Object.getOwnPropertyDescriptor(prisma, 'setting')
  Object.defineProperty(prisma, 'setting', { value: fake, configurable: true, writable: true })
  return () => {
    if (original) Object.defineProperty(prisma, 'setting', original)
    else delete prisma.setting
  }
}

const sub = (n) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: `p${n}`, auth: `a${n}` } })

test('only a real https push subscription is accepted', () => {
  assert.equal(validSubscription(sub(1)), true)
  assert.equal(validSubscription({ ...sub(1), endpoint: 'http://push.example.com/x' }), false)
  assert.equal(validSubscription({ endpoint: 'https://x', keys: { p256dh: 'a' } }), false)
  assert.equal(validSubscription(null), false)
})

test('without VAPID keys push is off and sending is a harmless no-op', async () => {
  const keep = { pub: process.env.VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY }
  delete process.env.VAPID_PUBLIC_KEY
  delete process.env.VAPID_PRIVATE_KEY
  assert.equal(isPushConfigured(), false)
  const result = await notifyAdmins({ title: 't', body: 'b' })
  assert.equal(result.sent, 0)
  Object.assign(process.env, { VAPID_PUBLIC_KEY: keep.pub ?? '', VAPID_PRIVATE_KEY: keep.priv ?? '' })
  if (!keep.pub) delete process.env.VAPID_PUBLIC_KEY
  if (!keep.priv) delete process.env.VAPID_PRIVATE_KEY
})

test('a device is saved once, a new order reaches every device, dead devices are forgotten', async () => {
  const restore = useFakeSettings()
  const calls = []
  setPushSender(async (subscription, payload) => {
    calls.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) })
    if (subscription.endpoint.endsWith('/dead')) throw Object.assign(new Error('gone'), { statusCode: 410 })
  })
  const { generateVAPIDKeys } = (await import('web-push')).default
  const keys = generateVAPIDKeys()
  process.env.VAPID_PUBLIC_KEY = keys.publicKey
  process.env.VAPID_PRIVATE_KEY = keys.privateKey
  try {
    assert.equal(await saveSubscription(sub(1), { userId: 'u1' }), true)
    assert.equal(await saveSubscription(sub(1), { userId: 'u1' }), true) // same phone again: still one device
    assert.equal(await saveSubscription({ ...sub(2), endpoint: 'https://push.example.com/send/dead' }, { userId: 'u1' }), true)
    assert.equal(await saveSubscription({ endpoint: 'nope' }), false)
    assert.equal(await countSubscriptions(), 2)

    const result = await notifyNewOrder({ id: 'o1', orderNumber: 'JAS-1001', totalCents: 123400, items: [{}, {}], user: { name: 'Asha' } })
    assert.equal(result.sent, 1)
    assert.equal(result.removed, 1)
    const delivered = calls.find((c) => c.endpoint.endsWith('/1'))
    assert.equal(delivered.payload.title, 'New order JAS-1001')
    assert.match(delivered.payload.body, /Asha placed an order · ₹1234 · 2 items/)
    assert.equal(delivered.payload.url, '/orders/o1')
    assert.equal(delivered.payload.tag, 'order-o1')

    assert.equal(await countSubscriptions(), 1) // the dead device was dropped
    assert.equal(await removeSubscription(sub(1).endpoint), true)
    assert.equal(await countSubscriptions(), 0)
  } finally {
    delete process.env.VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    restore()
  }
})
