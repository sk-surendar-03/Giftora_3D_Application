import { openRazorpayWindow } from './razorpay.js'
import { verifyPayment } from './paymentsApi.js'

/**
 * Opens the pay window for an order and, when the customer pays, has the server check it.
 * Returns { status }:
 *   'paid'           payment confirmed, the order is now Paid
 *   'dismissed'      the customer closed the window
 *   'unavailable'    the window could not open
 *   'pending'        paid, but not confirmed yet (it will be confirmed shortly by Razorpay's own message)
 *   'verify-failed'  paid, but the check failed (error holds the message)
 */
export async function payForOrder({ orderId, payment, user }) {
  if (payment?.paid) return { status: 'paid' }
  const opened = await openRazorpayWindow({
    keyId: payment.keyId,
    gatewayOrderId: payment.gatewayOrderId,
    amountCents: payment.amountCents,
    orderNumber: payment.orderNumber,
    user,
  })
  if (opened.status !== 'paid') return opened
  try {
    const result = await verifyPayment({ orderId, ...opened.response })
    return { status: result.paymentStatus === 'SUCCEEDED' ? 'paid' : 'pending', result }
  } catch (err) {
    return { status: 'verify-failed', error: err.response?.data?.error ?? err.message }
  }
}

/** The message to show for each outcome that is not a success. */
export function paymentNotice(status) {
  switch (status) {
    case 'dismissed':
      return 'The payment was not completed. Your order is saved. You can pay now below, or it will be cancelled automatically if it stays unpaid.'
    case 'unavailable':
      return 'We could not open the payment window. Please check your connection and tap Pay now to try again.'
    case 'start-failed':
      return 'Your order is saved, but we could not open the payment yet. Tap Pay now to try again.'
    case 'pending':
      return 'Your payment is being confirmed. This page will show Paid shortly. If your bank has deducted the money and the order stays unpaid, it will be refunded automatically.'
    case 'verify-failed':
      return 'We could not confirm your payment yet. If money was deducted from your account it will be matched to this order shortly or refunded automatically. Please do not pay twice.'
    default:
      return null
  }
}
