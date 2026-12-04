import { useEffect, useState } from 'react'
import Banner from './Banner.jsx'
import { fetchReferrals, voidReferral } from '../features/wallet/walletAdminApi.js'

const STATUSES = [
  ['', 'All'],
  ['JOINED', 'Signed up'],
  ['ORDERED', 'Ordered'],
  ['REWARDED', 'Rewarded'],
  ['VOID', 'Void'],
]

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

/** Every referral: who referred whom, where it stands, and a Void button for anything suspicious. */
export default function ReferralList() {
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)
  const [busyId, setBusyId] = useState(null)

  function load(next = status) {
    setError(null)
    fetchReferrals(next)
      .then(setRows)
      .catch((err) => setError(err.response?.data?.error ?? err.message ?? 'Could not load referrals.'))
  }
  useEffect(() => load(status), [status])

  async function handleVoid(row) {
    const reason = window.prompt(
      row.status === 'REWARDED'
        ? 'Why are you voiding this referral? The credits already paid will be taken back from both customers.'
        : 'Why are you voiding this referral?'
    )
    if (!reason || reason.trim().length < 3) return
    setBusyId(row.id)
    setMessage(null)
    setError(null)
    try {
      await voidReferral(row.id, reason.trim())
      setMessage('Referral voided.')
      load()
    } catch (err) {
      setError(err.response?.data?.error ?? err.message ?? 'Could not void the referral.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">All referrals</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink">
          {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      <div className="mt-3 space-y-2">
        <Banner tone="error">{error}</Banner>
        <Banner tone="success">{message}</Banner>
      </div>

      {!rows && !error && <p className="mt-3 text-sm text-muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="mt-3 text-sm text-muted">No referrals yet.</p>}
      {rows && rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted uppercase">
              <tr>
                <th className="py-1.5 pr-3">Referred by</th>
                <th className="py-1.5 pr-3">Friend</th>
                <th className="py-1.5 pr-3">Status</th>
                <th className="py-1.5 pr-3">Credits (referrer / friend)</th>
                <th className="py-1.5 pr-3">Date</th>
                <th className="py-1.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="py-2 pr-3 text-ink">{r.referrer?.name ?? '—'}<div className="text-xs text-muted">{r.referrer?.email}</div></td>
                  <td className="py-2 pr-3 text-ink">{r.referred?.name ?? '—'}<div className="text-xs text-muted">{r.referred?.email}</div></td>
                  <td className="py-2 pr-3 text-ink whitespace-nowrap">
                    {r.status}
                    {r.status === 'VOID' && r.voidReason && <div className="max-w-[16rem] whitespace-normal text-xs text-muted">{r.voidReason}</div>}
                  </td>
                  <td className="py-2 pr-3 text-ink whitespace-nowrap">{r.status === 'REWARDED' ? `${r.referrerCredits} / ${r.friendCredits}` : '—'}</td>
                  <td className="py-2 pr-3 text-muted whitespace-nowrap">{formatDate(r.createdAt)}</td>
                  <td className="py-2 text-right">
                    {r.status !== 'VOID' && (
                      <button type="button" disabled={busyId === r.id} onClick={() => handleVoid(r)}
                        className="rounded-md border border-line px-3 py-1 text-xs font-medium text-ink hover:bg-bg disabled:opacity-50">
                        {busyId === r.id ? '…' : 'Void'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
