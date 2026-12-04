// Pure rules for reward credits and wallet money. No database here, so everything is easy to test.
//
// Units: money is in paise ("cents" in this code base: ₹1 = 100). Credits are whole numbers.
//   creditsPer100Rupees  credits earned for every ₹100 paid in money for products
//   creditsPerRupee      credits that make ₹1 of wallet money when converted
//   minConvertCredits    smallest conversion allowed
//   maxWalletPercent     largest share of one order's total that wallet money may pay

export const DEFAULT_WALLET_SETTINGS = Object.freeze({
  enabled: true,
  creditsPer100Rupees: 5,
  creditsPerRupee: 10,
  minConvertCredits: 500,
  maxWalletPercent: 50,
  // Referral rewards (credits). A monthly cap of 0 means no limit.
  referralEnabled: true,
  referralReferrerCredits: 100,
  referralFriendCredits: 100,
  referralMinOrderRupees: 500,
  referralMonthlyCap: 10,
})

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max

/** Fills in missing or invalid values from the defaults. */
export function normalizeWalletSettings(value) {
  const v = value && typeof value === 'object' ? value : {}
  const d = DEFAULT_WALLET_SETTINGS
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : d.enabled,
    creditsPer100Rupees: isInt(v.creditsPer100Rupees, 0, 1000) ? v.creditsPer100Rupees : d.creditsPer100Rupees,
    creditsPerRupee: isInt(v.creditsPerRupee, 1, 10000) ? v.creditsPerRupee : d.creditsPerRupee,
    minConvertCredits: isInt(v.minConvertCredits, 1, 10_000_000) ? v.minConvertCredits : d.minConvertCredits,
    maxWalletPercent: isInt(v.maxWalletPercent, 0, 100) ? v.maxWalletPercent : d.maxWalletPercent,
    referralEnabled: typeof v.referralEnabled === 'boolean' ? v.referralEnabled : d.referralEnabled,
    referralReferrerCredits: isInt(v.referralReferrerCredits, 0, 100000) ? v.referralReferrerCredits : d.referralReferrerCredits,
    referralFriendCredits: isInt(v.referralFriendCredits, 0, 100000) ? v.referralFriendCredits : d.referralFriendCredits,
    referralMinOrderRupees: isInt(v.referralMinOrderRupees, 0, 1_000_000) ? v.referralMinOrderRupees : d.referralMinOrderRupees,
    referralMonthlyCap: isInt(v.referralMonthlyCap, 0, 1000) ? v.referralMonthlyCap : d.referralMonthlyCap,
  }
}

/** Returns the list of problems with an admin's submitted settings (empty when fine). */
export function validateWalletSettingsInput(input) {
  const problems = []
  const v = input ?? {}
  if (v.enabled !== undefined && typeof v.enabled !== 'boolean') problems.push('enabled must be true or false.')
  if (v.creditsPer100Rupees !== undefined && !isInt(v.creditsPer100Rupees, 0, 1000)) problems.push('Credits per ₹100 must be a whole number from 0 to 1000.')
  if (v.creditsPerRupee !== undefined && !isInt(v.creditsPerRupee, 1, 10000)) problems.push('Credits per ₹1 must be a whole number from 1 to 10000.')
  if (v.minConvertCredits !== undefined && !isInt(v.minConvertCredits, 1, 10_000_000)) problems.push('Minimum credits to convert must be a whole number of at least 1.')
  if (v.maxWalletPercent !== undefined && !isInt(v.maxWalletPercent, 0, 100)) problems.push('Maximum wallet share must be a whole number from 0 to 100.')
  if (v.referralEnabled !== undefined && typeof v.referralEnabled !== 'boolean') problems.push('referralEnabled must be true or false.')
  if (v.referralReferrerCredits !== undefined && !isInt(v.referralReferrerCredits, 0, 100000)) problems.push('Referrer credits must be a whole number from 0 to 100000.')
  if (v.referralFriendCredits !== undefined && !isInt(v.referralFriendCredits, 0, 100000)) problems.push('Friend credits must be a whole number from 0 to 100000.')
  if (v.referralMinOrderRupees !== undefined && !isInt(v.referralMinOrderRupees, 0, 1_000_000)) problems.push('Minimum first order must be a whole number of rupees.')
  if (v.referralMonthlyCap !== undefined && !isInt(v.referralMonthlyCap, 0, 1000)) problems.push('Monthly cap must be a whole number from 0 to 1000 (0 means no limit).')
  return problems
}

/** What the admin is really giving away, as a % of the money a customer pays. */
export function effectiveCashbackPercent(settings) {
  return Math.round((settings.creditsPer100Rupees / settings.creditsPerRupee) * 1000) / 1000
}

/** Credits earned for the money paid on products (shipping and wallet-paid money never count). */
export function creditsForPurchase(productMoneyCents, settings) {
  if (!settings.enabled) return 0
  const cents = Math.max(0, Math.floor(Number(productMoneyCents) || 0))
  return Math.floor((cents * settings.creditsPer100Rupees) / 10000)
}

/** The most wallet money one order may use. */
export function maxWalletUseCents(totalCents, balanceCents, settings) {
  if (!settings.enabled) return 0
  const cap = Math.floor((Math.max(0, totalCents) * settings.maxWalletPercent) / 100)
  return Math.max(0, Math.min(cap, Math.max(0, balanceCents)))
}

/** Credits → wallet money. Credits must be a whole multiple of creditsPerRupee so no fraction of a paisa is lost. */
export function creditsToCents(credits, settings) {
  return Math.round((credits * 100) / settings.creditsPerRupee)
}

/** Checks a conversion request. Returns { ok: true, cents } or { ok: false, error }. */
export function checkConversion(credits, availableCredits, settings) {
  if (!settings.enabled) return { ok: false, error: 'Credits are not available right now.' }
  if (!Number.isInteger(credits) || credits <= 0) return { ok: false, error: 'Enter the number of credits to convert.' }
  if (credits < settings.minConvertCredits) return { ok: false, error: `You need to convert at least ${settings.minConvertCredits} credits.` }
  if (credits > availableCredits) return { ok: false, error: 'You do not have that many available credits.' }
  if (credits % settings.creditsPerRupee !== 0) return { ok: false, error: `Credits must be a multiple of ${settings.creditsPerRupee}.` }
  return { ok: true, cents: creditsToCents(credits, settings) }
}
