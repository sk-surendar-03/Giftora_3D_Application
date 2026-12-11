import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { prisma } from '../src/config/db.js'
import { verifyPaymentSignature, verifyWebhookSignature, createRazorpayClient, describeRazorpayError } from '../src/modules/payments/razorpayClient.js'
import {
  paymentGateway,
  expiryMinutes,
  amountDueCents,
  startPaymentForOrder,
  getPaymentForOrder,
  verifyAndConfirm,
  handleRazorpayWebhook,
  refundOrderPayment,
  onOrderCancelledOrRefunded,
  expireUnpaidOrders,
  getRefundsForOrder,
  _setPaymentDeps,
} from '../src/modules/payments/paymentService.js'

const SECRET = 'test_key_secret'
const WEBHOOK = 'test_webhook_secret'
const sign = (secret, data) => createHmac('sha256', secret).update(data).digest('hex')

// ───────── pure rules ─────────

test('payment and webhook signatures: only the right secret and data pass', () => {
  const good = sign(SECRET, 'order_A|pay_B')
  assert.equal(verifyPaymentSignature({ orderId: 'order_A', paymentId: 'pay_B', signature: good, keySecret: SECRET }), true)
  assert.equal(verifyPaymentSignature({ orderId: 'order_A', paymentId: 'pay_X', signature: good, keySecret: SECRET }), false)
  assert.equal(verifyPaymentSignature({ orderId: 'order_A', paymentId: 'pay_B', signature: good, keySecret: 'other' }), false)
  assert.equal(verifyPaymentSignature({ orderId: 'order_A', paymentId: 'pay_B', signature: '', keySecret: SECRET }), false)
  const body = Buffer.from('{"event":"payment.captured"}')
  assert.equal(verifyWebhookSignature(body, sign(WEBHOOK, body), WEBHOOK), true)
  assert.equal(verifyWebhookSignature(Buffer.from('{"event":"tampered"}'), sign(WEBHOOK, body), WEBHOOK), false)
  assert.equal(verifyWebhookSignature(body, undefined, WEBHOOK), false)
})

test('the gateway stays manual unless it is switched on and has its keys', () => {
  assert.equal(paymentGateway({}), 'manual')
  assert.equal(paymentGateway({ PAYMENT_GATEWAY: 'razorpay' }), 'manual') // no keys
  assert.equal(paymentGateway({ PAYMENT_GATEWAY: 'razorpay', RAZORPAY_KEY_ID: 'k' }), 'manual')
  assert.equal(paymentGateway({ PAYMENT_GATEWAY: 'manual', RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's' }), 'manual')
  assert.equal(paymentGateway({ PAYMENT_GATEWAY: 'Razorpay', RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's' }), 'razorpay')
  assert.equal(expiryMinutes({}), 30)
  assert.equal(expiryMinutes({ PAYMENT_EXPIRY_MINUTES: '45' }), 45)
  assert.equal(expiryMinutes({ PAYMENT_EXPIRY_MINUTES: '1' }), 30) // too short: ignored
})

test('the amount due is the order total minus wallet money', () => {
  assert.equal(amountDueCents({ totalCents: 55000, walletCents: 5000 }), 50000)
  assert.equal(amountDueCents({ totalCents: 55000 }), 55000)
  assert.equal(amountDueCents({ totalCents: 1000, walletCents: 5000 }), 0)
})

test('the Razorpay client sends the right requests and reports errors', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, auth: init.headers.Authorization })
    return url.endsWith('/orders') ? { ok: true, text: async () => '{"id":"order_1"}' } : { ok: false, status: 400, text: async () => '{"error":{"description":"bad","code":"BAD_REQUEST_ERROR"}}' }
  }
  const client = createRazorpayClient({ keyId: 'key', keySecret: 'sec', fetchImpl })
  assert.deepEqual(await client.createOrder({ amountCents: 50000, receipt: 'GFT-1', notes: { a: 1 } }), { id: 'order_1' })
  assert.equal(calls[0].url, 'https://api.razorpay.com/v1/orders')
  assert.deepEqual(calls[0].body, { amount: 50000, currency: 'INR', receipt: 'GFT-1', notes: { a: 1 } })
  assert.equal(calls[0].auth, `Basic ${Buffer.from('key:sec').toString('base64')}`)
  await assert.rejects(client.refundPayment('pay_1', { amountCents: 100 }), (e) => e.message === 'bad' && e.status === 400)
})

// ───────── in-memory stand-ins ─────────

function makeWorld() {
  const orders = new Map()
  const payments = []
  let n = 0
  const matches = (row, where = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('in' in v) return v.in.includes(row[k])
        if ('lt' in v) return row[k] < v.lt
      }
      return row[k] === v
    })
  const db = {
    order: {
      findUnique: async ({ where }) => orders.get(where.id) ?? null,
      updateMany: async ({ where, data }) => {
        const o = orders.get(where.id)
        if (!o || !matches(o, where)) return { count: 0 }
        Object.assign(o, data)
        return { count: 1 }
      },
    },
    payment: {
      findUnique: async ({ where }) => payments.find((p) => matches(p, where)) ?? null,
      findFirst: async ({ where }) => payments.find((p) => matches(p, where)) ?? null,
      findMany: async ({ where, take }) => payments.filter((p) => matches(p, where)).slice(0, take ?? 100),
      create: async ({ data }) => {
        const row = { id: `pay${++n}`, providerRef: null, method: null, paidAt: null, refundedCents: 0, failureReason: null, gatewayOrderId: null, status: 'PENDING', createdAt: new Date(), ...data }
        payments.push(row)
        return row
      },
      update: async ({ where, data }) => Object.assign(payments.find((p) => matches(p, where)), data),
      updateMany: async ({ where, data }) => {
        const rows = payments.filter((p) => matches(p, where))
        rows.forEach((r) => Object.assign(r, data))
        return { count: rows.length }
      },
    },
  }
  return { db, orders, payments }
}

function fakeClient(over = {}) {
  const calls = { createOrder: [], capture: [], refund: [], fetchPayment: [] }
  return {
    calls,
    client: {
      createOrder: async (a) => (calls.createOrder.push(a), { id: `order_rzp${calls.createOrder.length}` }),
      fetchPayment: async (id) => (calls.fetchPayment.push(id), over.payment?.(id) ?? { id, order_id: 'order_rzp1', amount: 50000, status: 'captured', method: 'upi' }),
      capturePayment: async (id, amount) => void calls.capture.push([id, amount]),
      fetchOrderPayments: async (id) => over.orderPayments?.(id) ?? { items: [] },
      fetchRefunds: async (id) => {
        if (over.refundsFail) throw new Error('Razorpay is down')
        return over.refunds?.(id) ?? { items: [] }
      },
      refundPayment: async (id, a) => {
        if (over.refundFails) throw new Error('refund API down')
        calls.refund.push([id, a.amountCents])
        return { id: 'rfnd_1' }
      },
    },
  }
}

async function setup({ client = fakeClient(), env = { PAYMENT_GATEWAY: 'razorpay', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK } } = {}) {
  const world = makeWorld()
  const saved = {}
  for (const k of Object.keys(env)) {
    saved[k] = process.env[k]
    process.env[k] = env[k]
  }
  const cancelled = []
  _setPaymentDeps({
    client: client.client,
    cancelOrder: async (id) => {
      cancelled.push(id)
      world.orders.get(id).status = 'CANCELLED'
      await onOrderCancelledOrRefunded(id) // what the real status change does afterwards
    },
  })
  const descriptors = {}
  for (const key of ['order', 'payment']) {
    descriptors[key] = Object.getOwnPropertyDescriptor(prisma, key)
    Object.defineProperty(prisma, key, { value: world.db[key], configurable: true, writable: true })
  }
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    for (const [key, d] of Object.entries(descriptors)) {
      if (d) Object.defineProperty(prisma, key, d)
      else delete prisma[key]
    }
    _setPaymentDeps({ client: null, cancelOrder: null })
  }
  return { ...world, restore, client, cancelled }
}

const newOrder = (w, over = {}) => {
  const order = { id: 'o1', orderNumber: 'GFT-20261204-AAAAAA', userId: 'u1', status: 'PENDING', totalCents: 55000, walletCents: 5000, ...over }
  w.orders.set(order.id, order)
  return order
}
const goodBody = (order = 'o1', gw = 'order_rzp1', pay = 'pay_rzp1') => ({ orderId: order, razorpay_order_id: gw, razorpay_payment_id: pay, razorpay_signature: sign(SECRET, `${gw}|${pay}`) })

// ───────── starting a payment ─────────

test('payment off: nothing happens and the order is left for the admin', async () => {
  const w = await setup({ env: { PAYMENT_GATEWAY: 'manual' } })
  try {
    assert.equal(await startPaymentForOrder(newOrder(w)), null)
    assert.equal(w.payments.length, 0)
    assert.deepEqual(await expireUnpaidOrders(), { checked: 0, cancelled: 0, confirmed: 0 })
  } finally {
    w.restore()
  }
})

test('placing an order creates a Razorpay payment for the amount after wallet money, once', async () => {
  const w = await setup()
  try {
    const order = newOrder(w) // ₹550 total, ₹50 from the wallet → ₹500 to pay
    const info = await startPaymentForOrder(order)
    assert.deepEqual(info, { gateway: 'razorpay', paid: false, keyId: 'rzp_test_x', gatewayOrderId: 'order_rzp1', amountCents: 50000, currency: 'INR', orderId: 'o1', orderNumber: 'GFT-20261204-AAAAAA' })
    assert.equal(w.client.calls.createOrder[0].amountCents, 50000)
    assert.equal(w.client.calls.createOrder[0].receipt, 'GFT-20261204-AAAAAA')
    assert.equal(w.payments[0].status, 'PENDING')
    // a repeated request (double click, retry) returns the same payment and does not create another
    assert.deepEqual(await startPaymentForOrder(order), info)
    assert.equal(w.client.calls.createOrder.length, 1)
    assert.equal(JSON.stringify(info).includes(SECRET), false)
  } finally {
    w.restore()
  }
})

test('an order fully paid by the wallet is marked Paid with no online payment', async () => {
  const w = await setup()
  try {
    const order = newOrder(w, { totalCents: 5000, walletCents: 5000 })
    const info = await startPaymentForOrder(order)
    assert.equal(info.paid, true)
    assert.equal(w.orders.get('o1').status, 'PAID')
    assert.equal(w.client.calls.createOrder.length, 0)
    assert.equal(w.payments[0].provider, 'wallet')
  } finally {
    w.restore()
  }
})

test('if Razorpay cannot be reached, the order is kept for "Pay now" and the payment can be started later', async () => {
  const bad = fakeClient()
  let down = true
  const realCreate = bad.client.createOrder
  bad.client.createOrder = async (a) => {
    if (down) throw new Error('network down')
    return realCreate(a)
  }
  const w = await setup({ client: bad })
  const quiet = console.error
  console.error = () => {}
  try {
    const order = newOrder(w)
    await assert.rejects(startPaymentForOrder(order), (e) => e.status === 502 && /order is saved/i.test(e.message))
    assert.deepEqual(w.cancelled, []) // never cancelled: the customer keeps their order
    assert.equal(w.orders.get('o1').status, 'PENDING')
    assert.equal(w.payments.length, 1)
    assert.equal(w.payments[0].gatewayOrderId, null)
    assert.equal(w.payments[0].amountCents, 50000)
    down = false
    const info = await startPaymentForOrder(order) // "Pay now" a moment later
    assert.equal(info.gatewayOrderId, 'order_rzp1')
    assert.equal(w.payments.length, 1) // the same payment record, not a second one
    assert.equal(w.payments[0].gatewayOrderId, 'order_rzp1')
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('an order that never got a Razorpay payment is cancelled by the timeout without asking Razorpay', async () => {
  const bad = fakeClient()
  bad.client.createOrder = async () => {
    throw new Error('network down')
  }
  let asked = 0
  bad.client.fetchOrderPayments = async () => {
    asked++
    return { items: [] }
  }
  const w = await setup({ client: bad })
  const quiet = console.error
  console.error = () => {}
  try {
    const order = newOrder(w)
    await assert.rejects(startPaymentForOrder(order), (e) => e.status === 502)
    const result = await expireUnpaidOrders(new Date(w.payments[0].createdAt.getTime() + 31 * 60 * 1000))
    assert.deepEqual(result, { checked: 1, cancelled: 1, confirmed: 0 })
    assert.equal(w.orders.get('o1').status, 'CANCELLED')
    assert.equal(asked, 0)
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('"Pay now" works only for the customer\'s own unpaid order', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await assert.rejects(getPaymentForOrder('someone-else', 'o1'), /not found/i)
    assert.equal((await getPaymentForOrder('u1', 'o1')).gatewayOrderId, 'order_rzp1')
    w.orders.get('o1').status = 'PAID'
    await assert.rejects(getPaymentForOrder('u1', 'o1'), /does not need a payment/i)
  } finally {
    w.restore()
  }
})

// ───────── confirming a payment ─────────

test('a correctly signed payment marks the order Paid, and repeating it changes nothing', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    const result = await verifyAndConfirm('u1', goodBody())
    assert.deepEqual(result, { orderId: 'o1', orderStatus: 'PAID', paymentStatus: 'SUCCEEDED' })
    assert.equal(w.payments[0].providerRef, 'pay_rzp1')
    assert.equal(w.payments[0].method, 'upi')
    assert.ok(w.payments[0].paidAt)
    w.orders.get('o1').status = 'PROCESSING' // the admin moved on
    await verifyAndConfirm('u1', goodBody())
    assert.equal(w.orders.get('o1').status, 'PROCESSING') // a repeat never moves the order backwards
  } finally {
    w.restore()
  }
})

test('an authorised (not yet captured) payment is captured before the order is marked Paid', async () => {
  const w = await setup({ client: fakeClient({ payment: (id) => ({ id, order_id: 'order_rzp1', amount: 50000, status: 'authorized', method: 'card' }) }) })
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    assert.deepEqual(w.client.calls.capture, [['pay_rzp1', 50000]])
    assert.equal(w.orders.get('o1').status, 'PAID')
  } finally {
    w.restore()
  }
})

test('a payment is refused when the signature is wrong, the order is someone else\'s, or the amount does not match', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await assert.rejects(verifyAndConfirm('u1', { ...goodBody(), razorpay_signature: 'f'.repeat(64) }), /could not be verified/i)
    await assert.rejects(verifyAndConfirm('u2', goodBody()), /not found/i)
    await assert.rejects(verifyAndConfirm('u1', goodBody('o1', 'order_OTHER', 'pay_x')), /does not belong/i)
    await assert.rejects(verifyAndConfirm('u1', { orderId: 'o1' }), /incomplete/i)
    assert.equal(w.orders.get('o1').status, 'PENDING')
    assert.equal(w.payments[0].status, 'PENDING')
  } finally {
    w.restore()
  }
  const cheat = await setup({ client: fakeClient({ payment: (id) => ({ id, order_id: 'order_rzp1', amount: 100, status: 'captured', method: 'upi' }) }) })
  try {
    newOrder(cheat)
    await startPaymentForOrder(cheat.orders.get('o1'))
    await assert.rejects(verifyAndConfirm('u1', goodBody()), /does not match/i) // paid ₹1 for a ₹500 order
    assert.equal(cheat.orders.get('o1').status, 'PENDING')
  } finally {
    cheat.restore()
  }
})

test('an unfinished payment does not mark the order Paid', async () => {
  const w = await setup({ client: fakeClient({ payment: (id) => ({ id, order_id: 'order_rzp1', amount: 50000, status: 'failed' }) }) })
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await assert.rejects(verifyAndConfirm('u1', goodBody()), (e) => e.status === 402)
    assert.equal(w.orders.get('o1').status, 'PENDING')
  } finally {
    w.restore()
  }
})

// ───────── webhooks ─────────

const webhookCall = (event, secret = WEBHOOK) => {
  const raw = Buffer.from(JSON.stringify(event))
  return handleRazorpayWebhook(raw, sign(secret, raw), { RAZORPAY_WEBHOOK_SECRET: WEBHOOK })
}
const captured = (over = {}) => ({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_rzp1', order_id: 'order_rzp1', amount: 50000, method: 'upi', status: 'captured', ...over } } } })

test('the webhook confirms a payment even if the customer closed the tab', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    assert.deepEqual(await webhookCall(captured()), { received: true })
    assert.equal(w.orders.get('o1').status, 'PAID')
    assert.equal(w.payments[0].status, 'SUCCEEDED')
    await webhookCall(captured()) // Razorpay may send it twice
    assert.equal(w.payments.length, 1)
  } finally {
    w.restore()
  }
})

test('the webhook rejects a forged or unsigned call and ignores a wrong amount', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await assert.rejects(webhookCall(captured(), 'wrong-secret'), (e) => e.status === 400)
    await assert.rejects(handleRazorpayWebhook(Buffer.from('{}'), 'abc', {}), (e) => e.status === 503) // no webhook secret set up
    await webhookCall(captured({ amount: 100 }))
    assert.equal(w.orders.get('o1').status, 'PENDING')
  } finally {
    w.restore()
  }
})

test('money that arrives after the order was cancelled is refunded automatically', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    w.orders.get('o1').status = 'CANCELLED' // expired before they paid
    await webhookCall(captured())
    assert.deepEqual(w.client.calls.refund, [['pay_rzp1', 50000]])
    assert.equal(w.payments[0].status, 'REFUNDED')
    assert.equal(w.orders.get('o1').status, 'CANCELLED')
  } finally {
    w.restore()
  }
})

test('a failed attempt is recorded but the order can still be paid; refund events update the payment', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await webhookCall({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_rzp1', error_description: 'Card declined' } } } })
    assert.equal(w.payments[0].failureReason, 'Card declined')
    assert.equal(w.payments[0].status, 'PENDING')
    await verifyAndConfirm('u1', goodBody())
    assert.equal(w.orders.get('o1').status, 'PAID')
    assert.equal(w.payments[0].failureReason, null)
    await webhookCall({ event: 'refund.processed', payload: { refund: { entity: { payment_id: 'pay_rzp1', amount: 50000 } } } })
    assert.deepEqual([w.payments[0].refundedCents, w.payments[0].status], [50000, 'REFUNDED'])
  } finally {
    w.restore()
  }
})

// ───────── refunds ─────────

test('a cancelled or refunded paid order sends the money back once', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    assert.deepEqual(await refundOrderPayment('o1'), { ok: true, amountCents: 50000 })
    assert.deepEqual(w.client.calls.refund, [['pay_rzp1', 50000]])
    assert.deepEqual([w.payments[0].status, w.payments[0].refundedCents], ['REFUNDED', 50000])
    assert.match((await refundOrderPayment('o1')).skipped, /already refunded|nothing to refund/)
    assert.equal(w.client.calls.refund.length, 1) // never twice
  } finally {
    w.restore()
  }
})

test('a refund that fails is recorded for the admin and can be tried again', async () => {
  const w = await setup({ client: fakeClient({ refundFails: true }) })
  const quiet = console.error
  console.error = () => {}
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    const result = await refundOrderPayment('o1')
    assert.equal(result.ok, false)
    assert.match(w.payments[0].failureReason, /Refund failed: refund API down/)
    assert.deepEqual([w.payments[0].status, w.payments[0].refundedCents], ['SUCCEEDED', 0]) // not marked refunded
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('the customer can see the refund reference numbers (ARN) for their own order only', async () => {
  const refunds = () => ({ items: [{ id: 'rfnd_1', amount: 50000, status: 'processed', created_at: 1796000000, acquirer_data: { arn: '74123456789' } }] })
  const w = await setup({ client: fakeClient({ refunds }) })
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    assert.deepEqual(await getRefundsForOrder('u1', 'o1'), { refunds: [] }) // nothing refunded yet
    await refundOrderPayment('o1')
    const r = await getRefundsForOrder('u1', 'o1')
    assert.equal(r.refunds.length, 1)
    assert.deepEqual([r.refunds[0].id, r.refunds[0].amountCents, r.refunds[0].status, r.refunds[0].arn, r.refunds[0].rrn], ['rfnd_1', 50000, 'processed', '74123456789', null])
    assert.match(r.refunds[0].createdAt, /^20\d\d-/)
    await assert.rejects(() => getRefundsForOrder('someone-else', 'o1'), { status: 404 })
    await assert.rejects(() => getRefundsForOrder('u1', 'missing'), { status: 404 })
  } finally {
    w.restore()
  }
})

test('if Razorpay cannot be reached the refund lookup says so instead of failing', async () => {
  const w = await setup({ client: fakeClient({ refundsFail: true }) })
  const quiet = console.error
  console.error = () => {}
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    await refundOrderPayment('o1')
    assert.deepEqual(await getRefundsForOrder('u1', 'o1'), { refunds: [], unavailable: true })
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('cancelling an unpaid order marks its payment failed; there is nothing to refund', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await onOrderCancelledOrRefunded('o1')
    assert.deepEqual([w.payments[0].status, w.payments[0].failureReason], ['FAILED', 'Order cancelled'])
    assert.equal(w.client.calls.refund.length, 0)
  } finally {
    w.restore()
  }
})

// ───────── unpaid orders expire ─────────

test('orders not paid within 30 minutes are cancelled; newer ones are left alone', async () => {
  const w = await setup()
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    const later = (min) => new Date(w.payments[0].createdAt.getTime() + min * 60 * 1000)
    assert.deepEqual(await expireUnpaidOrders(later(10)), { checked: 0, cancelled: 0, confirmed: 0 })
    assert.equal(w.orders.get('o1').status, 'PENDING')
    assert.deepEqual(await expireUnpaidOrders(later(31)), { checked: 1, cancelled: 1, confirmed: 0 })
    assert.deepEqual(w.cancelled, ['o1'])
    assert.equal(w.orders.get('o1').status, 'CANCELLED')
    assert.equal(w.payments[0].status, 'FAILED')
  } finally {
    w.restore()
  }
})

test('an order whose money did arrive is confirmed, not cancelled, when it is checked', async () => {
  const w = await setup({ client: fakeClient({ orderPayments: () => ({ items: [{ id: 'pay_rzp1', status: 'captured' }] }) }) })
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    const result = await expireUnpaidOrders(new Date(w.payments[0].createdAt.getTime() + 60 * 60 * 1000))
    assert.deepEqual(result, { checked: 1, cancelled: 0, confirmed: 1 })
    assert.equal(w.orders.get('o1').status, 'PAID')
    assert.deepEqual(w.cancelled, [])
  } finally {
    w.restore()
  }
})

test('if Razorpay cannot be asked, an unpaid order is left alone for the next check', async () => {
  const w = await setup({ client: fakeClient({ orderPayments: () => { throw new Error('timeout') } }) })
  const quiet = console.error
  console.error = () => {}
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    const result = await expireUnpaidOrders(new Date(w.payments[0].createdAt.getTime() + 60 * 60 * 1000))
    assert.deepEqual(result, { checked: 1, cancelled: 0, confirmed: 0 })
    assert.equal(w.orders.get('o1').status, 'PENDING')
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('a Razorpay error says which field and reason it named, so the cause can be found', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, text: async () => '{"error":{"code":"BAD_REQUEST_ERROR","description":"invalid request sent","field":"amount","reason":"input_validation_failed","step":"payment_refund"}}' })
  const client = createRazorpayClient({ keyId: 'k', keySecret: 's', fetchImpl })
  await assert.rejects(client.refundPayment('pay_1', { amountCents: 100 }), (e) => {
    const text = describeRazorpayError(e)
    return /invalid request sent/.test(text) && /field amount/.test(text) && /reason input_validation_failed/.test(text) && /code BAD_REQUEST_ERROR/.test(text)
  })
  assert.equal(describeRazorpayError(new Error('plain')), 'plain')
})

test('the refund request is sent as a normal-speed refund of the remaining amount', async () => {
  const bodies = []
  const fetchImpl = async (url, init) => (bodies.push({ url, body: JSON.parse(init.body) }), { ok: true, text: async () => '{"id":"rfnd_1"}' })
  const client = createRazorpayClient({ keyId: 'k', keySecret: 's', fetchImpl })
  await client.refundPayment('pay_9', { amountCents: 4900, notes: { orderId: 'o1' } })
  assert.equal(bodies[0].url, 'https://api.razorpay.com/v1/payments/pay_9/refund')
  assert.deepEqual(bodies[0].body, { amount: 4900, speed: 'normal', notes: { orderId: 'o1' } })
})

test('a refund that failed can be retried, and then goes through exactly once', async () => {
  const flaky = fakeClient({ refundFails: true })
  const w = await setup({ client: flaky })
  const quiet = console.error
  console.error = () => {}
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    w.orders.get('o1').status = 'CANCELLED'
    const first = await refundOrderPayment('o1')
    assert.equal(first.ok, false)
    assert.deepEqual([w.payments[0].status, w.payments[0].refundedCents], ['SUCCEEDED', 0]) // still held, so a retry is allowed
    // Razorpay recovers: the same function now succeeds
    flaky.client.refundPayment = async (id, a) => (flaky.calls.refund.push([id, a.amountCents]), { id: 'rfnd_ok' })
    const second = await refundOrderPayment('o1')
    assert.deepEqual(second, { ok: true, amountCents: 50000 })
    assert.deepEqual(w.payments[0].status, 'REFUNDED')
    assert.equal(flaky.calls.refund.length, 1)
    assert.match((await refundOrderPayment('o1')).skipped, /already refunded|nothing to refund/) // a third try does nothing
    assert.equal(flaky.calls.refund.length, 1)
  } finally {
    console.error = quiet
    w.restore()
  }
})

test('if Razorpay already refunded the payment, we just update our record and do not refund again', async () => {
  const c = fakeClient({ payment: (id) => ({ id, order_id: 'order_rzp1', amount: 50000, status: 'captured', method: 'upi', amount_refunded: 50000 }) })
  const w = await setup({ client: c })
  try {
    newOrder(w)
    await startPaymentForOrder(w.orders.get('o1'))
    await verifyAndConfirm('u1', goodBody())
    w.orders.get('o1').status = 'CANCELLED'
    const result = await refundOrderPayment('o1')
    assert.deepEqual(result, { ok: true, amountCents: 0, alreadyRefunded: true })
    assert.equal(c.calls.refund.length, 0) // no second refund
    assert.deepEqual([w.payments[0].status, w.payments[0].refundedCents, w.payments[0].failureReason], ['REFUNDED', 50000, null])
  } finally {
    w.restore()
  }
})
