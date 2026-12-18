import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../auth/authMiddleware.js'
import {
  getPricing,
  updatePricing,
  getAnnouncement,
  updateAnnouncement,
  getColors,
  updateColors,
  getShipping,
  updateShipping,
  getSizes,
  updateSizes,
  getThicknesses,
  updateThicknesses,
  getNfc,
  getCharmSizesHandler,
  getCharmThicknessesHandler,
  updateCharmThicknessesHandler,
  updateCharmSizesHandler,
  updateNfc,
  getStandPricing,
  updateStandPricing,
  getNameplatePricing,
  updateNameplatePricing,
  getQrStandPricing,
  updateQrStandPricing,
  getPhotoLampPricing,
  updatePhotoLampPricing,
} from './settingsController.js'

// Public — customer frontend needs these without auth
export const settingsRouter = Router()
settingsRouter.get('/pricing', asyncHandler(getPricing))
settingsRouter.get('/announcement', asyncHandler(getAnnouncement))
settingsRouter.get('/customizer/colors', asyncHandler(getColors))
settingsRouter.get('/customizer/shipping', asyncHandler(getShipping))
settingsRouter.get('/customizer/sizes', asyncHandler(getSizes))
settingsRouter.get('/customizer/thicknesses', asyncHandler(getThicknesses))
settingsRouter.get('/customizer/nfc', asyncHandler(getNfc))
settingsRouter.get('/customizer/charm-sizes', asyncHandler(getCharmSizesHandler))
settingsRouter.get('/customizer/charm-thicknesses', asyncHandler(getCharmThicknessesHandler))
settingsRouter.get('/stand-pricing', asyncHandler(getStandPricing))
settingsRouter.get('/nameplate-pricing', asyncHandler(getNameplatePricing))
settingsRouter.get('/qr-stand-pricing', asyncHandler(getQrStandPricing))
settingsRouter.get('/customizer/qr-stand', asyncHandler(getQrStandPricing))
settingsRouter.get('/photo-lamp-pricing', asyncHandler(getPhotoLampPricing))
settingsRouter.get('/customizer/photo-lamp', asyncHandler(getPhotoLampPricing))

// Admin-only
export const adminSettingsRouter = Router()
adminSettingsRouter.patch('/pricing', authenticate, authorize('ADMIN'), asyncHandler(updatePricing))
adminSettingsRouter.patch('/announcement', authenticate, authorize('ADMIN'), asyncHandler(updateAnnouncement))
adminSettingsRouter.patch('/customizer/colors', authenticate, authorize('ADMIN'), asyncHandler(updateColors))
adminSettingsRouter.patch('/customizer/shipping', authenticate, authorize('ADMIN'), asyncHandler(updateShipping))
adminSettingsRouter.patch('/customizer/sizes', authenticate, authorize('ADMIN'), asyncHandler(updateSizes))
adminSettingsRouter.patch('/customizer/thicknesses', authenticate, authorize('ADMIN'), asyncHandler(updateThicknesses))
adminSettingsRouter.patch('/customizer/nfc', authenticate, authorize('ADMIN'), asyncHandler(updateNfc))
adminSettingsRouter.patch('/customizer/charm-sizes', authenticate, authorize('ADMIN'), asyncHandler(updateCharmSizesHandler))
adminSettingsRouter.patch('/customizer/charm-thicknesses', authenticate, authorize('ADMIN'), asyncHandler(updateCharmThicknessesHandler))
adminSettingsRouter.patch('/stand-pricing', authenticate, authorize('ADMIN'), asyncHandler(updateStandPricing))
adminSettingsRouter.patch('/nameplate-pricing', authenticate, authorize('ADMIN'), asyncHandler(updateNameplatePricing))
adminSettingsRouter.patch('/qr-stand-pricing', authenticate, authorize('ADMIN'), asyncHandler(updateQrStandPricing))
adminSettingsRouter.put('/qr-stand-pricing', authenticate, authorize('ADMIN'), asyncHandler(updateQrStandPricing))
adminSettingsRouter.patch('/customizer/qr-stand', authenticate, authorize('ADMIN'), asyncHandler(updateQrStandPricing))
adminSettingsRouter.put('/customizer/qr-stand', authenticate, authorize('ADMIN'), asyncHandler(updateQrStandPricing))
adminSettingsRouter.patch('/photo-lamp-pricing', authenticate, authorize('ADMIN'), asyncHandler(updatePhotoLampPricing))
adminSettingsRouter.put('/photo-lamp-pricing', authenticate, authorize('ADMIN'), asyncHandler(updatePhotoLampPricing))
adminSettingsRouter.patch('/customizer/photo-lamp', authenticate, authorize('ADMIN'), asyncHandler(updatePhotoLampPricing))
adminSettingsRouter.put('/customizer/photo-lamp', authenticate, authorize('ADMIN'), asyncHandler(updatePhotoLampPricing))
