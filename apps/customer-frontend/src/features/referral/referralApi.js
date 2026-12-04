import api from '../../services/api'

/** { code, settings, stats, referrals } for the signed-in customer. */
export async function fetchReferral(signal) {
  const { data } = await api.get('/referral', { signal })
  return data
}

/** Public: { valid, referrerName? } for the sign-up form. */
export async function lookupReferralCode(code, signal) {
  const { data } = await api.get(`/referral/lookup/${encodeURIComponent(code)}`, { signal })
  return data
}
