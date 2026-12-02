function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

/**
 * Checkout: "Use wallet balance" switch and the credits this order will earn.
 * Shows nothing when the wallet feature is off, or when there is nothing to use and nothing to earn.
 */
export default function WalletCheckoutOption({ settings, balanceCents, maxUseCents, checked, onChange, earnCredits }) {
  if (!settings?.enabled) return null
  const canUse = balanceCents > 0 && maxUseCents > 0
  if (!canUse && !(earnCredits > 0)) return null

  return (
    <div className="mt-4 rounded-card border border-line bg-alt/60 p-4 text-[13.5px]">
      {canUse && (
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[#D9AE4E]"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span>
            <span className="block font-semibold text-ink">Use my wallet balance ({rupees(balanceCents)})</span>
            <span className="block text-muted">
              {checked
                ? `${rupees(maxUseCents)} will be taken from your wallet.`
                : `This order can use up to ${rupees(maxUseCents)} (at most ${settings.maxWalletPercent}% of the order).`}
            </span>
          </span>
        </label>
      )}
      {earnCredits > 0 && (
        <p className={`m-0 text-muted ${canUse ? 'mt-3 border-t border-line pt-3' : ''}`}>
          You will earn <span className="font-semibold text-accent">{earnCredits} credits</span> with this order. They become
          available to convert once it is delivered.
        </p>
      )}
    </div>
  )
}
