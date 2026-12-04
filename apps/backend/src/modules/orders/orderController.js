import { HttpError } from '../../utils/httpError.js'
import { isNonEmptyString } from '../../utils/validation.js'
import { createOrder, listOrders, getOrder } from './orderService.js'
import { startPaymentForOrder } from '../payments/paymentService.js'

export async function create(req, res) {
  const { addressId, idempotencyKey, customerNote } = req.body ?? {}
  if (!isNonEmptyString(addressId, 50)) throw new HttpError(400, 'addressId is required.')
  if (idempotencyKey !== undefined && !isNonEmptyString(idempotencyKey, 100)) {
    throw new HttpError(400, 'idempotencyKey must be a non-empty string.')
  }
  const note = typeof customerNote === 'string' ? customerNote.trim().slice(0, 1000) : null

  const order = await createOrder(req.user.id, { addressId, idempotencyKey, customerNote: note || null, useWallet: req.body?.useWallet === true })
  // With online payment on, also return what the pay window needs (null when payment is confirmed by hand).
  // If the payment could not be opened (Razorpay unreachable) the order still exists: tell the website so it can show "Pay now".
  let payment = null
  let paymentError = null
  try {
    payment = await startPaymentForOrder(order)
  } catch (err) {
    if (!(err instanceof HttpError)) throw err
    paymentError = err.message
  }
  res.status(201).json({ order, payment, paymentError })
}

export async function list(req, res) {
  res.json({ orders: await listOrders(req.user.id) })
}

export async function getById(req, res) {
  const order = await getOrder(req.user.id, req.params.id)
  res.json({ order })
}
