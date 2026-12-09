import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth.js'
import { useReferral } from '../features/referral/useReferral.js'
import { buildReferralLink, buildShareMessage, whatsappShareUrl } from '../features/referral/shareLink.js'
import Button from '../components/ui/Button'

const STATUS = {
  JOINED: { label: 'Signed up', note: 'Waiting for their first order', tone: 'text-muted' },
  ORDERED: { label: 'Ordered', note: 'Your reward arrives once it is delivered', tone: 'text-accent' },
  REWARDED: { label: 'Rewarded', note: '', tone: 'text-[#17683f]' },
  VOID: { label: 'Not eligible', note: '', tone: 'text-muted' },
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <div className="font-sans text-[12px] font-bold uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="mt-2 font-display text-[30px] font-semibold leading-none text-ink">{value}</div>
      {hint && <div className="mt-2 text-[12.5px] text-muted">{hint}</div>}
    </div>
  )
}

export default function Referral() {
  const { isAuthenticated, isLoading: authLoading } = useAuth()
  const referral = useReferral({ enabled: isAuthenticated })
  const [copied, setCopied] = useState(null)

  if (authLoading) return <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center text-sm text-muted">Checking account access…</div>
  if (!isAuthenticated) return <Navigate to="/login" state={{ from: '/referral' }} replace />
  if (referral.isLoading) return <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center text-sm text-muted">Loading…</div>
  if (referral.error || !referral.data) {
    return (
      <div className="bg-bg text-ink min-h-[70vh] flex items-center justify-center px-4 text-center text-sm text-danger">
        We could not load your referral details right now. Please try again in a moment.
      </div>
    )
  }

  const { code, settings, stats, referrals } = referral.data
  const link = buildReferralLink(code)
  const message = buildShareMessage(code, settings.friendCredits)
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const rupeeValue = (credits) => (credits / settings.creditsPerRupee).toFixed(0)

  async function copy(text, which) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      window.prompt('Copy this:', text)
    }
  }

  return (
    <div className="bg-bg text-ink min-h-[80vh] pb-20">
      <div className="mx-auto max-w-[1100px] px-10 max-[1041px]:px-7 max-[761px]:px-[18px] py-10">
        <div className="pb-6 border-b border-line mb-8">
          <span className="font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent block">Refer &amp; earn</span>
          <h1 className="font-display text-[40px] max-[761px]:text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] mt-2">
            Share the gift, get rewarded
          </h1>
          <p className="mt-2 text-[15px] text-muted max-w-[62ch]">
            When a friend you refer gets their first order, you get <b className="text-ink">{settings.referrerCredits} credits</b> (₹{rupeeValue(settings.referrerCredits)}) and
            they get <b className="text-ink">{settings.friendCredits} credits</b> (₹{rupeeValue(settings.friendCredits)}).
          </p>
        </div>

        {!settings.enabled && (
          <div className="mb-6 rounded-card border border-line bg-alt/60 p-4 text-[13.5px] text-muted">
            Referral rewards are paused right now. Your code and history are safe.
          </div>
        )}

        <section className="rounded-card border border-line bg-surface p-6">
          <div className="font-sans text-[12px] font-bold uppercase tracking-[0.12em] text-muted">Your referral code</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="rounded-control border border-dashed border-accent/60 bg-bg px-4 py-2 font-display text-[28px] font-semibold tracking-[0.2em] text-accent">{code}</span>
            <Button variant="secondary" size="sm" onClick={() => copy(code, 'code')}>{copied === 'code' ? 'Copied ✓' : 'Copy code'}</Button>
          </div>

          <div className="mt-5 font-sans text-[12px] font-bold uppercase tracking-[0.12em] text-muted">Your link</div>
          <div className="mt-2 flex flex-col gap-3 min-[700px]:flex-row min-[700px]:items-center">
            <input readOnly value={link} onFocus={(e) => e.target.select()} className="h-11 flex-1 rounded-control border border-line bg-bg px-3 text-[12.5px] text-ink min-[700px]:text-[14px]" />
            <Button variant="secondary" size="sm" onClick={() => copy(link, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</Button>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <a href={whatsappShareUrl(message)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center rounded-control bg-[#25D366] px-5 text-[14px] font-semibold text-[#06361b] hover:opacity-90">
              Share on WhatsApp
            </a>
            {canNativeShare && (
              <Button variant="primary" size="md" onClick={() => navigator.share({ title: 'JAS 3D Printing', text: message, url: link }).catch(() => {})}>
                Share…
              </Button>
            )}
          </div>
        </section>

        <div className="mt-6 grid grid-cols-2 min-[900px]:grid-cols-4 gap-4">
          <Stat label="Friends joined" value={stats.joined} />
          <Stat label="Friends ordered" value={stats.ordered} />
          <Stat label="Credits earned" value={stats.creditsEarned} hint={`≈ ₹${rupeeValue(stats.creditsEarned)}`} />
          <Stat label="Credits coming" value={stats.creditsComing} hint="After their orders arrive" />
        </div>
        <p className="mt-3 text-[13px] text-muted">
          Credits go into <Link to="/wallet" className="font-semibold text-accent hover:underline">My Wallet</Link>, where you can turn them into wallet money for your next order.
        </p>

        <section className="mt-8">
          <h2 className="font-display text-[22px] font-semibold m-0 mb-3">How it works</h2>
          <ol className="m-0 grid list-none gap-3 p-0 min-[800px]:grid-cols-3">
            {[
              ['1', 'Share your link', 'Send your link or code to a friend on WhatsApp or anywhere else.'],
              ['2', 'They sign up and order', `Their first order must be at least ₹${settings.minOrderRupees}.`],
              ['3', 'You both get credits', 'Once their order is delivered, the credits land in both wallets.'],
            ].map(([n, title, text]) => (
              <li key={n} className="rounded-card border border-line bg-surface p-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-accent/30 bg-accent/15 font-display font-bold text-accent">{n}</div>
                <div className="mt-3 text-[15px] font-semibold text-ink">{title}</div>
                <div className="mt-1 text-[13.5px] text-muted">{text}</div>
              </li>
            ))}
          </ol>
          <ul className="m-0 mt-4 list-disc space-y-1.5 pl-5 text-[13.5px] text-muted">
            <li>Only new customers count, and only for their first order.</li>
            <li>If that order is cancelled or returned, the reward is cancelled too.</li>
            <li>Referring yourself, or someone at your own phone number or address, does not earn rewards.</li>
          </ul>
        </section>

        <section className="mt-8">
          <h2 className="font-display text-[22px] font-semibold m-0 mb-3">Your friends</h2>
          {referrals.length === 0 ? (
            <p className="text-[14px] text-muted">No friends yet. Share your link to get started.</p>
          ) : (
            <div className="divide-y divide-line rounded-card border border-line bg-surface">
              {referrals.map((r) => {
                const s = STATUS[r.status] ?? STATUS.JOINED
                return (
                  <div key={r.id} className="flex items-start justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-ink">{r.name}</div>
                      <div className="mt-0.5 text-[12.5px] text-muted">
                        Joined {formatDate(r.createdAt)}
                        {s.note ? ` · ${s.note}` : ''}
                      </div>
                    </div>
                    <div className={`text-right text-[13.5px] font-semibold ${s.tone}`}>
                      {s.label}
                      {r.status === 'REWARDED' && r.rewardCredits > 0 && <div>+{r.rewardCredits} credits</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
