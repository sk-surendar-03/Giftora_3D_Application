import test from 'node:test'
import assert from 'node:assert/strict'
import { HttpError } from '../src/utils/httpError.js'
import { makeDownloadItemCapStl } from '../src/modules/orders/adminOrderController.js'
import { adminOrderRouter } from '../src/modules/orders/adminOrderRoutes.js'

function fakeRes() {
  return {
    headers: null,
    body: null,
    set(h) {
      this.headers = h
      return this
    },
    send(b) {
      this.body = b
      return this
    },
  }
}

const CAP_BUFFER = Buffer.from('solid-cap-bytes')

function handlerFor(item, capImpl) {
  const calls = { find: [], cap: [] }
  const handler = makeDownloadItemCapStl({
    prisma: {
      orderItem: {
        findFirst: async (args) => {
          calls.find.push(args)
          return item
        },
      },
    },
    getCapStl: capImpl ?? (async (orderId, itemId) => {
      calls.cap.push([orderId, itemId])
      return { buffer: CAP_BUFFER, filename: 'ORD-1-sunset-lamp-cap.stl' }
    }),
  })
  return { handler, calls }
}

const req = { params: { orderId: 'o1', itemId: 'i1' } }
const lampWithCap = { itemType: 'LITHOPHANE_DESIGN', lithophaneDesign: { designConfig: { capStl: { sha256: 'abc' } } } }

test('cap download returns the stored cap with STL headers and a part-named filename', async () => {
  const { handler, calls } = handlerFor(lampWithCap)
  const res = fakeRes()
  await handler(req, res)
  assert.equal(res.body, CAP_BUFFER)
  assert.equal(res.headers['Content-Type'], 'model/stl')
  assert.match(res.headers['Content-Disposition'], /^attachment; filename="[^"]*-cap\.stl"$/)
  assert.equal(res.headers['Cache-Control'], 'private, no-store')
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff')
  assert.deepEqual(calls.find[0].where, { id: 'i1', orderId: 'o1' })
  assert.deepEqual(calls.cap[0], ['o1', 'i1'])
})

test('cap download answers 404 when no cap was uploaded and never touches storage', async () => {
  for (const design of [{ designConfig: {} }, { designConfig: { capStl: {} } }, { designConfig: null }, null]) {
    const { handler, calls } = handlerFor({ itemType: 'LITHOPHANE_DESIGN', lithophaneDesign: design })
    await assert.rejects(
      () => handler(req, fakeRes()),
      (err) => err instanceof HttpError && err.status === 404 && /cap/i.test(err.message),
    )
    assert.equal(calls.cap.length, 0)
  }
})

test('cap download is scoped to the order: unknown item is 404, other item types are 400', async () => {
  await assert.rejects(
    () => handlerFor(null).handler(req, fakeRes()),
    (err) => err instanceof HttpError && err.status === 404,
  )
  await assert.rejects(
    () => handlerFor({ itemType: 'QR_STAND_DESIGN', lithophaneDesign: null }).handler(req, fakeRes()),
    (err) => err instanceof HttpError && err.status === 400,
  )
})

test('storage failures surface instead of returning a bogus empty file', async () => {
  const { handler } = handlerFor(lampWithCap, async () => {
    throw new HttpError(500, 'storage unavailable')
  })
  await assert.rejects(() => handler(req, fakeRes()), (err) => err.status === 500)
})

// ── Route registration and the admin guard (in-process, no database, no network) ──

function runLayer(layer, request) {
  return new Promise((resolve) => {
    let settled = false
    const next = (err) => {
      settled = true
      resolve({ nextCalled: true, err })
    }
    Promise.resolve(layer.handle(request, {}, next)).then(() => {
      if (!settled) resolve({ nextCalled: false })
    })
  })
}

test('the cap route is registered as GET under the admin router', () => {
  const layer = adminOrderRouter.stack.find((l) => l.route?.path === '/:orderId/items/:itemId/cap-stl')
  assert.ok(layer, 'cap-stl route is registered')
  assert.equal(layer.route.methods.get, true)
})

test('router-level guard: no token is 401, a customer is 403, an admin passes', async () => {
  const [authenticateLayer, authorizeLayer] = adminOrderRouter.stack
  assert.equal(authenticateLayer.route, undefined, 'first layer is router middleware, not a route')
  assert.equal(authorizeLayer.route, undefined, 'second layer is router middleware, not a route')

  const anonymous = await runLayer(authenticateLayer, { headers: {} })
  assert.ok(anonymous.err instanceof HttpError && anonymous.err.status === 401)

  const badScheme = await runLayer(authenticateLayer, { headers: { authorization: 'Basic abc' } })
  assert.ok(badScheme.err instanceof HttpError && badScheme.err.status === 401)

  const noUser = await runLayer(authorizeLayer, {})
  assert.ok(noUser.err instanceof HttpError && noUser.err.status === 401)

  const customer = await runLayer(authorizeLayer, { user: { role: 'CUSTOMER' } })
  assert.ok(customer.err instanceof HttpError && customer.err.status === 403)

  const admin = await runLayer(authorizeLayer, { user: { role: 'ADMIN' } })
  assert.equal(admin.nextCalled, true)
  assert.equal(admin.err, undefined)
})
