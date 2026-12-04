function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const STATUS_LABEL = {
  PENDING: 'Waiting for payment',
  SUCCEEDED: 'Paid',
  FAILED: 'Failed or expired',
  REFUNDED: 'Refunded',
}

/** The online payment for an order: how it was paid, the Razorpay ids, refunds, and any problem that needs the admin. */
export default function PaymentInfo({ payment, orderStatus, onRetryRefund, retrying = false }) {
  if (!payment) return null
  const refundFailed = typeof payment.failureReason === 'string' && payment.failureReason.startsWith('Refund failed')
  // A cancelled or refunded order whose money is still held: the refund has not happened (or failed) and can be retried.
  const canRetry = Boolean(onRetryRefund) && payment.provider === 'razorpay' && payment.status === 'SUCCEEDED' && (orderStatus === 'CANCELLED' || orderStatus === 'REFUNDED')
  const row = (label, value) =>
    value ? (
      <div className="flex justify-between gap-4 text-sm">
        <dt className="text-muted">{label}</dt>
        <dd className="text-right text-ink break-all">{value}</dd>
      </div>
    ) : null

  return (
    <div className="rounded-card border border-line bg-surface p-6">
      <h2 className="font-display text-sm font-bold tracking-wider text-muted uppercase mb-3">Payment</h2>
      <dl className="space-y-2">
        {row('Method', payment.provider === 'wallet' ? 'Wallet balance' : payment.method ? `Razorpay · ${payment.method.toUpperCase()}` : 'Razorpay')}
        {row('Status', STATUS_LABEL[payment.status] ?? payment.status)}
        {row('Amount', rupees(payment.amountCents))}
        {row('Paid at', payment.paidAt ? formatDateTime(payment.paidAt) : null)}
        {row('Razorpay payment id', payment.providerRef)}
        {row('Razorpay order id', payment.gatewayOrderId)}
        {row('Refunded', payment.refundedCents > 0 ? rupees(payment.refundedCents) : null)}
        {!refundFailed && payment.status !== 'SUCCEEDED' && row('Note', payment.failureReason)}
      </dl>
      {refundFailed && (
        <p className="mt-3 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          {payment.failureReason}. The money has not gone back to the customer yet. Tap Retry refund below, or refund it from the Razorpay
          dashboard (Payments, then the payment id above).
        </p>
      )}
      {canRetry && (
        <button
          type="button"
          disabled={retrying}
          onClick={onRetryRefund}
          className="mt-3 rounded-md border border-line px-4 py-2 text-sm font-medium text-ink hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50"
        >
          {retrying ? 'Refunding…' : 'Retry refund'}
        </button>
      )}
    </div>
  )
}
