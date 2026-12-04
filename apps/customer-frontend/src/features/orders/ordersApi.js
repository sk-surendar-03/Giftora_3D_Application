import api from '../../services/api'

export async function createOrder(addressId, idempotencyKey, customerNote, useWallet = false) {
  const { data } = await api.post('/orders', { addressId, idempotencyKey, customerNote: customerNote || null, useWallet })
  // `payment` is what the pay window needs (null when payment is confirmed by hand); `paymentError` is set when the order
  // was saved but the payment could not be opened yet.
  return { order: data.order, payment: data.payment ?? null, paymentError: data.paymentError ?? null }
}

export async function fetchOrder(orderId, signal) {
  const { data } = await api.get(`/orders/${orderId}`, { signal })
  return data.order
}

export async function fetchOrders(signal) {
  const { data } = await api.get('/orders', { signal })
  return data.orders
}
