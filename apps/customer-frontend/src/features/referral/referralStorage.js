// A visitor who arrives through a friend's link (?ref=CODE) is remembered in the browser until they sign up, so the code
// is not lost if they browse around first. Browser storage can be blocked, so every call is guarded.
const KEY = 'jas_referral_code'

export function normalizeCode(raw) {
  if (typeof raw !== 'string') return ''
  const code = raw.trim().toUpperCase()
  return /^[A-Z0-9]{4,12}$/.test(code) ? code : ''
}

export function rememberReferralCode(raw) {
  const code = normalizeCode(raw)
  if (!code) return
  try {
    localStorage.setItem(KEY, code)
  } catch {
    // storage unavailable: the code simply is not remembered
  }
}

export function getRememberedReferralCode() {
  try {
    return normalizeCode(localStorage.getItem(KEY) ?? '')
  } catch {
    return ''
  }
}

export function clearRememberedReferralCode() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}
