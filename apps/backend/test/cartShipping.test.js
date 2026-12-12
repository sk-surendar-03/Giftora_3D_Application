import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveShippingMethod } from '../src/modules/cart/cartService.js'

const own = [
  { name: 'standard Shipping', priceCents: 3000, estimatedDays: '2-5 days' },
  { name: 'Express Shipping', priceCents: 5000, estimatedDays: '1 day' },
]
const globalList = async () => ({ methods: [{ name: 'Courier', priceCents: 9900 }] })
const noGlobal = async () => ({ methods: [] })

test("a product's own shipping option is accepted, with the server's price (the 'Unknown shipping method' bug)", async () => {
  const m = await resolveShippingMethod({ name: 'standard Shipping', priceCents: 1 }, own, noGlobal)
  assert.deepEqual([m.name, m.priceCents], ['standard Shipping', 3000]) // the customer's price is ignored
  assert.equal((await resolveShippingMethod({ name: 'Express Shipping' }, own, noGlobal)).priceCents, 5000)
})

test('the global list still works for custom designs and as a fallback', async () => {
  assert.equal((await resolveShippingMethod({ name: 'Courier' }, [], globalList)).priceCents, 9900)
  assert.equal((await resolveShippingMethod({ name: 'Courier' }, own, globalList)).priceCents, 9900)
})

test('an unknown name is still refused, and no method means none', async () => {
  await assert.rejects(() => resolveShippingMethod({ name: 'Teleport' }, own, globalList), { status: 400, message: /Unknown shipping method: Teleport/ })
  assert.equal(await resolveShippingMethod(undefined, own, globalList), null)
  assert.equal(await resolveShippingMethod({ name: '  ' }, own, globalList), null)
})

test('a broken product list (not an array, or a price that is not a whole number) is ignored safely', async () => {
  await assert.rejects(() => resolveShippingMethod({ name: 'standard Shipping' }, 'oops', noGlobal), { status: 400 })
  await assert.rejects(() => resolveShippingMethod({ name: 'x' }, [{ name: 'x', priceCents: '30' }], noGlobal), { status: 400 })
})

import { sameCustomization } from '../src/modules/cart/cartService.js'

test('adding the same product again merges into one cart line, even if the saved shipping details differ', () => {
  const old = { material: 'Demo PLA', size: 'Demo (5 cm)', shippingMethod: { name: 'Express Shipping', priceCents: 5000 } }
  const fresh = { shippingMethod: { priceCents: 5000, estimatedDays: '1 day', name: 'Express Shipping' }, size: 'Demo (5 cm)', material: 'Demo PLA' }
  assert.equal(sameCustomization(old, fresh), true)
})

test('different choices stay separate lines', () => {
  const a = { material: 'Demo PLA', shippingMethod: { name: 'Express Shipping' } }
  assert.equal(sameCustomization(a, { ...a, material: 'Silk PLA' }), false)
  assert.equal(sameCustomization(a, { ...a, shippingMethod: { name: 'standard Shipping' } }), false)
  assert.equal(sameCustomization(a, { ...a, note: 'gift wrap' }), false)
  assert.equal(sameCustomization(undefined, null), true)
})
