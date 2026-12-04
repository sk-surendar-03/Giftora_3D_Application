// Checks the credits and wallet rules against the REAL database, then undoes everything.
//
//   cd apps/backend && node src/scripts/walletSelfTest.js
//
// Everything runs inside ONE database transaction that is rolled back at the end, so no customer, wallet, order or
// history row is left behind and no real customer is touched. It tests the SQL itself (atomic "decrement if enough"
// updates, the new columns, the foreign keys), which the unit tests with an in-memory stand-in cannot.
import 'dotenv/config'
import { prisma } from '../config/db.js'
import {
  planOrderWallet,
  recordOrderWallet,
  settleOrderOnStatusChange,
  convertCredits,
  adjustWallet,
  ensureWallet,
} from '../modules/wallet/walletService.js'
import {
  getOrCreateReferralCode,
  linkReferral,
  considerOrderForReferral,
  rewardReferralOnDelivery,
  settleReferralOnStatusChange,
} from '../modules/referral/referralService.js'

class Rollback extends Error {}
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function newOrder(tx, userId, label, { subtotalCents, useWallet }) {
  const plan = await planOrderWallet(tx, userId, { subtotalCents, totalCents: subtotalCents, useWallet })
  const order = await tx.order.create({
    data: {
      orderNumber: `SELFTEST-${label}-${Date.now()}`,
      userId,
      shippingAddress: {},
      subtotalCents,
      totalCents: subtotalCents,
      ...plan,
    },
  })
  await recordOrderWallet(tx, order)
  return order
}

async function run(tx) {
  const user = await tx.user.create({
    data: { email: `wallet-selftest-${Date.now()}@example.invalid`, passwordHash: 'x', name: 'Wallet self-test' },
  })
  const w = () => tx.wallet.findUnique({ where: { userId: user.id } })

  // 1. An admin gives 600 credits; the customer converts 500 of them (10 credits = ₹1).
  await adjustWallet('self-test', user.id, { credits: 600, note: 'self-test' }, tx)
  const converted = await convertCredits(user.id, 500, tx)
  let wallet = await w()
  check('convert 500 credits → ₹50', converted.addedCents === 5000 && wallet.creditsAvailable === 100 && wallet.balanceCents === 5000, JSON.stringify(wallet))

  // 2. An order that uses the wallet: ₹550 order, wallet pays ₹50, credits only on the ₹500 paid in money (25).
  const order1 = await newOrder(tx, user.id, 'A', { subtotalCents: 55000, useWallet: true })
  wallet = await w()
  check('order uses ₹50 wallet money and earns 25 pending credits', order1.walletCents === 5000 && order1.creditsEarned === 25 && wallet.balanceCents === 0 && wallet.creditsPending === 25, JSON.stringify({ order1: [order1.walletCents, order1.creditsEarned], wallet }))

  // 3. Cancelling it returns the money and removes the credits.
  await settleOrderOnStatusChange(tx, order1, 'CANCELLED')
  wallet = await w()
  const after1 = await tx.order.findUnique({ where: { id: order1.id } })
  check('cancel returns ₹50 and removes the credits', wallet.balanceCents === 5000 && wallet.creditsPending === 0 && after1.walletRefundedCents === 5000 && after1.creditsStatus === 'REVOKED', JSON.stringify({ wallet, after1 }))

  // 4. A delivered order turns pending credits into available ones.
  const order2 = await newOrder(tx, user.id, 'B', { subtotalCents: 200000, useWallet: false })
  await settleOrderOnStatusChange(tx, order2, 'DELIVERED')
  wallet = await w()
  check('delivery makes 100 credits available', order2.creditsEarned === 100 && wallet.creditsPending === 0 && wallet.creditsAvailable === 200, JSON.stringify(wallet))

  // 5. A refund after delivery takes the credits back again.
  const delivered2 = await tx.order.findUnique({ where: { id: order2.id } })
  await settleOrderOnStatusChange(tx, delivered2, 'REFUNDED')
  wallet = await w()
  check('refund after delivery takes the 100 credits back', wallet.creditsAvailable === 100 && wallet.creditsDebt === 0, JSON.stringify(wallet))

  // 6. The balance can never be overspent: a stale plan is refused by the database guard.
  const current = await ensureWallet(tx, user.id)
  const fake = { id: 'self-test-order', orderNumber: 'SELFTEST-C', userId: user.id, walletCents: current.balanceCents + 100, creditsEarned: 0 }
  let refused = false
  try {
    await recordOrderWallet(tx, fake)
  } catch (err) {
    refused = err.status === 409 || err.statusCode === 409
  }
  wallet = await w()
  check('spending more than the balance is refused and changes nothing', refused && wallet.balanceCents === current.balanceCents, JSON.stringify(wallet))

  // 7. The history recorded every step.
  const history = await tx.walletTransaction.findMany({ where: { userId: user.id }, select: { type: true } })
  const types = new Set(history.map((h) => h.type))
  check('history has every kind of entry', ['ADMIN_ADJUST', 'CONVERT', 'ORDER_SPEND', 'EARN_PENDING', 'EARN_REVERSED', 'ORDER_REFUND', 'EARN_AVAILABLE'].every((t) => types.has(t)), [...types].join(','))

  // 8. Referrals: a friend joins with a code, places a qualifying first order, it is delivered (both rewarded), then refunded.
  const friend = await tx.user.create({
    data: { email: `wallet-selftest-friend-${Date.now()}@example.invalid`, passwordHash: 'x', name: 'Self Test Friend', phone: '9000000001' },
  })
  const code = await getOrCreateReferralCode(tx, user.id)
  const linked = await linkReferral(tx, friend, code)
  check('a friend signing up with the code is linked to the referrer', linked?.status === 'JOINED' && linked.referrerId === user.id, JSON.stringify(linked))

  const friendOrder = await tx.order.create({
    data: {
      orderNumber: `SELFTEST-REF-${Date.now()}`,
      userId: friend.id,
      shippingAddress: { phone: '9000000001', line1: 'Self Test Street 1', postalCode: '600099' },
      subtotalCents: 80000,
      totalCents: 80000,
    },
  })
  const ordered = await considerOrderForReferral(tx, friendOrder)
  check('the friend\'s first big enough order qualifies', ordered?.status === 'ORDERED' && ordered.orderId === friendOrder.id, JSON.stringify(ordered))

  const rewarded = await rewardReferralOnDelivery(tx, friendOrder)
  const referrerWallet = await tx.wallet.findUnique({ where: { userId: user.id } })
  const friendWallet = await tx.wallet.findUnique({ where: { userId: friend.id } })
  check('delivery rewards both people', rewarded?.status === 'REWARDED' && friendWallet.creditsAvailable === 100 && referrerWallet.creditsAvailable === wallet.creditsAvailable + 100, JSON.stringify({ rewarded: rewarded?.status, friend: friendWallet?.creditsAvailable, referrer: referrerWallet?.creditsAvailable }))

  await settleReferralOnStatusChange(tx, friendOrder, 'REFUNDED')
  const after = await tx.referral.findUnique({ where: { referredId: friend.id } })
  const friendAfter = await tx.wallet.findUnique({ where: { userId: friend.id } })
  const referrerAfter = await tx.wallet.findUnique({ where: { userId: user.id } })
  check('a refund voids the referral and takes both rewards back', after.status === 'VOID' && friendAfter.creditsAvailable === 0 && referrerAfter.creditsAvailable === wallet.creditsAvailable, JSON.stringify({ status: after.status, friend: friendAfter.creditsAvailable, referrer: referrerAfter.creditsAvailable }))

  throw new Rollback()
}

try {
  await prisma.$transaction(run, { timeout: 60000, maxWait: 10000 })
} catch (err) {
  if (!(err instanceof Rollback)) {
    results.push({ name: 'self-test crashed', ok: false })
    console.error('FAIL  the self-test stopped with an error:', err?.message || err)
  }
} finally {
  await prisma.$disconnect()
}

const failed = results.filter((r) => !r.ok).length
console.log(failed === 0 ? `\nALL ${results.length} CHECKS PASSED. Everything was rolled back; nothing was saved.` : `\n${failed} CHECK(S) FAILED. Everything was rolled back; nothing was saved.`)
process.exitCode = failed === 0 ? 0 : 1
