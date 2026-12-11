import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { authenticate } from '../auth/authMiddleware.js'
import { getPaymentForOrder, getRefundsForOrder, handleRazorpayWebhook, paymentGateway, verifyAndConfirm } from './paymentService.js'

// ── Customer: /api/v1/payments ──
export const paymentRouter = Router()

// Whether online payment is on (the checkout page can show a matching message).
paymentRouter.get('/config', (req, res) => {
  res.json({ gateway: paymentGateway() })
})

paymentRouter.use(authenticate)

// The pay window finished: check it and mark the order paid.
paymentRouter.post(
  '/verify',
  asyncHandler(async (req, res) => {
    res.json(await verifyAndConfirm(req.user.id, req.body))
  })
)

// "Pay now" for an order that is still unpaid.
paymentRouter.get(
  '/orders/:orderId',
  asyncHandler(async (req, res) => {
    res.json({ payment: await getPaymentForOrder(req.user.id, req.params.orderId) })
  })
)

// Refund details for the customer's own order (reference numbers to trace it with the bank).
paymentRouter.get(
  '/orders/:orderId/refunds',
  asyncHandler(async (req, res) => {
    res.json(await getRefundsForOrder(req.user.id, req.params.orderId))
  })
)

// ── Razorpay webhook: POST /api/v1/payments/razorpay/webhook ──
// Mounted in app.js with the RAW body (the signature is computed over the exact bytes Razorpay sent).
export const razorpayWebhook = asyncHandler(async (req, res) => {
  const signature = req.get('x-razorpay-signature')
  res.json(await handleRazorpayWebhook(req.body, signature))
})
