// Mirrors apps/backend/src/modules/wallet/walletMath.js. Used only for the live estimates on the page; the server
// recomputes everything when the order is placed or credits are converted.

/** Credits earned for the money paid on products (shipping and wallet-paid money never count). */
export function creditsForPurchase(productMoneyCents, settings) {
  if (!settings?.enabled) return 0
  const cents = Math.max(0, Math.floor(Number(productMoneyCents) || 0))
  return Math.floor((cents * settings.creditsPer100Rupees) / 10000)
}

/** The most wallet money one order may use: the smaller of the balance and the allowed share of the order. */
export function maxWalletUseCents(totalCents, balanceCents, settings) {
  if (!settings?.enabled) return 0
  const cap = Math.floor((Math.max(0, totalCents) * settings.maxWalletPercent) / 100)
  return Math.max(0, Math.min(cap, Math.max(0, balanceCents)))
}

/** Credits → wallet money in paise. */
export function creditsToCents(credits, settings) {
  return Math.round((credits * 100) / settings.creditsPerRupee)
}

/** The most credits that can be converted now (a whole multiple of the rate, and at least the minimum), or 0. */
export function convertibleCredits(availableCredits, settings) {
  if (!settings?.enabled) return 0
  const usable = availableCredits - (availableCredits % settings.creditsPerRupee)
  return usable >= settings.minConvertCredits ? usable : 0
}
