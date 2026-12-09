import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { submitContactInquiry } from './contactController.js'
import { createPersistentRateLimiter } from '../auth/persistentRateLimiter.js'

export const contactRouter = Router()

// The form is open to anyone, so one visitor may send only a few messages in a while (stops the admin inbox being flooded).
const contactLimiter = createPersistentRateLimiter({
  prefix: 'contact_ip',
  max: 5,
  windowMs: 15 * 60 * 1000,
  message: 'You have sent several messages already. Please wait a few minutes before sending another.',
})

contactRouter.post('/', contactLimiter, asyncHandler(submitContactInquiry))
