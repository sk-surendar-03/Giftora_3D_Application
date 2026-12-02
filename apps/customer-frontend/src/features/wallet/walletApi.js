import api from '../../services/api'

/** The customer's wallet: { settings, wallet: { creditsPending, creditsAvailable, creditsDebt, balanceCents }, transactions }. */
export async function fetchWallet(signal) {
  const { data } = await api.get('/wallet', { signal })
  return data
}

/** The public rules (earn rate, conversion rate, minimum, limit). No login needed. */
export async function fetchWalletSettings(signal) {
  const { data } = await api.get('/wallet/settings', { signal })
  return data.settings
}

export async function convertCredits(credits) {
  const { data } = await api.post('/wallet/convert', { credits })
  return data
}
