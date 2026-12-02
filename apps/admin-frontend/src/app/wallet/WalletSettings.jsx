import { useEffect, useState } from 'react'
import Banner from '../../components/Banner.jsx'
import { fetchWalletSettings, updateWalletSettings } from '../../features/wallet/walletAdminApi.js'

function extractError(err) {
  return err.response?.data?.error ?? err.message ?? 'Something went wrong.'
}

const FIELDS = [
  { key: 'creditsPer100Rupees', label: 'Credits earned per ₹100 spent', hint: 'Paid in money for products. Shipping and wallet-paid money never earn credits.', min: 0, max: 1000 },
  { key: 'creditsPerRupee', label: 'Credits that make ₹1', hint: 'Used when a customer converts credits into wallet money (10 means 10 credits = ₹1).', min: 1, max: 10000 },
  { key: 'minConvertCredits', label: 'Minimum credits to convert', hint: 'A customer cannot convert less than this.', min: 1, max: 10000000 },
  { key: 'maxWalletPercent', label: 'Largest share of an order wallet money can pay (%)', hint: 'For example 50 means wallet money pays at most half of one order.', min: 0, max: 100 },
]

export default function WalletSettings() {
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetchWalletSettings()
      .then((s) => setForm({ enabled: s.enabled, creditsPer100Rupees: String(s.creditsPer100Rupees), creditsPerRupee: String(s.creditsPerRupee), minConvertCredits: String(s.minConvertCredits), maxWalletPercent: String(s.maxWalletPercent) }))
      .catch((err) => setError(extractError(err)))
  }, [])

  if (!form) return error ? <Banner tone="error">{error}</Banner> : <p className="text-sm text-muted">Loading…</p>

  const per100 = Number(form.creditsPer100Rupees)
  const perRupee = Number(form.creditsPerRupee)
  const min = Number(form.minConvertCredits)
  const cashback = perRupee > 0 && Number.isFinite(per100) ? Math.round((per100 / perRupee) * 1000) / 1000 : null
  const exampleCredits = Number.isFinite(per100) ? Math.floor((2000 * per100) / 100) : 0

  function set(key, value) {
    setSaved(false)
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function handleSave(e) {
    e.preventDefault()
    setError(null)
    setSaved(false)
    setSaving(true)
    try {
      const next = await updateWalletSettings({
        enabled: form.enabled,
        creditsPer100Rupees: Number(form.creditsPer100Rupees),
        creditsPerRupee: Number(form.creditsPerRupee),
        minConvertCredits: Number(form.minConvertCredits),
        maxWalletPercent: Number(form.maxWalletPercent),
      })
      setForm({ enabled: next.enabled, creditsPer100Rupees: String(next.creditsPer100Rupees), creditsPerRupee: String(next.creditsPerRupee), minConvertCredits: String(next.minConvertCredits), maxWalletPercent: String(next.maxWalletPercent) })
      setSaved(true)
    } catch (err) {
      setError(extractError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold text-ink">Rewards &amp; Wallet</h1>
      <p className="mt-1 text-sm text-muted">
        Customers earn credits on orders, convert them into wallet money, and spend that money on this website. Changes apply to new
        orders and new conversions straight away.
      </p>

      <div className="mt-4 space-y-3">
        <Banner tone="error">{error}</Banner>
        {saved && <Banner tone="success">Saved.</Banner>}
      </div>

      <form onSubmit={handleSave} className="mt-4 space-y-5 rounded-lg border border-line bg-surface p-5">
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          <span>
            <span className="block text-sm font-medium text-ink">Rewards are on</span>
            <span className="block text-xs text-muted">
              When off, no new credits are earned and customers cannot convert credits or use wallet money. Balances are kept.
            </span>
          </span>
        </label>

        {FIELDS.map((f) => (
          <div key={f.key}>
            <label className="block text-sm font-medium text-ink mb-1" htmlFor={f.key}>{f.label}</label>
            <input
              id={f.key}
              type="number"
              min={f.min}
              max={f.max}
              step="1"
              value={form[f.key]}
              onChange={(e) => set(f.key, e.target.value)}
              className="w-40 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
            />
            <p className="mt-1 text-xs text-muted">{f.hint}</p>
          </div>
        ))}

        <div className="rounded-md border border-line bg-bg p-4 text-sm">
          <p className="m-0 font-medium text-ink">What this means</p>
          <p className="m-0 mt-1 text-muted">
            Effective cashback: <b className="text-ink">{cashback === null ? '—' : `${cashback}%`}</b> of the money a customer pays for
            products.
          </p>
          <p className="m-0 mt-1 text-muted">
            A ₹2,000 order earns <b className="text-ink">{exampleCredits} credits</b>
            {perRupee > 0 && <> (worth ₹{(exampleCredits / perRupee).toFixed(2)})</>}. Customers can convert from{' '}
            <b className="text-ink">{Number.isFinite(min) ? min : '—'} credits</b>
            {perRupee > 0 && Number.isFinite(min) && <> (₹{(min / perRupee).toFixed(2)})</>}.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </form>
    </div>
  )
}
