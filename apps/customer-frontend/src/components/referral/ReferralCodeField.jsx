import { useEffect, useState } from 'react'
import { lookupReferralCode } from '../../features/referral/referralApi.js'
import { normalizeCode } from '../../features/referral/referralStorage.js'

/** Optional "Referral code" box for the sign-up form. Checks the code as it is typed and says who it belongs to. */
export default function ReferralCodeField({ value, onChange }) {
  const [result, setResult] = useState({ code: '', valid: null, name: '' })
  const code = normalizeCode(value)

  useEffect(() => {
    if (!code) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      lookupReferralCode(code, controller.signal)
        .then((r) => setResult({ code, valid: Boolean(r.valid), name: r.referrerName ?? '' }))
        .catch(() => {
          if (!controller.signal.aborted) setResult({ code, valid: null, name: '' })
        })
    }, 400)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [code])

  const known = code && result.code === code ? result : null
  return (
    <div>
      <label className="block text-[13px] font-semibold text-ink mb-1.5" htmlFor="reg-referral">
        Referral code <span className="font-normal text-muted">(optional)</span>
      </label>
      <input
        id="reg-referral"
        type="text"
        autoCapitalize="characters"
        maxLength={12}
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        placeholder="Got a friend's code?"
        className="h-11 w-full rounded-control border border-line bg-surface px-3.5 text-[14.5px] uppercase tracking-wider text-ink placeholder:normal-case placeholder:tracking-normal placeholder:text-muted focus:border-accent focus:outline-none"
      />
      {known?.valid === true && (
        <span className="mt-1 block text-[12px] font-medium text-[#17683f]">Referred by {known.name}. You both earn rewards after your first order.</span>
      )}
      {known?.valid === false && <span className="mt-1 block text-[12px] text-muted">We could not find that code. You can still sign up without it.</span>}
    </div>
  )
}
