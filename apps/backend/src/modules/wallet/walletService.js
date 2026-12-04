import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import {
  DEFAULT_WALLET_SETTINGS,
  normalizeWalletSettings,
  validateWalletSettingsInput,
  creditsForPurchase,
  maxWalletUseCents,
  checkConversion,
} from './walletMath.js'

// Reward credits and wallet money. Every function that changes money takes a `tx` (a Prisma transaction client) so it
// commits or rolls back together with the order it belongs to. Balances only move with atomic "decrement if enough"
// updates, so two requests at once can never spend the same money or credits twice.

const SETTINGS_KEY = 'wallet_settings'

export async function getWalletSettings(db = prisma) {
  const row = await db.setting.findUnique({ where: { key: SETTINGS_KEY } })
  return normalizeWalletSettings(row?.value ?? DEFAULT_WALLET_SETTINGS)
}

export async function updateWalletSettings(input, db = prisma) {
  const problems = validateWalletSettingsInput(input)
  if (problems.length > 0) throw new HttpError(400, problems.join(' '))
  const next = normalizeWalletSettings({ ...(await getWalletSettings(db)), ...input })
  await db.setting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: next }, update: { value: next } })
  return next
}

// Runs `fn` in a transaction. When `db` is already a transaction client (the self-test script), it just uses it.
function inTx(db, fn) {
  return typeof db.$transaction === 'function' ? db.$transaction(fn) : fn(db)
}

export async function ensureWallet(tx, userId) {
  const found = await tx.wallet.findUnique({ where: { userId } })
  if (found) return found
  try {
    return await tx.wallet.create({ data: { userId } })
  } catch (err) {
    if (err.code === 'P2002') return tx.wallet.findUnique({ where: { userId } })
    throw err
  }
}

function log(tx, wallet, { type, orderId = null, pending = 0, available = 0, debt = 0, balance = 0, note = null, createdBy = null }) {
  return tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      userId: wallet.userId,
      type,
      orderId,
      pendingDelta: pending,
      availableDelta: available,
      debtDelta: debt,
      balanceDeltaCents: balance,
      note,
      createdBy,
    },
  })
}

// ───────────────────────── orders ─────────────────────────

/**
 * Before an order is created: how much wallet money it will use and how many credits it will earn.
 * Wallet money counts against the product price first, so credits are earned only on money actually paid for products.
 */
export async function planOrderWallet(tx, userId, { subtotalCents, totalCents, useWallet }) {
  const settings = await getWalletSettings(tx)
  let walletCents = 0
  if (useWallet && settings.enabled) {
    const wallet = await tx.wallet.findUnique({ where: { userId } })
    walletCents = maxWalletUseCents(totalCents, wallet?.balanceCents ?? 0, settings)
  }
  const productMoneyCents = Math.max(0, subtotalCents - walletCents)
  const creditsEarned = creditsForPurchase(productMoneyCents, settings)
  return { walletCents, creditsEarned, creditsStatus: creditsEarned > 0 ? 'PENDING' : 'NONE' }
}

/** Right after the order row is created, inside the same transaction: take the wallet money, lock the credits. */
export async function recordOrderWallet(tx, order) {
  if (!(order.walletCents > 0) && !(order.creditsEarned > 0)) return
  const wallet = await ensureWallet(tx, order.userId)
  if (order.walletCents > 0) {
    const taken = await tx.wallet.updateMany({
      where: { id: wallet.id, balanceCents: { gte: order.walletCents } },
      data: { balanceCents: { decrement: order.walletCents } },
    })
    if (taken.count !== 1) throw new HttpError(409, 'Your wallet balance changed. Please review your order and try again.')
    await log(tx, wallet, { type: 'ORDER_SPEND', orderId: order.id, balance: -order.walletCents, note: `Order ${order.orderNumber}` })
  }
  if (order.creditsEarned > 0) {
    await tx.wallet.update({ where: { id: wallet.id }, data: { creditsPending: { increment: order.creditsEarned } } })
    await log(tx, wallet, { type: 'EARN_PENDING', orderId: order.id, pending: order.creditsEarned, note: `Order ${order.orderNumber}` })
  }
}

/**
 * When an order's status changes (called inside the same transaction as the status update):
 *   DELIVERED          pending credits become available (first paying off any credits owed back)
 *   CANCELLED/REFUNDED the credits are taken back and the wallet money used is returned
 */
export async function settleOrderOnStatusChange(tx, order, nextStatus) {
  const credits = order.creditsEarned ?? 0
  const walletUsed = order.walletCents ?? 0
  if (credits <= 0 && walletUsed <= 0) return
  const note = `Order ${order.orderNumber}`
  const wallet = await ensureWallet(tx, order.userId)

  if (nextStatus === 'DELIVERED') {
    if (order.creditsStatus !== 'PENDING' || credits <= 0) return
    const take = Math.min(credits, wallet.creditsPending)
    const payDebt = Math.min(wallet.creditsDebt, take)
    const available = take - payDebt
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { creditsPending: { decrement: take }, creditsAvailable: { increment: available }, creditsDebt: { decrement: payDebt } },
    })
    await log(tx, wallet, { type: 'EARN_AVAILABLE', orderId: order.id, pending: -take, available, debt: -payDebt, note })
    await tx.order.update({ where: { id: order.id }, data: { creditsStatus: 'AVAILABLE' } })
    return
  }

  if (nextStatus === 'CANCELLED' || nextStatus === 'REFUNDED') {
    if (credits > 0 && (order.creditsStatus === 'PENDING' || order.creditsStatus === 'AVAILABLE')) {
      if (order.creditsStatus === 'PENDING') {
        const take = Math.min(credits, wallet.creditsPending)
        await tx.wallet.update({ where: { id: wallet.id }, data: { creditsPending: { decrement: take } } })
        await log(tx, wallet, { type: 'EARN_REVERSED', orderId: order.id, pending: -take, note })
      } else {
        // Already available (maybe already converted): take what is left, owe the rest against the next credits earned.
        const take = Math.min(credits, wallet.creditsAvailable)
        const owed = credits - take
        await tx.wallet.update({ where: { id: wallet.id }, data: { creditsAvailable: { decrement: take }, creditsDebt: { increment: owed } } })
        await log(tx, wallet, { type: 'EARN_REVERSED', orderId: order.id, available: -take, debt: owed, note })
      }
      await tx.order.update({ where: { id: order.id }, data: { creditsStatus: 'REVOKED' } })
    }
    const back = walletUsed - (order.walletRefundedCents ?? 0)
    if (back > 0) {
      await tx.wallet.update({ where: { id: wallet.id }, data: { balanceCents: { increment: back } } })
      await log(tx, wallet, { type: 'ORDER_REFUND', orderId: order.id, balance: back, note })
      await tx.order.update({ where: { id: order.id }, data: { walletRefundedCents: { increment: back } } })
    }
  }
}

// ───────────────────────── bonus credits (referrals) ─────────────────────────

/** Gives credits that are usable at once (any credits owed back from an earlier return are paid off first). */
export async function grantAvailableCredits(tx, userId, { credits, type, note = null, orderId = null }) {
  if (!(credits > 0)) return
  const wallet = await ensureWallet(tx, userId)
  const payDebt = Math.min(wallet.creditsDebt, credits)
  const available = credits - payDebt
  await tx.wallet.update({ where: { id: wallet.id }, data: { creditsAvailable: { increment: available }, creditsDebt: { decrement: payDebt } } })
  await log(tx, wallet, { type, orderId, available, debt: -payDebt, note })
}

/** Takes credits back. What has already been used cannot go below zero: the rest is owed against the next credits earned. */
export async function reverseAvailableCredits(tx, userId, { credits, type, note = null, orderId = null }) {
  if (!(credits > 0)) return
  const wallet = await ensureWallet(tx, userId)
  const take = Math.min(credits, wallet.creditsAvailable)
  const owed = credits - take
  await tx.wallet.update({ where: { id: wallet.id }, data: { creditsAvailable: { decrement: take }, creditsDebt: { increment: owed } } })
  await log(tx, wallet, { type, orderId, available: -take, debt: owed, note })
}

// ───────────────────────── customer ─────────────────────────

export async function getWalletSummary(userId, { take = 50 } = {}) {
  const [settings, wallet] = await Promise.all([getWalletSettings(), prisma.wallet.findUnique({ where: { userId } })])
  const transactions = wallet
    ? await prisma.walletTransaction.findMany({ where: { walletId: wallet.id }, orderBy: { createdAt: 'desc' }, take })
    : []
  return {
    settings,
    wallet: {
      creditsPending: wallet?.creditsPending ?? 0,
      creditsAvailable: wallet?.creditsAvailable ?? 0,
      creditsDebt: wallet?.creditsDebt ?? 0,
      balanceCents: wallet?.balanceCents ?? 0,
    },
    transactions,
  }
}

/** Turns available credits into wallet money. */
export async function convertCredits(userId, credits, db = prisma) {
  return inTx(db, async (tx) => {
    const settings = await getWalletSettings(tx)
    const wallet = await ensureWallet(tx, userId)
    const check = checkConversion(credits, wallet.creditsAvailable, settings)
    if (!check.ok) throw new HttpError(400, check.error)
    const moved = await tx.wallet.updateMany({
      where: { id: wallet.id, creditsAvailable: { gte: credits } },
      data: { creditsAvailable: { decrement: credits }, balanceCents: { increment: check.cents } },
    })
    if (moved.count !== 1) throw new HttpError(409, 'Your credits changed. Please try again.')
    await log(tx, wallet, { type: 'CONVERT', available: -credits, balance: check.cents, note: `${credits} credits converted` })
    return { convertedCredits: credits, addedCents: check.cents }
  })
}

// ───────────────────────── admin ─────────────────────────

export async function getWalletForAdmin(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } })
  if (!user) throw new HttpError(404, 'Customer not found.')
  const summary = await getWalletSummary(userId, { take: 100 })
  return { user, ...summary }
}

/** A manual change by an admin. A written reason is required and the history keeps who did it. */
export async function adjustWallet(adminId, userId, { credits = 0, balanceCents = 0, note }, db = prisma) {
  const reason = typeof note === 'string' ? note.trim() : ''
  if (reason.length < 3) throw new HttpError(400, 'Please write a reason for this change.')
  if (!Number.isInteger(credits) || !Number.isInteger(balanceCents)) throw new HttpError(400, 'Credits and amount must be whole numbers.')
  if (credits === 0 && balanceCents === 0) throw new HttpError(400, 'Enter credits or an amount to add or remove.')
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw new HttpError(404, 'Customer not found.')
  return inTx(db, async (tx) => {
    const wallet = await ensureWallet(tx, userId)
    const moved = await tx.wallet.updateMany({
      where: {
        id: wallet.id,
        ...(credits < 0 ? { creditsAvailable: { gte: -credits } } : {}),
        ...(balanceCents < 0 ? { balanceCents: { gte: -balanceCents } } : {}),
      },
      data: { creditsAvailable: { increment: credits }, balanceCents: { increment: balanceCents } },
    })
    if (moved.count !== 1) throw new HttpError(400, 'That would take the balance below zero.')
    await log(tx, wallet, { type: 'ADMIN_ADJUST', available: credits, balance: balanceCents, note: reason.slice(0, 255), createdBy: adminId })
    return tx.wallet.findUnique({ where: { id: wallet.id } })
  })
}
