import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { HttpError } from '../../utils/httpError.js'
import { authenticate, authorize } from '../auth/authMiddleware.js'
import { effectiveCashbackPercent } from './walletMath.js'
import {
  getWalletSettings,
  updateWalletSettings,
  getWalletSummary,
  convertCredits,
  getWalletForAdmin,
  adjustWallet,
} from './walletService.js'

const withCashback = (settings) => ({ ...settings, effectiveCashbackPercent: effectiveCashbackPercent(settings) })

// ── Customer: /api/v1/wallet ──
export const walletRouter = Router()

// The rules (earn rate, conversion rate, minimum, limit) are not secret: product and cart pages show "earn X credits".
walletRouter.get(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: withCashback(await getWalletSettings()) })
  })
)

walletRouter.use(authenticate)

walletRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const summary = await getWalletSummary(req.user.id)
    res.json({ ...summary, settings: withCashback(summary.settings) })
  })
)

walletRouter.post(
  '/convert',
  asyncHandler(async (req, res) => {
    const credits = req.body?.credits
    if (!Number.isInteger(credits)) throw new HttpError(400, 'Enter the number of credits to convert.')
    res.json(await convertCredits(req.user.id, credits))
  })
)

// ── Admin: /api/v1/admin/wallet ──
export const adminWalletRouter = Router()
adminWalletRouter.use(authenticate, authorize('ADMIN'))

adminWalletRouter.get(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: withCashback(await getWalletSettings()) })
  })
)

adminWalletRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: withCashback(await updateWalletSettings(req.body ?? {})) })
  })
)

adminWalletRouter.get(
  '/customers/:userId',
  asyncHandler(async (req, res) => {
    const data = await getWalletForAdmin(req.params.userId)
    res.json({ ...data, settings: withCashback(data.settings) })
  })
)

adminWalletRouter.post(
  '/customers/:userId/adjust',
  asyncHandler(async (req, res) => {
    const { credits, balanceCents, note } = req.body ?? {}
    const wallet = await adjustWallet(req.user.id, req.params.userId, {
      credits: credits === undefined ? 0 : credits,
      balanceCents: balanceCents === undefined ? 0 : balanceCents,
      note,
    })
    res.json({ wallet })
  })
)
