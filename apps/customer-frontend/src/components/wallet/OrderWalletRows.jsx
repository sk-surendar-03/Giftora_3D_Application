function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

/** Extra rows for an order's cost breakdown: wallet money used, what is left to pay, and the credits it earns. */
export default function OrderWalletRows({ order }) {
  const walletCents = order?.walletCents ?? 0
  if (walletCents <= 0) return null
  return (
    <>
      <div className="flex justify-between text-muted">
        <span>Wallet balance used</span>
        <span className="font-semibold text-[#17683f]">− {rupees(walletCents)}</span>
      </div>
      <div className="flex justify-between text-muted">
        <span>To pay</span>
        <span className="font-semibold text-ink">{rupees(Math.max(0, order.totalCents - walletCents))}</span>
      </div>
    </>
  )
}

/** A one-line note under the breakdown about the credits this order earns. */
export function OrderCreditsNote({ order }) {
  const credits = order?.creditsEarned ?? 0
  if (credits <= 0) return null
  const status = order.creditsStatus
  if (status === 'REVOKED') return null
  const text =
    status === 'AVAILABLE'
      ? `${credits} credits from this order are now available in your wallet.`
      : `You earn ${credits} credits with this order. They become available to convert once it is delivered.`
  return <p className="m-0 mt-3 text-[12.5px] text-muted">{text}</p>
}
