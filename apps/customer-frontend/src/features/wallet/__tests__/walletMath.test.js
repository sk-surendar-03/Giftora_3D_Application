import test from 'node:test'
import assert from 'node:assert/strict'
import { creditsForPurchase, maxWalletUseCents, creditsToCents, convertibleCredits } from '../walletMath.js'

const S = { enabled: true, creditsPer100Rupees: 5, creditsPerRupee: 10, minConvertCredits: 500, maxWalletPercent: 50 }

test('earn: 5 credits per ₹100 paid in money', () => {
  assert.equal(creditsForPurchase(200000, S), 100)
  assert.equal(creditsForPurchase(50000, S), 25)
  assert.equal(creditsForPurchase(200000, { ...S, enabled: false }), 0)
  assert.equal(creditsForPurchase(200000, null), 0)
})

test('wallet use: the smaller of the balance and the allowed share', () => {
  assert.equal(maxWalletUseCents(55000, 5000, S), 5000)
  assert.equal(maxWalletUseCents(55000, 90000, S), 27500)
  assert.equal(maxWalletUseCents(55000, 5000, null), 0)
})

test('convert: 500 credits = ₹50, in whole multiples, at least the minimum', () => {
  assert.equal(creditsToCents(500, S), 5000)
  assert.equal(convertibleCredits(500, S), 500)
  assert.equal(convertibleCredits(1234, S), 1230)
  assert.equal(convertibleCredits(490, S), 0)
  assert.equal(convertibleCredits(900, { ...S, enabled: false }), 0)
})
