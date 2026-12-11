import api from '../../services/api'

/** { gateway: 'razorpay' | 'manual' }: whether online payment is switched on. */
export async function fetchPaymentConfig(signal) {
  const { data } = await api.get('/payments/config', { signal })
  return data
}

/** Tells the server the pay window finished, so it can check the payment and mark the order Paid. */
export async function verifyPayment(body) {
  const { data } = await api.post('/payments/verify', body)
  return data
}

/** "Pay now": the details the pay window needs for an order that is still unpaid. */
export async function fetchPaymentForOrder(orderId) {
  const { data } = await api.get(`/payments/orders/${encodeURIComponent(orderId)}`)
  return data.payment
}

/** Refund details for one of the customer's own orders: { refunds: [{ id, amountCents, status, createdAt, arn, rrn }], unavailable? }. */
export async function fetchRefundsForOrder(orderId) {
  const { data } = await api.get(`/payments/orders/${encodeURIComponent(orderId)}/refunds`)
  return data
}
