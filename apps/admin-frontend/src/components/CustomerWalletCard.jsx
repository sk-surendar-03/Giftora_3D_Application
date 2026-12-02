import { useEffect, useState } from 'react'
import Banner from './Banner.jsx'
import { adjustCustomerWallet, fetchCustomerWallet } from '../features/wallet/walletAdminApi.js'

function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

function formatDate(iso) {
  return new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const TYPE_LABELS = {
  EARN_PENDING: 'Credits earned (pending)',
  EARN_AVAILABLE: 'Credits made available',
  EARN_REVERSED: 'Credits removed',
  CONVERT: 'Converted to wallet money',
  ORDER_SPEND: 'Wallet money used on an order',
  ORDER_REFUND: 'Wallet money returned',
  ADMIN_ADJUST: 'Admin adjustment',
}

function change(tx) {
  const parts = []
  if (tx.availableDelta) parts.push(`${tx.availableDelta > 0 ? '+' : '−'}${Math.abs(tx.availableDelta)} credits`)
  if (tx.pendingDelta) parts.push(`${tx.pendingDelta > 0 ? '+' : '−'}${Math.abs(tx.pendingDelta)} pending`)
  if (tx.debtDelta) parts.push(`${tx.debtDelta > 0 ? '+' : '−'}${Math.abs(tx.debtDelta)} owed`)
  if (tx.balanceDeltaCents) parts.push(`${tx.balanceDeltaCents > 0 ? '+' : '−'}${rupees(Math.abs(tx.balanceDeltaCents))}`)
  return parts.join(' · ') || '—'
}

/** A customer's credits and wallet money for the admin: balances, a manual adjustment form, and the full history. */
export default function CustomerWalletCard({ userId }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)
  const [credits, setCredits] = useState('')
  const [rupeesInput, setRupeesInput] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  function load() {
    fetchCustomerWallet(userId)
      .then(setData)
      .catch((err) => setError(err.response?.data?.error ?? err.message ?? 'Could not load the wallet.'))
  }
  useEffect(load, [userId])

  async function handleAdjust(e) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    const creditsNum = credits === '' ? 0 : Number(credits)
    const cents = rupeesInput === '' ? 0 : Math.round(Number(rupeesInput) * 100)
    if (!Number.isInteger(creditsNum) || !Number.isFinite(cents)) {
      setError('Credits must be a whole number and the amount a valid number.')
      return
    }
    setSaving(true)
    try {
      await adjustCustomerWallet(userId, { credits: creditsNum, balanceCents: cents, note })
      setCredits('')
      setRupeesInput('')
      setNote('')
      setMessage('Adjustment saved.')
      load()
    } catch (err) {
      setError(err.response?.data?.error ?? err.message ?? 'Could not save the adjustment.')
    } finally {
      setSaving(false)
    }
  }

  const w = data?.wallet
  return (
    <div className="rounded-lg border border-line bg-surface p-5">
      <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Credits &amp; wallet</h2>
      {!data && !error && <p className="mt-3 text-sm text-muted">Loading…</p>}
      <div className="mt-2 space-y-2">
        <Banner tone="error">{error}</Banner>
        <Banner tone="success">{message}</Banner>
      </div>
      {w && (
        <>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Wallet money</dt><dd className="font-medium text-ink">{rupees(w.balanceCents)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Available credits</dt><dd className="text-ink">{w.creditsAvailable}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Pending credits</dt><dd className="text-ink">{w.creditsPending}</dd></div>
            {w.creditsDebt > 0 && (
              <div className="flex justify-between"><dt className="text-muted">Credits owed back</dt><dd className="text-ink">{w.creditsDebt}</dd></div>
            )}
          </dl>

          <form onSubmit={handleAdjust} className="mt-4 space-y-2 border-t border-line pt-4">
            <p className="m-0 text-xs font-semibold text-ink">Adjust (use a minus sign to remove)</p>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="1" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="Credits"
                className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink" />
              <input type="number" step="0.01" value={rupeesInput} onChange={(e) => setRupeesInput(e.target.value)} placeholder="₹ amount"
                className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink" />
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (required, kept in the history)" maxLength={255}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink" />
            <button type="submit" disabled={saving}
              className="w-full rounded-md border border-line px-4 py-2 text-sm font-medium text-ink hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? 'Saving…' : 'Save adjustment'}
            </button>
          </form>

          <div className="mt-4 border-t border-line pt-4">
            <p className="m-0 mb-2 text-xs font-semibold text-ink">History</p>
            {data.transactions.length === 0 ? (
              <p className="text-sm text-muted">No activity yet.</p>
            ) : (
              <ul className="m-0 max-h-72 list-none space-y-2 overflow-y-auto p-0 text-xs">
                {data.transactions.map((tx) => (
                  <li key={tx.id} className="rounded-md border border-line p-2">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-ink">{TYPE_LABELS[tx.type] ?? tx.type}</span>
                      <span className="whitespace-nowrap text-ink">{change(tx)}</span>
                    </div>
                    <div className="mt-0.5 text-muted">{formatDate(tx.createdAt)}{tx.note ? ` · ${tx.note}` : ''}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
