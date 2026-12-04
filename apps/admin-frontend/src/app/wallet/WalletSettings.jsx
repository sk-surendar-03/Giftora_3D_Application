import { useEffect, useState } from 'react'
import Banner from '../../components/Banner.jsx'
import ReferralList from '../../components/ReferralList.jsx'
import { fetchWalletSettings, updateWalletSettings } from '../../features/wallet/walletAdminApi.js'

function extractError(err) {
  return err.response?.data?.error ?? err.message ?? 'Something went wrong.'
}

const NUMBER_KEYS = [
  'creditsPer100Rupees',
  'creditsPerRupee',
  'minConvertCredits',
  'maxWalletPercent',
  'referralReferrerCredits',
  'referralFriendCredits',
  'referralMinOrderRupees',
  'referralMonthlyCap',
]

function toForm(s) {
  const form = { enabled: s.enabled, referralEnabled: s.referralEnabled }
  for (const k of NUMBER_KEYS) form[k] = String(s[k])
  return form
}

const WALLET_FIELDS = [
  { key: 'creditsPer100Rupees', label: 'Credits earned per ₹100 spent', hint: 'Paid in money for products. Shipping and wallet-paid money never earn credits.', min: 0, max: 1000 },
  { key: 'creditsPerRupee', label: 'Credits that make ₹1', hint: 'Used when a customer converts credits into wallet money (10 means 10 credits = ₹1).', min: 1, max: 10000 },
  { key: 'minConvertCredits', label: 'Minimum credits to convert', hint: 'A customer cannot convert less than this.', min: 1, max: 10000000 },
  { key: 'maxWalletPercent', label: 'Largest share of an order wallet money can pay (%)', hint: 'For example 50 means wallet money pays at most half of one order.', min: 0, max: 100 },
]

const REFERRAL_FIELDS = [
  { key: 'referralReferrerCredits', label: 'Credits for the person who refers', hint: 'Paid when the friend\'s first order is delivered.', min: 0, max: 100000 },
  { key: 'referralFriendCredits', label: 'Credits for the friend', hint: 'A welcome reward, paid at the same time.', min: 0, max: 100000 },
  { key: 'referralMinOrderRupees', label: 'Minimum first order (₹)', hint: 'Money paid for products. Wallet-paid money and shipping do not count.', min: 0, max: 1000000 },
  { key: 'referralMonthlyCap', label: 'Most rewarded friends per person per month', hint: '0 means no limit. Past the limit the friend is still rewarded, but the referrer is not.', min: 0, max: 1000 },
]

function NumberField({ field, value, onChange }) {
  return (
    <div>
      <label className="block text-sm font-medium text-ink mb-1" htmlFor={field.key}>{field.label}</label>
      <input
        id={field.key}
        type="number"
        min={field.min}
        max={field.max}
        step="1"
        value={value}
        onChange={(e) => onChange(field.key, e.target.value)}
        className="w-40 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
      />
      <p className="mt-1 text-xs text-muted">{field.hint}</p>
    </div>
  )
}

export default function WalletSettings() {
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetchWalletSettings()
      .then((s) => setForm(toForm(s)))
      .catch((err) => setError(extractError(err)))
  }, [])

  if (!form) return error ? <Banner tone="error">{error}</Banner> : <p className="text-sm text-muted">Loading…</p>

  const per100 = Number(form.creditsPer100Rupees)
  const perRupee = Number(form.creditsPerRupee)
  const min = Number(form.minConvertCredits)
  const cashback = perRupee > 0 && Number.isFinite(per100) ? Math.round((per100 / perRupee) * 1000) / 1000 : null
  const exampleCredits = Number.isFinite(per100) ? Math.floor((2000 * per100) / 100) : 0
  const refA = Number(form.referralReferrerCredits)
  const refB = Number(form.referralFriendCredits)
  const rupeeOf = (credits) => (perRupee > 0 && Number.isFinite(credits) ? (credits / perRupee).toFixed(2) : '—')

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
      const body = { enabled: form.enabled, referralEnabled: form.referralEnabled }
      for (const k of NUMBER_KEYS) body[k] = Number(form[k])
      setForm(toForm(await updateWalletSettings(body)))
      setSaved(true)
    } catch (err) {
      setError(extractError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-semibold text-ink">Rewards &amp; Wallet</h1>
      <p className="mt-1 text-sm text-muted">
        Customers earn credits on orders, convert them into wallet money, and spend that money on this website. Changes apply to new
        orders and new conversions straight away.
      </p>

      <div className="mt-4 space-y-3">
        <Banner tone="error">{error}</Banner>
        {saved && <Banner tone="success">Saved.</Banner>}
      </div>

      <form onSubmit={handleSave} className="mt-4 space-y-5">
        <div className="space-y-5 rounded-lg border border-line bg-surface p-5">
          <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Credits &amp; wallet</h2>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
            <span>
              <span className="block text-sm font-medium text-ink">Rewards are on</span>
              <span className="block text-xs text-muted">
                When off, no new credits are earned and customers cannot convert credits or use wallet money. Balances are kept.
              </span>
            </span>
          </label>

          {WALLET_FIELDS.map((f) => <NumberField key={f.key} field={f} value={form[f.key]} onChange={set} />)}

          <div className="rounded-md border border-line bg-bg p-4 text-sm">
            <p className="m-0 font-medium text-ink">What this means</p>
            <p className="m-0 mt-1 text-muted">
              Effective cashback: <b className="text-ink">{cashback === null ? '—' : `${cashback}%`}</b> of the money a customer pays for products.
            </p>
            <p className="m-0 mt-1 text-muted">
              A ₹2,000 order earns <b className="text-ink">{exampleCredits} credits</b>
              {perRupee > 0 && <> (worth ₹{(exampleCredits / perRupee).toFixed(2)})</>}. Customers can convert from{' '}
              <b className="text-ink">{Number.isFinite(min) ? min : '—'} credits</b>
              {perRupee > 0 && Number.isFinite(min) && <> (₹{(min / perRupee).toFixed(2)})</>}.
            </p>
          </div>
        </div>

        <div className="space-y-5 rounded-lg border border-line bg-surface p-5">
          <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Referrals</h2>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={form.referralEnabled} onChange={(e) => set('referralEnabled', e.target.checked)} />
            <span>
              <span className="block text-sm font-medium text-ink">Referral rewards are on</span>
              <span className="block text-xs text-muted">
                When off, new sign-ups are not linked to a referrer and no referral rewards are paid. Customers keep their codes.
              </span>
            </span>
          </label>

          {REFERRAL_FIELDS.map((f) => <NumberField key={f.key} field={f} value={form[f.key]} onChange={set} />)}

          <div className="rounded-md border border-line bg-bg p-4 text-sm">
            <p className="m-0 font-medium text-ink">What this means</p>
            <p className="m-0 mt-1 text-muted">
              When a referred friend&apos;s first order of at least ₹{form.referralMinOrderRupees} is delivered, the referrer gets{' '}
              <b className="text-ink">{Number.isFinite(refA) ? refA : '—'} credits</b> (₹{rupeeOf(refA)}) and the friend gets{' '}
              <b className="text-ink">{Number.isFinite(refB) ? refB : '—'} credits</b> (₹{rupeeOf(refB)}).
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </form>

      <ReferralList />
    </div>
  )
}
