import { randomInt } from 'node:crypto'
import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import { getWalletSettings, grantAvailableCredits, reverseAvailableCredits } from '../wallet/walletService.js'

// Referrals. A customer shares a code; a friend signs up with it; when the friend's FIRST qualifying order is delivered,
// both get bonus credits (the same credits as the wallet, available at once because the order is already delivered).
//
//   JOINED    the friend signed up with the code
//   ORDERED   the friend placed a first order of at least the minimum value
//   REWARDED  that order was delivered: both sides got their credits
//   VOID      cancelled, returned, flagged as the same person, or voided by an admin

// No 0/O/1/I/L so a code is easy to read out and type.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 8

export function generateReferralCode() {
  let code = ''
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return code
}

export function normalizeReferralCode(raw) {
  if (typeof raw !== 'string') return null
  const code = raw.trim().toUpperCase()
  return /^[A-Z0-9]{4,12}$/.test(code) ? code : null
}

const digits = (v) => String(v ?? '').replace(/\D/g, '').slice(-10)
const addressKey = (a) => `${a?.line1 ?? ''}${a?.postalCode ?? ''}`.toLowerCase().replace(/[^a-z0-9]/g, '')

/** "Arjun Kumar" → "Arjun K." so a friend's full name is not shown to the person who referred them. */
export function shortName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'A friend'
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

/** The customer's own code, made the first time it is needed. */
export async function getOrCreateReferralCode(db, userId) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { referralCode: true } })
  if (!user) throw new HttpError(404, 'Customer not found.')
  if (user.referralCode) return user.referralCode
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateReferralCode()
    try {
      await db.user.update({ where: { id: userId }, data: { referralCode: code } })
      return code
    } catch (err) {
      if (err.code !== 'P2002') throw err // a rare clash with another customer's code: try a new one
    }
  }
  throw new HttpError(500, 'Could not create your referral code. Please try again.')
}

/** Public: is this a real code, and whose? (first name only). Used on the sign-up form. */
export async function lookupReferrer(rawCode, db = prisma) {
  const code = normalizeReferralCode(rawCode)
  if (!code) return { valid: false }
  const settings = await getWalletSettings(db)
  if (!settings.referralEnabled) return { valid: false }
  const referrer = await db.user.findUnique({ where: { referralCode: code }, select: { name: true, isActive: true } })
  if (!referrer || !referrer.isActive) return { valid: false }
  return { valid: true, referrerName: String(referrer.name).trim().split(/\s+/)[0] }
}

// ───────────────────────── sign-up ─────────────────────────

/** When an account is created with a code: remember who referred it. Never blocks sign-up (the caller catches errors). */
export async function linkReferral(tx, newUser, rawCode) {
  const code = normalizeReferralCode(rawCode)
  if (!code) return null
  const settings = await getWalletSettings(tx)
  if (!settings.referralEnabled) return null
  const referrer = await tx.user.findUnique({ where: { referralCode: code } })
  if (!referrer || referrer.id === newUser.id || !referrer.isActive) return null
  if (digits(referrer.phone) && digits(referrer.phone) === digits(newUser.phone)) return null // the same person
  await tx.user.update({ where: { id: newUser.id }, data: { referredByUserId: referrer.id } })
  return tx.referral.create({ data: { referrerId: referrer.id, referredId: newUser.id, code } })
}

// ───────────────────────── orders ─────────────────────────

/** Right after a friend's order is created: does it count as their qualifying first order? */
export async function considerOrderForReferral(tx, order) {
  const settings = await getWalletSettings(tx)
  if (!settings.referralEnabled) return null
  const referral = await tx.referral.findUnique({ where: { referredId: order.userId } })
  if (!referral || referral.status !== 'JOINED') return null

  const paidForProductsCents = Math.max(0, (order.subtotalCents ?? 0) - (order.walletCents ?? 0))
  if (paidForProductsCents < settings.referralMinOrderRupees * 100) return null // too small; a later order can still qualify

  // Referring yourself under another account: the same phone or delivery address as the referrer.
  const referrer = await tx.user.findUnique({ where: { id: referral.referrerId }, select: { phone: true } })
  const ship = order.shippingAddress ?? {}
  const referrerAddresses = await tx.address.findMany({ where: { userId: referral.referrerId } })
  const samePhone = digits(ship.phone) && (digits(ship.phone) === digits(referrer?.phone) || referrerAddresses.some((a) => digits(a.phone) === digits(ship.phone)))
  const sameAddress = addressKey(ship).length > 6 && referrerAddresses.some((a) => addressKey(a) === addressKey(ship))
  if (samePhone || sameAddress) {
    return tx.referral.update({ where: { id: referral.id }, data: { status: 'VOID', voidReason: 'Same phone number or address as the person who referred them.' } })
  }
  return tx.referral.update({ where: { id: referral.id }, data: { status: 'ORDERED', orderId: order.id } })
}

function startOfMonth(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

/** The qualifying order was delivered: pay both sides (the referrer's reward respects the monthly cap). */
export async function rewardReferralOnDelivery(tx, order, now = new Date()) {
  const referral = await tx.referral.findUnique({ where: { referredId: order.userId } })
  if (!referral || referral.status !== 'ORDERED' || referral.orderId !== order.id) return null
  const settings = await getWalletSettings(tx)

  let referrerCredits = settings.referralReferrerCredits
  if (settings.referralMonthlyCap > 0) {
    const rewardedThisMonth = await tx.referral.count({
      where: { referrerId: referral.referrerId, status: 'REWARDED', rewardedAt: { gte: startOfMonth(now) } },
    })
    if (rewardedThisMonth >= settings.referralMonthlyCap) referrerCredits = 0
  }
  const friendCredits = settings.referralFriendCredits

  if (referrerCredits > 0) await grantAvailableCredits(tx, referral.referrerId, { credits: referrerCredits, type: 'REFERRAL_BONUS', note: 'A friend you referred received their first order', orderId: order.id })
  if (friendCredits > 0) await grantAvailableCredits(tx, referral.referredId, { credits: friendCredits, type: 'REFERRAL_BONUS', note: 'Welcome reward for your first order', orderId: order.id })
  return tx.referral.update({ where: { id: referral.id }, data: { status: 'REWARDED', referrerCredits, friendCredits, rewardedAt: now } })
}

/** The qualifying order was cancelled or refunded. */
export async function undoReferralForOrder(tx, order, nextStatus) {
  const referral = await tx.referral.findUnique({ where: { referredId: order.userId } })
  if (!referral || referral.orderId !== order.id) return null

  if (referral.status === 'ORDERED') {
    // Not delivered yet: the friend can still qualify with another order.
    return tx.referral.update({ where: { id: referral.id }, data: { status: 'JOINED', orderId: null } })
  }
  if (referral.status === 'REWARDED' && nextStatus === 'REFUNDED') {
    await reverseRewards(tx, referral, 'First order was refunded.')
    return tx.referral.update({ where: { id: referral.id }, data: { status: 'VOID', voidReason: 'The first order was refunded.' } })
  }
  return null
}

async function reverseRewards(tx, referral, note) {
  if (referral.referrerCredits > 0) await reverseAvailableCredits(tx, referral.referrerId, { credits: referral.referrerCredits, type: 'REFERRAL_REVERSED', note, orderId: referral.orderId })
  if (referral.friendCredits > 0) await reverseAvailableCredits(tx, referral.referredId, { credits: referral.friendCredits, type: 'REFERRAL_REVERSED', note, orderId: referral.orderId })
}

/** Called by the order service when an order's status changes. Never blocks the status change. */
export async function settleReferralOnStatusChange(tx, order, nextStatus) {
  try {
    if (nextStatus === 'DELIVERED') await rewardReferralOnDelivery(tx, order)
    else if (nextStatus === 'CANCELLED' || nextStatus === 'REFUNDED') await undoReferralForOrder(tx, order, nextStatus)
  } catch (err) {
    console.error('[referral] could not update the referral for order', order.id, '-', err?.message || err)
  }
}

// ───────────────────────── customer page ─────────────────────────

export async function getReferralSummary(userId) {
  const [code, settings, referrals] = await Promise.all([
    getOrCreateReferralCode(prisma, userId),
    getWalletSettings(),
    prisma.referral.findMany({ where: { referrerId: userId }, orderBy: { createdAt: 'desc' }, take: 200 }),
  ])
  const users = referrals.length
    ? await prisma.user.findMany({ where: { id: { in: referrals.map((r) => r.referredId) } }, select: { id: true, name: true } })
    : []
  const nameOf = new Map(users.map((u) => [u.id, shortName(u.name)]))
  const live = referrals.filter((r) => r.status !== 'VOID')
  return {
    code,
    settings: {
      enabled: settings.referralEnabled,
      referrerCredits: settings.referralReferrerCredits,
      friendCredits: settings.referralFriendCredits,
      minOrderRupees: settings.referralMinOrderRupees,
      creditsPerRupee: settings.creditsPerRupee,
    },
    stats: {
      joined: live.length,
      ordered: live.filter((r) => r.status === 'ORDERED' || r.status === 'REWARDED').length,
      rewarded: live.filter((r) => r.status === 'REWARDED').length,
      creditsEarned: referrals.filter((r) => r.status === 'REWARDED').reduce((sum, r) => sum + r.referrerCredits, 0),
      creditsComing: live.filter((r) => r.status === 'ORDERED').length * settings.referralReferrerCredits,
    },
    referrals: referrals.map((r) => ({
      id: r.id,
      name: nameOf.get(r.referredId) ?? 'A friend',
      status: r.status,
      rewardCredits: r.referrerCredits,
      createdAt: r.createdAt,
    })),
  }
}

// ───────────────────────── admin ─────────────────────────

export async function listReferralsForAdmin({ status, take = 100 } = {}) {
  const referrals = await prisma.referral.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take })
  const ids = [...new Set(referrals.flatMap((r) => [r.referrerId, r.referredId]))]
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : []
  const byId = new Map(users.map((u) => [u.id, u]))
  return referrals.map((r) => ({
    ...r,
    referrer: byId.get(r.referrerId) ?? null,
    referred: byId.get(r.referredId) ?? null,
  }))
}

/** An admin cancels a referral. If it was already rewarded, the credits are taken back from both people. */
export async function voidReferral(referralId, reason) {
  const why = typeof reason === 'string' ? reason.trim() : ''
  if (why.length < 3) throw new HttpError(400, 'Please write a reason.')
  return prisma.$transaction(async (tx) => {
    const referral = await tx.referral.findUnique({ where: { id: referralId } })
    if (!referral) throw new HttpError(404, 'Referral not found.')
    if (referral.status === 'VOID') throw new HttpError(400, 'This referral is already void.')
    if (referral.status === 'REWARDED') await reverseRewards(tx, referral, `Referral voided: ${why}`.slice(0, 255))
    return tx.referral.update({ where: { id: referralId }, data: { status: 'VOID', voidReason: why.slice(0, 255) } })
  })
}
