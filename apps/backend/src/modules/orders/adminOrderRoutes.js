import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { authenticate, authorize } from '../auth/authMiddleware.js'
import { list, getById, updateStatus, retryRefund, downloadItemStl, downloadItemBaseStl, downloadItemCapStl, downloadItem3mf, itemPreview, itemPhoto } from './adminOrderController.js'

export const adminOrderRouter = Router()

// Every route here can see and change ANY customer's order — ADMIN only,
// no exceptions, no "owner or admin" fallback like the customer-facing
// order routes have.
adminOrderRouter.use(authenticate, authorize('ADMIN'))

adminOrderRouter.get('/', asyncHandler(list))
adminOrderRouter.get('/:id', asyncHandler(getById))
adminOrderRouter.patch('/:id/status', asyncHandler(updateStatus))
adminOrderRouter.post('/:id/retry-refund', asyncHandler(retryRefund))
adminOrderRouter.get('/:orderId/items/:itemId/stl', asyncHandler(downloadItemStl))
adminOrderRouter.get('/:orderId/items/:itemId/base-stl', asyncHandler(downloadItemBaseStl))
adminOrderRouter.get('/:orderId/items/:itemId/cap-stl', asyncHandler(downloadItemCapStl))
adminOrderRouter.get('/:orderId/items/:itemId/3mf', asyncHandler(downloadItem3mf))
adminOrderRouter.get('/:orderId/items/:itemId/preview', asyncHandler(itemPreview))
adminOrderRouter.get('/:orderId/items/:itemId/photo/:slotIndex', asyncHandler(itemPhoto))
adminOrderRouter.get('/:orderId/items/:itemId/photo', asyncHandler(itemPhoto))
