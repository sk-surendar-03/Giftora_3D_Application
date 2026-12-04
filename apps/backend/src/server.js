import 'dotenv/config'
import app from './app.js'
import { prisma } from './config/db.js'
import { getOtpSecret } from './config/otpSecret.js'
import { cleanupExpiredRegistrationOtps } from './modules/auth/registrationOtpService.js'
import { cleanupExpiredRateLimits } from './modules/auth/persistentRateLimiter.js'
import { cleanupAbandonedLithophaneDesigns, megabytes, MIN_DAYS } from './modules/lithophaneDesigner/lithophaneCleanup.js'
import { expireUnpaidOrders, paymentGateway } from './modules/payments/paymentService.js'

// Fail-fast startup validation: ensure mandatory OTP_SECRET is configured
getOtpSecret()

const port = process.env.PORT || 4000

// Background periodic cleanup for expired abandoned registration records and rate limits (every 30 mins)
const cleanupInterval = setInterval(async () => {
  try {
    await Promise.all([
      cleanupExpiredRegistrationOtps(),
      cleanupExpiredRateLimits(),
    ])
  } catch (err) {
    console.error('Background cleanup error:', err.message)
  }
}, 30 * 60 * 1000)
cleanupInterval.unref()

// Lamp designs that were never ordered (their files are big) are removed by themselves, after 14 days unless
// LAMP_CLEANUP_DAYS says otherwise (0 switches it off). A design in a cart or on an order is never removed.
// LAMP_CLEANUP_DRY_RUN=true only logs what it would remove.
const rawLampDays = process.env.LAMP_CLEANUP_DAYS
const lampCleanupDays = rawLampDays === undefined || rawLampDays === '' ? 14 : Number(rawLampDays)
let lampCleanupTimer
let lampCleanupFirst
if (Number.isFinite(lampCleanupDays) && lampCleanupDays >= MIN_DAYS) {
  const runLampCleanup = async () => {
    try {
      const r = await cleanupAbandonedLithophaneDesigns({ olderThanDays: lampCleanupDays, dryRun: process.env.LAMP_CLEANUP_DRY_RUN === 'true' })
      if (r.found > 0) console.log(`[lamp cleanup] ${r.dryRun ? 'would remove' : 'removed'} ${r.dryRun ? r.found : r.deleted} lamp designs (about ${megabytes(r.bytes)} MB)`)
    } catch (err) {
      console.error('[lamp cleanup] error:', err.message)
    }
  }
  lampCleanupFirst = setTimeout(runLampCleanup, 5 * 60 * 1000)
  lampCleanupTimer = setInterval(runLampCleanup, 6 * 60 * 60 * 1000)
  lampCleanupFirst.unref()
  lampCleanupTimer.unref()
}

// Online payment: orders not paid within PAYMENT_EXPIRY_MINUTES are cancelled (wallet money returned). Only when Razorpay is on.
let paymentExpiryTimer
if (paymentGateway() === 'razorpay') {
  paymentExpiryTimer = setInterval(() => {
    expireUnpaidOrders().catch((err) => console.error('[payments] expiry check failed:', err.message))
  }, 5 * 60 * 1000)
  paymentExpiryTimer.unref()
}

const server = app.listen(port, () => {
  console.log(`Backend API listening on http://localhost:${port}`)
})

async function shutdown() {
  clearInterval(cleanupInterval)
  clearInterval(lampCleanupTimer)
  clearInterval(paymentExpiryTimer)
  clearTimeout(lampCleanupFirst)
  await prisma.$disconnect()
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
