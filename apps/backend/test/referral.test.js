import test from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../src/config/db.js'
import {
  generateReferralCode,
  normalizeReferralCode,
  shortName,
  getOrCreateReferralCode,
  lookupReferrer,
  linkReferral,
  considerOrderForReferral,
  rewardReferralOnDelivery,
  undoReferralForOrder,
  settleReferralOnStatusChange,
  getReferralSummary,
  voidReferral,
} from '../src/modules/referral/referralService.js'
import { validateWalletSettingsInput, normalizeWalletSettings, DEFAULT_WALLET_SETTINGS } from '../src/modules/wallet/walletMath.js'

// ───────── small pure helpers ─────────

test('codes are 8 easy characters and normalised', () => {
  for (let i = 0; i < 50; i++) assert.match(generateReferralCode(), /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
  assert.equal(normalizeReferralCode('  priya7k2 '), 'PRIYA7K2')
  assert.equal(normalizeReferralCode('ab'), null)
  assert.equal(normalizeReferralCode('has space!'), null)
  assert.equal(normalizeReferralCode(undefined), null)
})

test("a friend's name is shortened for the person who referred them", () => {
  assert.equal(shortName('Arjun Kumar'), 'Arjun K.')
  assert.equal(shortName('Arjun'), 'Arjun')
  assert.equal(shortName('  '), 'A friend')
})

test('referral settings have defaults and are validated', () => {
  const d = DEFAULT_WALLET_SETTINGS
  assert.deepEqual([d.referralEnabled, d.referralReferrerCredits, d.referralFriendCredits, d.referralMinOrderRupees, d.referralMonthlyCap], [true, 100, 100, 500, 10])
  assert.equal(validateWalletSettingsInput({ referralReferrerCredits: 50, referralMonthlyCap: 0 }).length, 0)
  assert.ok(validateWalletSettingsInput({ referralReferrerCredits: -1 }).length > 0)
  assert.ok(validateWalletSettingsInput({ referralMonthlyCap: 5000 }).length > 0)
  assert.equal(normalizeWalletSettings({ referralFriendCredits: 'x' }).referralFriendCredits, 100)
})

// ───────── in-memory stand-in for the database ─────────

function makeDb({ settings } = {}) {
  const t = { user: [], referral: [], address: [], wallet: [], walletTransaction: [] }
  const settingRows = new Map(settings ? [['wallet_settings', { ...DEFAULT_WALLET_SETTINGS, ...settings }]] : [])
  let n = 0
  const apply = (row, data) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && !(v instanceof Date) && ('increment' in v || 'decrement' in v)) row[k] += (v.increment ?? 0) - (v.decrement ?? 0)
      else row[k] = v
    }
    return row
  }
  const matches = (row, where = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('gte' in v) return row[k] != null && row[k] >= v.gte
        if ('in' in v) return v.in.includes(row[k])
      }
      return row[k] === v
    })
  const model = (name, defaults) => ({
    findUnique: async ({ where }) => t[name].find((r) => matches(r, where)) ?? null,
    findMany: async ({ where, take } = {}) => t[name].filter((r) => matches(r, where)).slice(0, take ?? 1000).reverse(),
    count: async ({ where } = {}) => t[name].filter((r) => matches(r, where)).length,
    create: async ({ data }) => {
      const row = { id: `${name}${++n}`, ...defaults(), ...data }
      t[name].push(row)
      return row
    },
    update: async ({ where, data }) => apply(t[name].find((r) => matches(r, where)), data),
    updateMany: async ({ where, data }) => {
      const rows = t[name].filter((r) => matches(r, where))
      rows.forEach((r) => apply(r, data))
      return { count: rows.length }
    },
  })
  const db = {
    user: model('user', () => ({ isActive: true, referralCode: null, referredByUserId: null })),
    referral: model('referral', () => ({ status: 'JOINED', orderId: null, referrerCredits: 0, friendCredits: 0, voidReason: null, rewardedAt: null, createdAt: new Date() })),
    address: model('address', () => ({})),
    wallet: model('wallet', () => ({ creditsPending: 0, creditsAvailable: 0, creditsDebt: 0, balanceCents: 0 })),
    walletTransaction: model('walletTransaction', () => ({})),
    setting: {
      findUnique: async ({ where }) => (settingRows.has(where.key) ? { value: settingRows.get(where.key) } : null),
      upsert: async ({ where, create }) => void settingRows.set(where.key, create.value),
    },
  }
  db.$transaction = async (fn) => fn(db)
  return { db, t }
}

function install(db) {
  const keys = ['user', 'referral', 'address', 'wallet', 'walletTransaction', 'setting', '$transaction']
  const originals = {}
  for (const key of keys) {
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

async function twoCustomers(ctx) {
  const priya = await ctx.db.user.create({ data: { id: 'priya', name: 'Priya Rao', phone: '9876500001', referralCode: 'PRIYA7K2' } })
  const arjun = await ctx.db.user.create({ data: { id: 'arjun', name: 'Arjun Kumar', phone: '9876500002' } })
  return { priya, arjun }
}
const wallet = (ctx, userId) => ctx.t.wallet.find((w) => w.userId === userId)
const order = (over = {}) => ({ id: 'o1', userId: 'arjun', subtotalCents: 80000, walletCents: 0, shippingAddress: { phone: '9876500002', line1: '12 Lake Road', postalCode: '600001' }, ...over })

// ───────── sign-up ─────────

test('a customer gets one code and keeps it', async () => {
  const ctx = makeDb()
  await twoCustomers(ctx)
  const a = await getOrCreateReferralCode(ctx.db, 'arjun')
  assert.match(a, /^[A-Z0-9]{8}$/)
  assert.equal(await getOrCreateReferralCode(ctx.db, 'arjun'), a)
  assert.equal(await getOrCreateReferralCode(ctx.db, 'priya'), 'PRIYA7K2')
})

test('signing up with a code links the friend to the referrer', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  const ref = await linkReferral(ctx.db, arjun, 'priya7k2')
  assert.equal(ref.referrerId, 'priya')
  assert.equal(ref.status, 'JOINED')
  assert.equal(ctx.t.user.find((u) => u.id === 'arjun').referredByUserId, 'priya')
})

test('a code that is wrong, your own, from the same phone, or switched off does nothing', async () => {
  const ctx = makeDb()
  const { priya, arjun } = await twoCustomers(ctx)
  assert.equal(await linkReferral(ctx.db, arjun, 'NOSUCHCODE'), null)
  assert.equal(await linkReferral(ctx.db, priya, 'PRIYA7K2'), null) // your own code
  const clone = await ctx.db.user.create({ data: { id: 'clone', name: 'Priya R', phone: '+91 98765 00001' } })
  assert.equal(await linkReferral(ctx.db, clone, 'PRIYA7K2'), null) // same phone number
  const off = makeDb({ settings: { referralEnabled: false } })
  const o = await twoCustomers(off)
  assert.equal(await linkReferral(off.db, o.arjun, 'PRIYA7K2'), null)
  assert.equal(ctx.t.referral.length, 0)
})

test('the sign-up form can check a code and only learns a first name', async () => {
  const ctx = makeDb()
  await twoCustomers(ctx)
  assert.deepEqual(await lookupReferrer('PRIYA7K2', ctx.db), { valid: true, referrerName: 'Priya' })
  assert.deepEqual(await lookupReferrer('ZZZZZZZZ', ctx.db), { valid: false })
  assert.deepEqual(await lookupReferrer('x', ctx.db), { valid: false })
})

// ───────── first order → reward ─────────

test('the friend\'s first big enough order qualifies; both get credits only when it is delivered', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')

  const qualified = await considerOrderForReferral(ctx.db, order())
  assert.equal(qualified.status, 'ORDERED')
  assert.equal(qualified.orderId, 'o1')
  assert.equal(ctx.t.wallet.length, 0) // nothing yet: not delivered

  const rewarded = await rewardReferralOnDelivery(ctx.db, order())
  assert.equal(rewarded.status, 'REWARDED')
  assert.deepEqual([rewarded.referrerCredits, rewarded.friendCredits], [100, 100])
  assert.equal(wallet(ctx, 'priya').creditsAvailable, 100)
  assert.equal(wallet(ctx, 'arjun').creditsAvailable, 100)
  assert.ok(ctx.t.walletTransaction.every((x) => x.type === 'REFERRAL_BONUS'))

  // delivering again, or a later order, never pays twice
  assert.equal(await rewardReferralOnDelivery(ctx.db, order()), null)
  assert.equal(await considerOrderForReferral(ctx.db, order({ id: 'o2' })), null)
  assert.equal(wallet(ctx, 'priya').creditsAvailable, 100)
})

test('an order below the minimum does not qualify, and wallet-paid money does not count toward it', async () => {
  const ctx = makeDb() // minimum ₹500
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  assert.equal(await considerOrderForReferral(ctx.db, order({ subtotalCents: 40000 })), null)
  assert.equal(await considerOrderForReferral(ctx.db, order({ subtotalCents: 60000, walletCents: 20000 })), null) // only ₹400 paid in money
  assert.equal(ctx.t.referral[0].status, 'JOINED')
  const ok = await considerOrderForReferral(ctx.db, order({ id: 'o3', subtotalCents: 60000, walletCents: 5000 }))
  assert.equal(ok.status, 'ORDERED')
})

test('the same phone or address as the referrer is voided', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await ctx.db.address.create({ data: { userId: 'priya', phone: '9000000000', line1: '12 Lake Road', postalCode: '600001' } })
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  const same = await considerOrderForReferral(ctx.db, order({ shippingAddress: { phone: '9111111111', line1: '12, Lake Road', postalCode: '600001' } }))
  assert.equal(same.status, 'VOID')

  const ctx2 = makeDb()
  const c2 = await twoCustomers(ctx2)
  await linkReferral(ctx2.db, c2.arjun, 'PRIYA7K2')
  const phone = await considerOrderForReferral(ctx2.db, order({ shippingAddress: { phone: '098765 00001', line1: 'Elsewhere 9', postalCode: '700001' } }))
  assert.equal(phone.status, 'VOID')
})

test('the referrer monthly cap limits their reward but the friend is still rewarded', async () => {
  const ctx = makeDb({ settings: { referralMonthlyCap: 1 } })
  await twoCustomers(ctx)
  for (const id of ['f1', 'f2']) {
    const friend = await ctx.db.user.create({ data: { id, name: `Friend ${id}`, phone: `90000000${id === 'f1' ? '11' : '22'}` } })
    await linkReferral(ctx.db, friend, 'PRIYA7K2')
    await considerOrderForReferral(ctx.db, order({ id: `ord-${id}`, userId: id, shippingAddress: { phone: friend.phone, line1: id + ' street', postalCode: '5000' + id } }))
    await rewardReferralOnDelivery(ctx.db, order({ id: `ord-${id}`, userId: id }))
  }
  assert.equal(wallet(ctx, 'priya').creditsAvailable, 100) // only the first friend paid the referrer
  assert.equal(wallet(ctx, 'f2').creditsAvailable, 100) // the second friend still got the welcome reward
  assert.equal(ctx.t.referral.find((r) => r.referredId === 'f2').referrerCredits, 0)
})

test('switching referrals off stops new qualifying orders', async () => {
  const ctx = makeDb({ settings: { referralEnabled: false } })
  const { arjun } = await twoCustomers(ctx)
  ctx.t.referral.push({ id: 'r', referrerId: 'priya', referredId: 'arjun', code: 'PRIYA7K2', status: 'JOINED', orderId: null })
  assert.equal(await considerOrderForReferral(ctx.db, order()), null)
  assert.equal(arjun.id, 'arjun')
})

// ───────── cancel, refund, void ─────────

test('a cancelled first order lets the friend qualify again with another order', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  await considerOrderForReferral(ctx.db, order())
  await settleReferralOnStatusChange(ctx.db, order(), 'CANCELLED')
  assert.deepEqual([ctx.t.referral[0].status, ctx.t.referral[0].orderId], ['JOINED', null])
  assert.equal((await considerOrderForReferral(ctx.db, order({ id: 'o9' }))).status, 'ORDERED')
})

test('a refund after delivery takes the credits back; what was already used is owed against the next credits', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  await considerOrderForReferral(ctx.db, order())
  await settleReferralOnStatusChange(ctx.db, order(), 'DELIVERED')
  wallet(ctx, 'arjun').creditsAvailable = 30 // Arjun already converted/used 70 of his 100

  await settleReferralOnStatusChange(ctx.db, order(), 'REFUNDED')
  assert.equal(ctx.t.referral[0].status, 'VOID')
  assert.equal(wallet(ctx, 'priya').creditsAvailable, 0)
  assert.deepEqual([wallet(ctx, 'arjun').creditsAvailable, wallet(ctx, 'arjun').creditsDebt], [0, 70])
  assert.equal(ctx.t.walletTransaction.filter((x) => x.type === 'REFERRAL_REVERSED').length, 2)
})

test('an admin can void a referral; a rewarded one has its credits taken back; a reason is needed', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  await considerOrderForReferral(ctx.db, order())
  await rewardReferralOnDelivery(ctx.db, order())
  const id = ctx.t.referral[0].id
  const restore = install(ctx.db)
  try {
    await assert.rejects(voidReferral(id, ''), /reason/i)
    const voided = await voidReferral(id, 'Fake account')
    assert.deepEqual([voided.status, voided.voidReason], ['VOID', 'Fake account'])
    await assert.rejects(voidReferral(id, 'again please'), /already void/i)
    await assert.rejects(voidReferral('nope', 'reason here'), /not found/i)
  } finally {
    restore()
  }
  assert.equal(wallet(ctx, 'priya').creditsAvailable, 0)
  assert.equal(wallet(ctx, 'arjun').creditsAvailable, 0)
})

test('the Referral page data: code, counts, shortened names, credits earned and coming', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  const meera = await ctx.db.user.create({ data: { id: 'meera', name: 'Meera Nair', phone: '9000000033' } })
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  await linkReferral(ctx.db, meera, 'PRIYA7K2')
  await considerOrderForReferral(ctx.db, order())
  await rewardReferralOnDelivery(ctx.db, order()) // Arjun: rewarded
  await considerOrderForReferral(ctx.db, order({ id: 'om', userId: 'meera', shippingAddress: { phone: '9000000033', line1: '7 Hill St', postalCode: '411001' } })) // Meera: ordered, not delivered

  const restore = install(ctx.db)
  let summary
  try {
    summary = await getReferralSummary('priya')
  } finally {
    restore()
  }
  assert.equal(summary.code, 'PRIYA7K2')
  assert.deepEqual(summary.stats, { joined: 2, ordered: 2, rewarded: 1, creditsEarned: 100, creditsComing: 100 })
  assert.deepEqual(summary.referrals.map((r) => [r.name, r.status]).sort(), [['Arjun K.', 'REWARDED'], ['Meera N.', 'ORDERED']])
  assert.equal(JSON.stringify(summary).includes('9876500002'), false) // no phone numbers leak
})

test('undo does nothing for an order that is not the qualifying one', async () => {
  const ctx = makeDb()
  const { arjun } = await twoCustomers(ctx)
  await linkReferral(ctx.db, arjun, 'PRIYA7K2')
  await considerOrderForReferral(ctx.db, order())
  assert.equal(await undoReferralForOrder(ctx.db, order({ id: 'other' }), 'CANCELLED'), null)
  assert.equal(ctx.t.referral[0].status, 'ORDERED')
})
