import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import { createRazorpayClient, describeRazorpayError, verifyPaymentSignature, verifyWebhookSignature } from './razorpayClient.js'

// Online payment through Razorpay.
//
//   PAYMENT_GATEWAY=manual (default)  nothing here runs: orders stay Pending and the admin confirms payment by hand.
//   PAYMENT_GATEWAY=razorpay          needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (webhooks also need RAZORPAY_WEBHOOK_SECRET).
//
// How it works: placing an order creates it as Pending (wallet money taken, as before) and a Razorpay payment for the rest. If Razorpay
// cannot be reached at that moment the order is still kept (Pending, with "Pay now" to retry) so the customer never loses it.
// The order becomes Paid only after the payment is confirmed: by the signature the pay window returns, or by Razorpay's own
// webhook. The amount always comes from the order on our server, never from the browser. An order that is not paid within
// PAYMENT_EXPIRY_MINUTES (default 30) is cancelled, which returns any wallet money and removes the pending credits.

/** 'razorpay' only when it is switched on AND the keys are present; otherwise 'manual'. */
export function paymentGateway(env = process.env) {
  const wanted = String(env.PAYMENT_GATEWAY ?? 'manual').toLowerCase() === 'razorpay'
  return wanted && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : 'manual'
}

export function expiryMinutes(env = process.env) {
  const n = Number(env.PAYMENT_EXPIRY_MINUTES)
  return Number.isFinite(n) && n >= 5 ? n : 30
}

/** What the customer still has to pay in money after wallet money is taken off. */
export function amountDueCents(order) {
  return Math.max(0, (order.totalCents ?? 0) - (order.walletCents ?? 0))
}

const deps = { client: null, cancelOrder: null }
/** For tests: replace the Razorpay client or the "cancel an order" step. */
export function _setPaymentDeps(overrides) {
  Object.assign(deps, overrides)
}

function getClient() {
  deps.client ??= createRazorpayClient({ keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET })
  return deps.client
}

async function cancelOrder(orderId) {
  if (deps.cancelOrder) return deps.cancelOrder(orderId)
  const { updateOrderStatus } = await import('../orders/orderService.js') // loaded when needed: orders also use this module
  return updateOrderStatus(orderId, 'CANCELLED')
}

const markOrderPaid = (orderId) => prisma.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'PAID' } })

function details(payment, order) {
  return {
    gateway: 'razorpay',
    paid: false,
    keyId: process.env.RAZORPAY_KEY_ID,
    gatewayOrderId: payment.gatewayOrderId,
    amountCents: payment.amountCents,
    currency: 'INR',
    orderId: order.id,
    orderNumber: order.orderNumber,
  }
}

// ───────────────────────── starting a payment ─────────────────────────

/**
 * Called right after an order is placed (and again for "Pay now"). Returns what the pay window needs, or null when
 * online payment is off. If Razorpay cannot be reached the order is cancelled (wallet money returned) and the customer is told.
 */
export async function startPaymentForOrder(order) {
  if (paymentGateway() === 'manual') return null
  if (order.status !== 'PENDING') return null

  const due = amountDueCents(order)
  let payment = await prisma.payment.findUnique({ where: { orderId: order.id } })

  if (due <= 0) {
    // The wallet covered the whole order: nothing to pay online.
    if (!payment) await prisma.payment.create({ data: { orderId: order.id, provider: 'wallet', amountCents: 0, status: 'SUCCEEDED', paidAt: new Date() } })
    await markOrderPaid(order.id)
    return { gateway: 'none', paid: true, orderId: order.id, orderNumber: order.orderNumber }
  }
  if (payment?.status === 'SUCCEEDED') return { gateway: 'razorpay', paid: true, orderId: order.id, orderNumber: order.orderNumber }
  if (payment && payment.provider === 'razorpay' && payment.gatewayOrderId && payment.status !== 'REFUNDED') return details(payment, order)

  // Record that this order is waiting for a payment BEFORE calling Razorpay, so a Razorpay problem never loses the order:
  // it stays Pending, shows "Pay now", and is cancelled by the normal timeout if it is never paid.
  payment ??= await prisma.payment.create({ data: { orderId: order.id, provider: 'razorpay', amountCents: due, status: 'PENDING' } })
  try {
    const created = await getClient().createOrder({ amountCents: due, receipt: order.orderNumber, notes: { orderId: order.id, orderNumber: order.orderNumber } })
    payment = await prisma.payment.update({ where: { id: payment.id }, data: { gatewayOrderId: created.id, amountCents: due } })
  } catch (err) {
    console.error('[payments] Razorpay order could not be created for', order.orderNumber, '-', err?.message || err)
    throw new HttpError(502, 'Your order is saved, but we could not open the payment yet. Please tap Pay now in My Orders to try again.')
  }
  return details(payment, order)
}

/** "Pay now" for a customer's own unpaid order. */
export async function getPaymentForOrder(userId, orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId } })
  if (!order || order.userId !== userId) throw new HttpError(404, 'Order not found.')
  if (order.status !== 'PENDING') throw new HttpError(409, 'This order does not need a payment.')
  const info = await startPaymentForOrder(order)
  if (!info) throw new HttpError(409, 'Online payment is not available for this order.')
  return info
}

const refundCache = new Map() // orderId -> { at, value }; keeps customers from hammering Razorpay
const REFUND_CACHE_MS = 5 * 60 * 1000

/** What the customer sees about their refund: when it was sent, the reference numbers, and the bank's ARN once Razorpay has it. */
export async function getRefundsForOrder(userId, orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId } })
  if (!order || order.userId !== userId) throw new HttpError(404, 'Order not found.')
  const p = await prisma.payment.findUnique({ where: { orderId } })
  if (!p || p.provider !== 'razorpay' || !p.providerRef || !(p.refundedCents > 0)) return { refunds: [] }
  const hit = refundCache.get(orderId)
  if (hit && Date.now() - hit.at < REFUND_CACHE_MS) return hit.value
  let value
  try {
    const rz = await getClient().fetchRefunds(p.providerRef)
    const refunds = (rz.items ?? []).map((r) => ({
      id: r.id,
      amountCents: r.amount,
      status: r.status, // pending | processed | failed
      createdAt: r.created_at ? new Date(r.created_at * 1000).toISOString() : null,
      arn: r.acquirer_data?.arn || null,
      rrn: r.acquirer_data?.rrn || null,
    }))
    value = { refunds }
  } catch (err) {
    console.error('[payments] could not read refunds from Razorpay:', describeRazorpayError(err))
    return { refunds: [], unavailable: true } // the page still shows the plain "refunded" note
  }
  refundCache.set(orderId, { at: Date.now(), value })
  return value
}

// ───────────────────────── confirming a payment ─────────────────────────

/** Makes sure Razorpay really holds the money (captures an authorised payment) and that it matches our order. */
async function ensureCaptured(payment, razorpayPaymentId) {
  const rz = await getClient().fetchPayment(razorpayPaymentId)
  if (rz.order_id !== payment.gatewayOrderId || rz.amount !== payment.amountCents) throw new HttpError(400, 'This payment does not match the order.')
  if (rz.status === 'authorized') {
    await getClient().capturePayment(razorpayPaymentId, payment.amountCents)
  } else if (rz.status !== 'captured') {
    throw new HttpError(402, 'The payment has not been completed.')
  }
  return rz
}

async function confirmPayment(payment, razorpayPaymentId, method) {
  const changed = await prisma.payment.updateMany({
    where: { id: payment.id, status: { in: ['PENDING', 'FAILED'] } },
    data: { status: 'SUCCEEDED', providerRef: razorpayPaymentId, method: method ?? null, paidAt: new Date(), failureReason: null },
  })
  if (changed.count === 0) return false // already confirmed: a repeat does nothing
  const order = await prisma.order.findUnique({ where: { id: payment.orderId } })
  if (order?.status === 'PENDING') {
    await markOrderPaid(order.id)
  } else if (order?.status === 'CANCELLED' || order?.status === 'REFUNDED') {
    await refundOrderPayment(order.id) // money arrived after the order was cancelled: send it back
  }
  return true
}

/** The customer's browser reports a finished payment: check the signature, then confirm it with Razorpay. */
export async function verifyAndConfirm(userId, body) {
  const { orderId, razorpay_order_id: gatewayOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body ?? {}
  if (![orderId, gatewayOrderId, paymentId, signature].every((v) => typeof v === 'string' && v.length > 0 && v.length < 100)) {
    throw new HttpError(400, 'The payment details are incomplete.')
  }
  const order = await prisma.order.findUnique({ where: { id: orderId } })
  const payment = order ? await prisma.payment.findUnique({ where: { orderId } }) : null
  if (!order || !payment || order.userId !== userId) throw new HttpError(404, 'Order not found.')
  if (payment.gatewayOrderId !== gatewayOrderId) throw new HttpError(400, 'This payment does not belong to this order.')
  if (!verifyPaymentSignature({ orderId: gatewayOrderId, paymentId, signature, keySecret: process.env.RAZORPAY_KEY_SECRET })) {
    throw new HttpError(400, 'The payment could not be verified.')
  }
  const rz = await ensureCaptured(payment, paymentId)
  await confirmPayment(payment, paymentId, rz.method)
  const [freshOrder, freshPayment] = await Promise.all([prisma.order.findUnique({ where: { id: orderId } }), prisma.payment.findUnique({ where: { orderId } })])
  return { orderId, orderStatus: freshOrder.status, paymentStatus: freshPayment.status }
}

/** Razorpay's own message to us (works even if the customer closed the tab). */
export async function handleRazorpayWebhook(rawBody, signature, env = process.env) {
  const secret = env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) throw new HttpError(503, 'Webhooks are not set up.')
  if (!verifyWebhookSignature(rawBody, signature, secret)) throw new HttpError(400, 'Invalid signature.')

  const event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody))
  const pay = event?.payload?.payment?.entity
  const refund = event?.payload?.refund?.entity

  if ((event.event === 'payment.captured' || event.event === 'order.paid') && pay?.order_id) {
    const payment = await prisma.payment.findUnique({ where: { gatewayOrderId: pay.order_id } })
    if (payment && pay.amount === payment.amountCents) await confirmPayment(payment, pay.id, pay.method)
  } else if (event.event === 'payment.failed' && pay?.order_id) {
    const payment = await prisma.payment.findUnique({ where: { gatewayOrderId: pay.order_id } })
    if (payment?.status === 'PENDING') {
      await prisma.payment.update({ where: { id: payment.id }, data: { failureReason: String(pay.error_description || 'Payment failed').slice(0, 255) } })
    }
  } else if (event.event === 'refund.processed' && refund?.payment_id) {
    const payment = await prisma.payment.findFirst({ where: { providerRef: refund.payment_id } })
    if (payment && payment.refundedCents < refund.amount) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { refundedCents: refund.amount, ...(refund.amount >= payment.amountCents ? { status: 'REFUNDED' } : {}) },
      })
    }
  }
  return { received: true }
}

// ───────────────────────── refunds and cancellations ─────────────────────────

/** Sends the money paid online back to the customer's bank. Never throws: a failure is recorded on the payment for the admin. */
export async function refundOrderPayment(orderId) {
  refundCache.delete(orderId) // a new refund makes any remembered refund details out of date
  const payment = await prisma.payment.findUnique({ where: { orderId } })
  if (!payment) return { skipped: 'no payment' }
  if (payment.provider !== 'razorpay') return { skipped: 'not an online payment' }
  if (payment.status === 'PENDING') {
    await prisma.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Order cancelled' } })
    return { skipped: 'never paid' }
  }
  if (payment.status !== 'SUCCEEDED' || !payment.providerRef) return { skipped: 'nothing to refund' }
  let alreadyRefunded = payment.refundedCents // remembered now, so a failed refund can put it back exactly
  if (payment.amountCents - alreadyRefunded <= 0) return { skipped: 'already refunded' }

  // Ask Razorpay first: the money may already have been refunded (for example from their dashboard) without us knowing.
  try {
    const rz = await getClient().fetchPayment(payment.providerRef)
    const refundedThere = Number(rz.amount_refunded) || 0
    if (refundedThere >= payment.amountCents) {
      await prisma.payment.update({ where: { id: payment.id }, data: { refundedCents: payment.amountCents, status: 'REFUNDED', failureReason: null } })
      return { ok: true, amountCents: 0, alreadyRefunded: true }
    }
    if (refundedThere > alreadyRefunded) {
      await prisma.payment.update({ where: { id: payment.id }, data: { refundedCents: refundedThere } })
      alreadyRefunded = refundedThere
    }
  } catch (err) {
    console.error('[payments] could not read the payment from Razorpay before refunding:', describeRazorpayError(err))
  }
  const remaining = payment.amountCents - alreadyRefunded

  // Claim the refund first, so two requests at once can never refund twice.
  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, status: 'SUCCEEDED', refundedCents: alreadyRefunded },
    data: { refundedCents: payment.amountCents, status: 'REFUNDED' },
  })
  if (claimed.count === 0) return { skipped: 'already being refunded' }
  try {
    await getClient().refundPayment(payment.providerRef, { amountCents: remaining, notes: { orderId } })
    return { ok: true, amountCents: remaining }
  } catch (err) {
    const why = describeRazorpayError(err)
    console.error('[payments] refund failed for order', orderId, '-', why)
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'SUCCEEDED', refundedCents: alreadyRefunded, failureReason: `Refund failed: ${why}`.slice(0, 255) },
    })
    return { ok: false, error: why }
  }
}

/** The order service calls this after an order is cancelled or refunded (best effort; it never blocks the status change). */
export async function onOrderCancelledOrRefunded(orderId) {
  try {
    return await refundOrderPayment(orderId)
  } catch (err) {
    console.error('[payments] could not update the payment for order', orderId, '-', err?.message || err)
    return null
  }
}

// ───────────────────────── unpaid orders ─────────────────────────

/** Cancels orders that were not paid in time, unless Razorpay says the money did arrive. */
export async function expireUnpaidOrders(now = new Date()) {
  if (paymentGateway() === 'manual') return { checked: 0, cancelled: 0, confirmed: 0 }
  const cutoff = new Date(now.getTime() - expiryMinutes() * 60 * 1000)
  const rows = await prisma.payment.findMany({ where: { provider: 'razorpay', status: 'PENDING', createdAt: { lt: cutoff } }, take: 50 })
  const result = { checked: rows.length, cancelled: 0, confirmed: 0 }

  for (const row of rows) {
    try {
      const order = await prisma.order.findUnique({ where: { id: row.orderId } })
      if (!order || order.status !== 'PENDING') {
        await prisma.payment.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Order is no longer pending' } })
        continue
      }
      if (!row.gatewayOrderId) {
        // Razorpay never created a payment for this order (it was unreachable), so no money can have arrived.
        await cancelOrder(order.id)
        await prisma.payment.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Not paid in time' } })
        result.cancelled++
        continue
      }
      // Ask Razorpay first: a payment may have gone through without us hearing about it.
      const list = await getClient().fetchOrderPayments(row.gatewayOrderId)
      const paid = (list.items ?? []).find((p) => p.status === 'captured' || p.status === 'authorized')
      if (paid) {
        const rz = await ensureCaptured(row, paid.id)
        if (await confirmPayment(row, paid.id, rz.method)) result.confirmed++
        continue
      }
      await cancelOrder(order.id)
      await prisma.payment.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Not paid in time' } })
      result.cancelled++
    } catch (err) {
      // If Razorpay cannot be asked, the order is left alone and checked again next time.
      console.error('[payments] could not check an unpaid order', row.orderId, '-', err?.message || err)
    }
  }
  return result
}
