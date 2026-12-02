import test from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../src/config/db.js'
import {
  DEFAULT_WALLET_SETTINGS,
  creditsForPurchase,
  maxWalletUseCents,
  checkConversion,
  effectiveCashbackPercent,
  normalizeWalletSettings,
  validateWalletSettingsInput,
} from '../src/modules/wallet/walletMath.js'
import {
  planOrderWallet,
  recordOrderWallet,
  settleOrderOnStatusChange,
  convertCredits,
  adjustWallet,
  updateWalletSettings,
} from '../src/modules/wallet/walletService.js'

const S = DEFAULT_WALLET_SETTINGS // 5 credits per ₹100, 10 credits = ₹1, min 500, wallet pays at most 50%

// ───────── pure rules ─────────

test('credits are earned on money paid for products: 5 per ₹100', () => {
  assert.equal(creditsForPurchase(200000, S), 100) // ₹2,000
  assert.equal(creditsForPurchase(50000, S), 25) // ₹500
  assert.equal(creditsForPurchase(9999, S), 4) // ₹99.99 rounds down
  assert.equal(creditsForPurchase(0, S), 0)
  assert.equal(creditsForPurchase(200000, { ...S, enabled: false }), 0)
})

test('effective cashback is credits per ₹100 divided by credits per ₹1', () => {
  assert.equal(effectiveCashbackPercent(S), 0.5)
  assert.equal(effectiveCashbackPercent({ ...S, creditsPer100Rupees: 1 }), 0.1)
})

test('wallet use is the smaller of the balance and the share of the order', () => {
  assert.equal(maxWalletUseCents(55000, 5000, S), 5000) // balance is the limit
  assert.equal(maxWalletUseCents(55000, 90000, S), 27500) // 50% of the order is the limit
  assert.equal(maxWalletUseCents(55000, 5000, { ...S, enabled: false }), 0)
  assert.equal(maxWalletUseCents(55000, 5000, { ...S, maxWalletPercent: 0 }), 0)
})

test('conversion rules: minimum, available, multiple of the rate', () => {
  assert.deepEqual(checkConversion(500, 500, S), { ok: true, cents: 5000 }) // 500 credits = ₹50
  assert.equal(checkConversion(490, 900, S).ok, false) // below the minimum
  assert.equal(checkConversion(600, 500, S).ok, false) // more than available
  assert.equal(checkConversion(505, 900, S).ok, false) // not a multiple of 10
  assert.equal(checkConversion(1.5, 900, S).ok, false)
  assert.equal(checkConversion(500, 900, { ...S, enabled: false }).ok, false)
})

test('settings: bad values fall back to defaults, bad input is reported', () => {
  assert.deepEqual(normalizeWalletSettings({ creditsPerRupee: 0, maxWalletPercent: 500 }), S)
  assert.equal(validateWalletSettingsInput({ creditsPer100Rupees: 5, maxWalletPercent: 40 }).length, 0)
  assert.ok(validateWalletSettingsInput({ creditsPerRupee: 0 }).length > 0)
  assert.ok(validateWalletSettingsInput({ maxWalletPercent: 101 }).length > 0)
  assert.ok(validateWalletSettingsInput({ enabled: 'yes' }).length > 0)
})

// ───────── in-memory stand-in for the database ─────────

function makeDb({ settings } = {}) {
  const wallets = []
  const txs = []
  const orders = new Map()
  const settingRows = new Map(settings ? [['wallet_settings', settings]] : [])
  let n = 0
  const apply = (row, data) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && ('increment' in v || 'decrement' in v)) row[k] += (v.increment ?? 0) - (v.decrement ?? 0)
      else row[k] = v
    }
    return row
  }
  const matches = (row, where) =>
    Object.entries(where).every(([k, v]) => (v && typeof v === 'object' && 'gte' in v ? row[k] >= v.gte : row[k] === v))
  const db = {
    setting: {
      findUnique: async ({ where }) => (settingRows.has(where.key) ? { value: settingRows.get(where.key) } : null),
      upsert: async ({ where, create }) => void settingRows.set(where.key, create.value),
    },
    wallet: {
      findUnique: async ({ where }) => wallets.find((w) => matches(w, where)) ?? null,
      create: async ({ data }) => {
        const w = { id: 'w' + ++n, creditsPending: 0, creditsAvailable: 0, creditsDebt: 0, balanceCents: 0, ...data }
        wallets.push(w)
        return w
      },
      update: async ({ where, data }) => apply(wallets.find((w) => matches(w, where)), data),
      updateMany: async ({ where, data }) => {
        const rows = wallets.filter((w) => matches(w, where))
        rows.forEach((r) => apply(r, data))
        return { count: rows.length }
      },
    },
    walletTransaction: {
      create: async ({ data }) => void txs.push({ ...data }),
      findMany: async () => [...txs].reverse(),
    },
    order: {
      update: async ({ where, data }) => apply(orders.get(where.id), data),
    },
    user: { findUnique: async ({ where }) => ({ id: where.id }) },
  }
  db.$transaction = async (fn) => fn(db)
  return { db, wallets, txs, orders }
}

function install(db) {
  const originals = {}
  for (const key of ['setting', 'wallet', 'walletTransaction', 'user', '$transaction']) {
    originals[key] = Object.getOwnPropertyDescriptor(prisma, key)
    Object.defineProperty(prisma, key, { value: db[key], configurable: true, writable: true })
  }
  return () => {
    for (const [key, d] of Object.entries(originals)) {
      if (d) Object.defineProperty(prisma, key, d)
      else delete prisma[key]
    }
  }
}

async function placeOrder(ctx, { userId = 'u1', id, subtotalCents, totalCents = subtotalCents, useWallet = false }) {
  const plan = await planOrderWallet(ctx.db, userId, { subtotalCents, totalCents, useWallet })
  const order = { id, orderNumber: id.toUpperCase(), userId, ...plan, walletRefundedCents: 0 }
  ctx.orders.set(id, order)
  await recordOrderWallet(ctx.db, order)
  return order
}
const wallet = (ctx) => ctx.wallets[0]

// ───────── lifecycle ─────────

test('earning: credits wait as pending, become available only at delivery', async () => {
  const ctx = makeDb()
  const order = await placeOrder(ctx, { id: 'a', subtotalCents: 200000 })
  assert.equal(order.creditsEarned, 100)
  assert.equal(order.creditsStatus, 'PENDING')
  assert.deepEqual([wallet(ctx).creditsPending, wallet(ctx).creditsAvailable], [100, 0])

  await settleOrderOnStatusChange(ctx.db, order, 'DELIVERED')
  assert.deepEqual([wallet(ctx).creditsPending, wallet(ctx).creditsAvailable], [0, 100])
  assert.equal(ctx.orders.get('a').creditsStatus, 'AVAILABLE')
  assert.deepEqual(ctx.txs.map((t) => t.type), ['EARN_PENDING', 'EARN_AVAILABLE'])
})

test('a cancelled order gives no credits and returns the wallet money', async () => {
  const ctx = makeDb()
  const w = await ctx.db.wallet.create({ data: { userId: 'u1', balanceCents: 5000 } })
  const order = await placeOrder(ctx, { id: 'b', subtotalCents: 55000, useWallet: true })
  assert.equal(order.walletCents, 5000)
  assert.equal(order.creditsEarned, 25) // earned only on the ₹500 paid in money
  assert.equal(w.balanceCents, 0)

  await settleOrderOnStatusChange(ctx.db, order, 'CANCELLED')
  assert.deepEqual([w.balanceCents, w.creditsPending, w.creditsAvailable], [5000, 0, 0])
  assert.equal(ctx.orders.get('b').creditsStatus, 'REVOKED')
  assert.equal(ctx.orders.get('b').walletRefundedCents, 5000)
  // a repeated cancel changes nothing more
  await settleOrderOnStatusChange(ctx.db, { ...ctx.orders.get('b') }, 'CANCELLED')
  assert.equal(w.balanceCents, 5000)
})

test("Priya's example: 500 credits become ₹50, the next order uses it, credits only on money paid", async () => {
  const ctx = makeDb()
  const w = await ctx.db.wallet.create({ data: { userId: 'u1', creditsAvailable: 500 } })
  const restore = install(ctx.db)
  try {
    assert.deepEqual(await convertCredits('u1', 500), { convertedCredits: 500, addedCents: 5000 })
  } finally {
    restore()
  }
  assert.deepEqual([w.creditsAvailable, w.balanceCents], [0, 5000])
  const order = await placeOrder(ctx, { id: 'c', subtotalCents: 55000, useWallet: true })
  assert.equal(order.walletCents, 5000) // limit is 50% of ₹550 = ₹275, but she only has ₹50
  assert.equal(order.creditsEarned, 25)
  assert.equal(w.balanceCents, 0)
})

test('wallet money is used only when the customer asks, and never above the limit', async () => {
  const ctx = makeDb()
  await ctx.db.wallet.create({ data: { userId: 'u1', balanceCents: 90000 } })
  const without = await planOrderWallet(ctx.db, 'u1', { subtotalCents: 55000, totalCents: 55000, useWallet: false })
  assert.equal(without.walletCents, 0)
  const withIt = await planOrderWallet(ctx.db, 'u1', { subtotalCents: 55000, totalCents: 55000, useWallet: true })
  assert.equal(withIt.walletCents, 27500)
})

test('the wallet cannot be spent twice: a changed balance stops the order', async () => {
  const ctx = makeDb()
  const w = await ctx.db.wallet.create({ data: { userId: 'u1', balanceCents: 5000 } })
  const plan = await planOrderWallet(ctx.db, 'u1', { subtotalCents: 55000, totalCents: 55000, useWallet: true })
  w.balanceCents = 1000 // another order took money in between
  const order = { id: 'd', orderNumber: 'D', userId: 'u1', ...plan, walletRefundedCents: 0 }
  await assert.rejects(recordOrderWallet(ctx.db, order), (err) => err.status === 409 || err.statusCode === 409)
  assert.equal(w.balanceCents, 1000)
})

test('a return after the credits were converted: take what is left and owe the rest, paid from the next delivery', async () => {
  const ctx = makeDb({ settings: { ...S, minConvertCredits: 10 } })
  const w = await ctx.db.wallet.create({ data: { userId: 'u1' } })
  const first = await placeOrder(ctx, { id: 'e', subtotalCents: 200000 }) // 100 credits
  await settleOrderOnStatusChange(ctx.db, first, 'DELIVERED')
  const restore = install(ctx.db)
  try {
    await convertCredits('u1', 90) // 90 credits already turned into ₹9
  } finally {
    restore()
  }
  assert.equal(w.creditsAvailable, 10)

  await settleOrderOnStatusChange(ctx.db, { ...ctx.orders.get('e') }, 'REFUNDED')
  assert.deepEqual([w.creditsAvailable, w.creditsDebt], [0, 90]) // never below zero; 90 credits owed

  const next = await placeOrder(ctx, { id: 'f', subtotalCents: 200000 }) // earns 100
  await settleOrderOnStatusChange(ctx.db, next, 'DELIVERED')
  assert.deepEqual([w.creditsAvailable, w.creditsDebt], [10, 0]) // 100 − 90 owed
})

test('admin adjustments need a reason and cannot go below zero', async () => {
  const ctx = makeDb()
  const w = await ctx.db.wallet.create({ data: { userId: 'u1', creditsAvailable: 50, balanceCents: 1000 } })
  const restore = install(ctx.db)
  try {
    await assert.rejects(adjustWallet('admin1', 'u1', { credits: 10, note: '' }), /reason/i)
    await assert.rejects(adjustWallet('admin1', 'u1', { credits: -60, note: 'fix' }), /below zero/i)
    await assert.rejects(adjustWallet('admin1', 'u1', { balanceCents: -2000, note: 'fix' }), /below zero/i)
    await adjustWallet('admin1', 'u1', { credits: 25, balanceCents: -500, note: 'Goodwill credit' })
  } finally {
    restore()
  }
  assert.deepEqual([w.creditsAvailable, w.balanceCents], [75, 500])
  const row = ctx.txs.at(-1)
  assert.equal(row.type, 'ADMIN_ADJUST')
  assert.equal(row.createdBy, 'admin1')
})

test('admin settings are validated and saved', async () => {
  const ctx = makeDb()
  const saved = await updateWalletSettings({ creditsPer100Rupees: 10, maxWalletPercent: 30 }, ctx.db)
  assert.equal(saved.creditsPer100Rupees, 10)
  assert.equal(saved.maxWalletPercent, 30)
  assert.equal(saved.creditsPerRupee, 10) // untouched values stay
  await assert.rejects(updateWalletSettings({ creditsPerRupee: 0 }, ctx.db), /whole number/i)
})
