import { createHmac, timingSafeEqual } from 'node:crypto'

// A small Razorpay client (plain HTTPS calls, no extra package) and the two signature checks.
// Amounts are in paise, which is what the rest of this code base calls "cents" (₹1 = 100).

const API = 'https://api.razorpay.com/v1'

const hmacHex = (secret, data) => createHmac('sha256', secret).update(data).digest('hex')

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** The signature the pay window returns: HMAC-SHA256 of "<razorpay order id>|<razorpay payment id>" with the key secret. */
export function verifyPaymentSignature({ orderId, paymentId, signature, keySecret }) {
  if (!orderId || !paymentId || !signature || !keySecret) return false
  return safeEqual(hmacHex(keySecret, `${orderId}|${paymentId}`), signature)
}

/** The signature on a webhook call: HMAC-SHA256 of the exact raw request body with the webhook secret. */
export function verifyWebhookSignature(rawBody, signature, webhookSecret) {
  if (!rawBody || !signature || !webhookSecret) return false
  return safeEqual(hmacHex(webhookSecret, rawBody), signature)
}

/** An error message that also says which field / reason Razorpay named, so a problem can be found without guessing. */
export function describeRazorpayError(err) {
  const d = err?.details ?? {}
  const extra = [d.code && `code ${d.code}`, d.field && `field ${d.field}`, d.reason && `reason ${d.reason}`, d.step && `step ${d.step}`, d.source && `source ${d.source}`].filter(Boolean)
  return `${err?.message || 'unknown error'}${extra.length ? ` (${extra.join(', ')})` : ''}`
}

export function createRazorpayClient({ keyId, keySecret, fetchImpl = fetch }) {
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`

  async function call(method, path, body) {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let data = {}
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      data = {}
    }
    if (!res.ok) {
      const err = new Error(data?.error?.description || `Razorpay error ${res.status}`)
      err.status = res.status
      err.code = data?.error?.code
      err.details = { code: data?.error?.code, field: data?.error?.field, source: data?.error?.source, step: data?.error?.step, reason: data?.error?.reason }
      throw err
    }
    return data
  }

  return {
    createOrder: ({ amountCents, receipt, notes }) => call('POST', '/orders', { amount: amountCents, currency: 'INR', receipt, notes }),
    fetchPayment: (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}`),
    capturePayment: (paymentId, amountCents) => call('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountCents, currency: 'INR' }),
    fetchOrderPayments: (orderId) => call('GET', `/orders/${encodeURIComponent(orderId)}/payments`),
    fetchRefunds: (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}/refunds`),
    refundPayment: (paymentId, { amountCents, notes }) => call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountCents, speed: 'normal', notes }),
  }
}
