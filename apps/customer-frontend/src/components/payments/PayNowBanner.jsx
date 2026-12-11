import { useEffect, useState } from 'react'
import { useAuth } from '../../features/auth/useAuth.js'
import { fetchPaymentForOrder, fetchRefundsForOrder } from '../../features/payments/paymentsApi.js'
import { payForOrder, paymentNotice } from '../../features/payments/payForOrder.js'
import Button from '../ui/Button'

/** True when an order is waiting for an online payment. */
export function isAwaitingPayment(order) {
  return order?.status === 'PENDING' && order?.payment?.provider === 'razorpay' && order?.payment?.status === 'PENDING'
}

function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

/** On an unpaid order: what is owed, a Pay now button, and the reason the last attempt did not complete. */
export default function PayNowBanner({ order, initialNotice, onPaid }) {
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(initialNotice ? paymentNotice(initialNotice) : null)
  const [error, setError] = useState(null)

  if (!isAwaitingPayment(order)) return null

  async function handlePay() {
    setBusy(true)
    setError(null)
    try {
      const payment = await fetchPaymentForOrder(order.id)
      const result = await payForOrder({ orderId: order.id, payment, user })
      if (result.status === 'paid') {
        setNotice(null)
        onPaid?.()
      } else {
        setNotice(paymentNotice(result.status))
        if (result.status === 'pending') onPaid?.()
      }
    } catch (err) {
      setError(err.response?.data?.error ?? 'We could not start the payment. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mb-8 rounded-card border border-accent/50 bg-accent/10 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="m-0 font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent">Payment pending</p>
          <p className="m-0 mt-1 text-[15px] font-semibold text-ink">
            Pay {rupees(order.payment.amountCents)} to confirm this order
          </p>
          <p className="m-0 mt-1 text-[13px] text-muted">
            Pay securely with UPI, card or netbanking. An order that stays unpaid for about 30 minutes is cancelled automatically.
          </p>
        </div>
        <Button variant="primary" size="md" disabled={busy} onClick={handlePay}>
          {busy ? 'Opening payment…' : 'Pay now'}
        </Button>
      </div>
      {notice && <p className="m-0 mt-3 rounded-control bg-bg/60 p-3 text-[13px] text-ink">{notice}</p>}
      {error && <p className="m-0 mt-3 rounded-control bg-[#fbe6e2] p-3 text-[13px] font-medium text-danger">{error}</p>}
    </section>
  )
}

/** A short line under the cost breakdown once the payment has gone through. */
export function OrderPaymentNote({ order }) {
  const p = order?.payment
  if (!p || p.provider !== 'razorpay' || (p.status !== 'SUCCEEDED' && p.status !== 'REFUNDED')) return null
  const how = p.method ? ` by ${p.method.toUpperCase()}` : ''
  const text = p.status === 'REFUNDED' ? `Your payment of ${rupees(p.amountCents)} was refunded to your bank.` : `Payment of ${rupees(p.amountCents)} received${how}.`
  return <p className="m-0 mt-3 text-[12.5px] text-muted">{text}</p>
}

function dayMonthYear(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Under a refunded order: how much was sent back, when, and the numbers the bank needs to trace it. */
export function OrderRefundTracker({ order }) {
  const p = order?.payment
  const show = Boolean(order?.id) && p?.provider === 'razorpay' && p?.refundedCents > 0
  const [info, setInfo] = useState(null)
  useEffect(() => {
    if (!show) return undefined
    let live = true
    fetchRefundsForOrder(order.id)
      .then((data) => live && setInfo(data))
      .catch(() => live && setInfo({ refunds: [], unavailable: true }))
    return () => {
      live = false
    }
  }, [show, order?.id])
  if (!show) return null
  const refunds = info?.refunds ?? []
  return (
    <div className="mt-3 rounded-control border border-line bg-bg/60 p-3 text-[12.5px] text-ink">
      <p className="m-0 font-semibold">Refund tracking</p>
      {refunds.length === 0 ? (
        <p className="m-0 mt-1 text-muted">
          {info ? `Your refund of ${rupees(p.refundedCents)} has been sent to your bank.` : 'Checking your refund…'} It usually reaches your account in 5–7 working days.
        </p>
      ) : (
        refunds.map((r) => (
          <div key={r.id} className="mt-2 first:mt-1">
            <p className="m-0">
              {rupees(r.amountCents)} refund {r.status === 'processed' ? 'sent' : r.status === 'failed' ? 'failed. Please contact us' : 'is being processed'}
              {dayMonthYear(r.createdAt) ? ` on ${dayMonthYear(r.createdAt)}` : ''}.
            </p>
            <p className="m-0 mt-0.5 text-muted">Refund ID: <span className="font-mono">{r.id}</span></p>
            <p className="m-0 mt-0.5 text-muted">
              {r.arn ? (
                <>Bank reference (ARN): <span className="font-mono">{r.arn}</span></>
              ) : r.rrn ? (
                <>Bank reference (RRN): <span className="font-mono">{r.rrn}</span></>
              ) : (
                'Bank reference number will appear here once your bank confirms it.'
              )}
            </p>
          </div>
        ))
      )}
      {refunds.length > 0 && <p className="m-0 mt-2 text-muted">It usually reaches your account in 5–7 working days. If it is late, give your bank the reference number above.</p>}
    </div>
  )
}
