import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth.js'
import { useWallet } from '../features/wallet/useWallet.js'
import { convertCredits } from '../features/wallet/walletApi.js'
import { convertibleCredits, creditsToCents } from '../features/wallet/walletMath.js'
import Button from '../components/ui/Button'

function rupees(cents) {
  return `₹${(cents / 100).toFixed(2)}`
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const TYPE_LABELS = {
  EARN_PENDING: 'Credits earned (unlock after delivery)',
  EARN_AVAILABLE: 'Credits now available',
  EARN_REVERSED: 'Credits removed (order cancelled or returned)',
  CONVERT: 'Credits converted to wallet money',
  ORDER_SPEND: 'Wallet money used on an order',
  ORDER_REFUND: 'Wallet money returned',
  ADMIN_ADJUST: 'Adjustment by JAS 3D Printing',
}

function StatCard({ label, value, hint, accent = false }) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <div className="font-sans text-[12px] font-bold uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className={`mt-2 font-display text-[30px] font-semibold leading-none ${accent ? 'text-accent' : 'text-ink'}`}>{value}</div>
      {hint && <div className="mt-2 text-[12.5px] text-muted">{hint}</div>}
    </div>
  )
}

function Change({ tx }) {
  const parts = []
  if (tx.availableDelta) parts.push({ key: 'a', text: `${tx.availableDelta > 0 ? '+' : '−'}${Math.abs(tx.availableDelta)} credits`, good: tx.availableDelta > 0 })
  if (tx.pendingDelta) parts.push({ key: 'p', text: `${tx.pendingDelta > 0 ? '+' : '−'}${Math.abs(tx.pendingDelta)} pending`, good: tx.pendingDelta > 0 })
  if (tx.balanceDeltaCents) parts.push({ key: 'b', text: `${tx.balanceDeltaCents > 0 ? '+' : '−'}${rupees(Math.abs(tx.balanceDeltaCents))}`, good: tx.balanceDeltaCents > 0 })
  return (
    <div className="text-right text-[13.5px] font-semibold">
      {parts.map((p) => (
        <div key={p.key} className={p.good ? 'text-[#17683f]' : 'text-ink'}>
          {p.text}
        </div>
      ))}
    </div>
  )
}

export default function Wallet() {
  const { isAuthenticated, isLoading: authLoading } = useAuth()
  const wallet = useWallet({ enabled: isAuthenticated })
  const [credits, setCredits] = useState('')
  const [convert, setConvert] = useState({ busy: false, error: null, done: null })

  const settings = wallet.data?.settings
  const w = wallet.data?.wallet
  const maxConvert = settings && w ? convertibleCredits(w.creditsAvailable, settings) : 0

  // Start with the most the customer can convert.
  useEffect(() => {
    if (maxConvert > 0) setCredits((current) => (current === '' ? String(maxConvert) : current))
  }, [maxConvert])

  if (authLoading) {
    return <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center text-sm text-muted">Checking account access…</div>
  }
  if (!isAuthenticated) return <Navigate to="/login" state={{ from: '/wallet' }} replace />
  if (wallet.isLoading) {
    return <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center text-sm text-muted">Loading your wallet…</div>
  }
  if (wallet.error || !settings || !w) {
    return (
      <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center px-4 text-center text-sm text-danger">
        We could not load your wallet right now. Please try again in a moment.
      </div>
    )
  }

  const amount = Number(credits)
  const validAmount = Number.isInteger(amount) && amount >= settings.minConvertCredits && amount <= w.creditsAvailable && amount % settings.creditsPerRupee === 0
  const previewCents = validAmount ? creditsToCents(amount, settings) : 0
  const missing = Math.max(0, settings.minConvertCredits - w.creditsAvailable)

  async function handleConvert() {
    setConvert({ busy: true, error: null, done: null })
    try {
      const result = await convertCredits(amount)
      setConvert({ busy: false, error: null, done: `${result.convertedCredits} credits converted. ${rupees(result.addedCents)} was added to your wallet.` })
      setCredits('')
      wallet.reload()
    } catch (err) {
      setConvert({ busy: false, error: err.response?.data?.error ?? 'Could not convert your credits. Please try again.', done: null })
    }
  }

  return (
    <div className="bg-bg text-ink min-h-[80vh] pb-20">
      <div className="mx-auto max-w-[1100px] px-10 max-[1040px]:px-7 max-[760px]:px-[18px] py-10">
        <div className="pb-6 border-b border-line mb-8">
          <span className="font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent block">Rewards</span>
          <h1 className="font-display text-[40px] max-[760px]:text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] mt-2">My Wallet</h1>
          <p className="mt-2 text-[15px] text-muted max-w-[60ch]">
            Earn credits on every order, turn them into wallet money, and use that money on your next order here.
          </p>
        </div>

        <p className="mb-6 text-[14px] text-muted">
          Want more credits? <Link to="/referral" className="font-semibold text-accent hover:underline">Refer a friend</Link> and you both earn.
        </p>

        {!settings.enabled && (
          <div className="mb-6 rounded-card border border-line bg-alt/60 p-4 text-[13.5px] text-muted">
            Earning and converting credits is paused right now. Your balance is safe and is shown below.
          </div>
        )}

        <div className="grid grid-cols-1 min-[700px]:grid-cols-3 gap-4">
          <StatCard label="Wallet money" value={rupees(w.balanceCents)} hint="Use it at checkout on any order" accent />
          <StatCard label="Available credits" value={w.creditsAvailable} hint={`${settings.creditsPerRupee} credits = ₹1`} />
          <StatCard label="Pending credits" value={w.creditsPending} hint="Unlock when your order is delivered" />
        </div>

        {w.creditsDebt > 0 && (
          <p className="mt-4 rounded-card border border-line bg-alt/60 p-3 text-[13px] text-muted">
            {w.creditsDebt} credits from a returned order are still to be taken back. They will be deducted from the next credits you
            earn.
          </p>
        )}

        <section className="mt-8 rounded-card border border-line bg-surface p-6">
          <h2 className="font-display text-[22px] font-semibold m-0">Convert credits to wallet money</h2>
          <p className="mt-1 text-[13.5px] text-muted">
            {settings.creditsPerRupee} credits = ₹1. You can convert from {settings.minConvertCredits} credits
            {' '}(₹{(settings.minConvertCredits / settings.creditsPerRupee).toFixed(0)}).
          </p>

          {maxConvert > 0 ? (
            <div className="mt-5 flex flex-col gap-4 min-[700px]:flex-row min-[700px]:items-end">
              <label className="block">
                <span className="block text-[13px] font-semibold text-ink mb-1.5">Credits to convert</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={settings.minConvertCredits}
                  max={maxConvert}
                  step={settings.creditsPerRupee}
                  value={credits}
                  onChange={(e) => setCredits(e.target.value)}
                  className="h-11 w-48 rounded-control border border-line bg-bg px-3 text-[15px] text-ink"
                />
              </label>
              <div className="text-[15px]">
                <span className="text-muted">You will get </span>
                <b className="text-[20px] text-accent">{validAmount ? rupees(previewCents) : '—'}</b>
              </div>
              <Button variant="primary" size="md" disabled={!validAmount || convert.busy} onClick={handleConvert}>
                {convert.busy ? 'Converting…' : 'Convert credits'}
              </Button>
              <button
                type="button"
                className="text-[13px] font-semibold text-accent hover:underline text-left"
                onClick={() => setCredits(String(maxConvert))}
              >
                Convert all ({maxConvert})
              </button>
            </div>
          ) : (
            <div className="mt-5">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-alt">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.min(100, Math.round((w.creditsAvailable / settings.minConvertCredits) * 100))}%` }}
                />
              </div>
              <p className="mt-2 text-[13.5px] text-muted">
                {w.creditsAvailable} of {settings.minConvertCredits} credits.{' '}
                {missing > 0 ? `${missing} more to go before you can convert.` : 'You can convert in multiples of ' + settings.creditsPerRupee + '.'}
              </p>
            </div>
          )}

          {convert.done && <p className="mt-4 rounded-control bg-[#e6f4ec] p-3 text-[13px] font-medium text-[#17683f]">{convert.done}</p>}
          {convert.error && <p className="mt-4 rounded-control bg-[#fbe6e2] p-3 text-[13px] font-medium text-danger">{convert.error}</p>}
        </section>

        <section className="mt-8">
          <h2 className="font-display text-[22px] font-semibold m-0 mb-3">How it works</h2>
          <ul className="m-0 list-disc space-y-1.5 pl-5 text-[14px] text-muted">
            <li>You earn {settings.creditsPer100Rupees} credits for every ₹100 you pay for products (not shipping, and not the part paid from your wallet).</li>
            <li>New credits show as Pending and become Available once the order is delivered.</li>
            <li>If an order is cancelled or returned, its credits are removed and any wallet money you used is returned.</li>
            <li>Wallet money works only on this website, up to {settings.maxWalletPercent}% of an order, and cannot be withdrawn as cash.</li>
          </ul>
        </section>

        <section className="mt-8">
          <h2 className="font-display text-[22px] font-semibold m-0 mb-3">History</h2>
          {wallet.data.transactions.length === 0 ? (
            <p className="text-[14px] text-muted">
              Nothing yet. <Link to="/products" className="font-semibold text-accent hover:underline">Place an order</Link> to start earning credits.
            </p>
          ) : (
            <div className="divide-y divide-line rounded-card border border-line bg-surface">
              {wallet.data.transactions.map((tx) => (
                <div key={tx.id} className="flex items-start justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-ink">{TYPE_LABELS[tx.type] ?? tx.type}</div>
                    <div className="mt-0.5 text-[12.5px] text-muted">
                      {formatDate(tx.createdAt)}
                      {tx.note ? ` · ${tx.note}` : ''}
                    </div>
                  </div>
                  <Change tx={tx} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
