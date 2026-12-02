import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../auth/authMiddleware.js'
import { getPublicKey, isPushConfigured, saveSubscription, removeSubscription, notifyAdmins, countSubscriptions } from './pushService.js'

export const adminPushRouter = Router()

// Admin only: these decide who is told about customers' orders.
adminPushRouter.use(authenticate, authorize('ADMIN'))

// The public key the browser needs to subscribe. `enabled: false` means the server has no push keys yet.
adminPushRouter.get('/public-key', (req, res) => {
  res.json({ enabled: isPushConfigured(), publicKey: getPublicKey() })
})

adminPushRouter.post(
  '/subscribe',
  asyncHandler(async (req, res) => {
    if (!isPushConfigured()) return res.status(503).json({ error: 'Push notifications are not set up on the server yet.' })
    const ok = await saveSubscription(req.body?.subscription, { userId: req.user?.id, userAgent: req.get('user-agent') })
    if (!ok) return res.status(400).json({ error: 'That is not a valid push subscription.' })
    res.status(201).json({ ok: true })
  })
)

adminPushRouter.post(
  '/unsubscribe',
  asyncHandler(async (req, res) => {
    await removeSubscription(req.body?.endpoint)
    res.json({ ok: true })
  })
)

// "Send me a test": proves the whole chain works on this phone.
adminPushRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    if (!isPushConfigured()) return res.status(503).json({ error: 'Push notifications are not set up on the server yet.' })
    const result = await notifyAdmins({ title: 'Order alerts are working', body: 'You will be told here when a new order comes in.', url: '/orders', tag: 'push-test' })
    res.json({ ...result, devices: await countSubscriptions() })
  })
)
