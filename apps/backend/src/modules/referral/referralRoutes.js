import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../auth/authMiddleware.js'
import { createPersistentRateLimiter } from '../auth/persistentRateLimiter.js'
import { getReferralSummary, lookupReferrer, listReferralsForAdmin, voidReferral } from './referralService.js'

// ── Customer: /api/v1/referral ──
export const referralRouter = Router()

const lookupLimiter = createPersistentRateLimiter({
  prefix: 'referral_lookup_ip',
  max: 40,
  windowMs: 15 * 60 * 1000,
  message: 'Too many attempts. Please wait a few minutes.',
})

// Public: used on the sign-up form to say "Referred by Priya". Returns a first name only.
referralRouter.get(
  '/lookup/:code',
  lookupLimiter,
  asyncHandler(async (req, res) => {
    res.json(await lookupReferrer(req.params.code))
  })
)

referralRouter.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json(await getReferralSummary(req.user.id))
  })
)

// ── Admin: /api/v1/admin/referrals ──
export const adminReferralRouter = Router()
adminReferralRouter.use(authenticate, authorize('ADMIN'))

adminReferralRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const status = ['JOINED', 'ORDERED', 'REWARDED', 'VOID'].includes(req.query.status) ? req.query.status : undefined
    res.json({ referrals: await listReferralsForAdmin({ status }) })
  })
)

adminReferralRouter.post(
  '/:id/void',
  asyncHandler(async (req, res) => {
    res.json({ referral: await voidReferral(req.params.id, req.body?.reason) })
  })
)
