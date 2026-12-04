import api from '../../services/api'

export async function fetchWalletSettings() {
  const { data } = await api.get('/admin/wallet/settings')
  return data.settings
}

export async function updateWalletSettings(body) {
  const { data } = await api.patch('/admin/wallet/settings', body)
  return data.settings
}

/** { user, settings, wallet: { creditsPending, creditsAvailable, creditsDebt, balanceCents }, transactions } */
export async function fetchCustomerWallet(userId) {
  const { data } = await api.get(`/admin/wallet/customers/${userId}`)
  return data
}

export async function adjustCustomerWallet(userId, { credits, balanceCents, note }) {
  const { data } = await api.post(`/admin/wallet/customers/${userId}/adjust`, { credits, balanceCents, note })
  return data.wallet
}

export async function fetchReferrals(status) {
  const { data } = await api.get('/admin/referrals', { params: status ? { status } : {} })
  return data.referrals
}

export async function voidReferral(id, reason) {
  const { data } = await api.post(`/admin/referrals/${id}/void`, { reason })
  return data.referral
}
