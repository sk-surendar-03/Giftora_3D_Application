import cors from 'cors'
import express from 'express'
import { prisma } from './config/db.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import { authRouter } from './modules/auth/authRoutes.js'
import { categoryRouter } from './modules/categories/categoryRoutes.js'
import { productRouter } from './modules/products/productRoutes.js'
import { cartRouter } from './modules/cart/cartRoutes.js'
import { addressRouter } from './modules/addresses/addressRoutes.js'
import { checkoutRouter } from './modules/checkout/checkoutRoutes.js'
import { orderRouter } from './modules/orders/orderRoutes.js'
import { adminOrderRouter } from './modules/orders/adminOrderRoutes.js'
import { customerRouter } from './modules/customers/customerRoutes.js'
import { reportRouter } from './modules/reports/reportRoutes.js'
import { settingsRouter, adminSettingsRouter } from './modules/settings/settingsRoutes.js'
import { customizerRouter, customDesignRouter } from './modules/customizer/customizerRoutes.js'
import { standDesignerRouter, standDesignRouter } from './modules/standDesigner/standDesignRoutes.js'
import { nameplateDesignerRouter, nameplateDesignRouter } from './modules/nameplateDesigner/nameplateDesignRoutes.js'
import { qrStandDesignerRouter, qrStandDesignRouter } from './modules/qrStandDesigner/qrStandDesignRoutes.js'
import { photoLampDesignerRouter, photoLampDesignRouter } from './modules/lithophaneDesigner/lithophaneDesignRoutes.js'
import { wishlistRouter } from './modules/wishlist/wishlistRoutes.js'
import { contactRouter } from './modules/contact/contactRoutes.js'
import { adminInquiryRouter } from './modules/contact/adminInquiryRoutes.js'
import { adminPushRouter } from './modules/push/pushRoutes.js'
import { walletRouter, adminWalletRouter } from './modules/wallet/walletRoutes.js'
import { referralRouter, adminReferralRouter } from './modules/referral/referralRoutes.js'
import { paymentRouter, razorpayWebhook } from './modules/payments/paymentRoutes.js'

const app = express()

// The API runs behind proxies (Caddy, then nginx), so the address a request comes from is the proxy's, not the visitor's.
// Trusting the proxy on this machine makes req.ip the real visitor address, which the rate limits depend on: without it
// every customer would share ONE limit. TRUST_PROXY can be a hop count ("2"), "true", "false" or a subnet list.
const trustProxy = process.env.TRUST_PROXY
app.set('trust proxy', trustProxy === undefined || trustProxy === '' ? 'loopback' : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy === 'false' ? false : trustProxy)
app.disable('x-powered-by') // do not announce the framework

// Standard protective headers on every answer.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Strict-Transport-Security', 'max-age=15552000') // browsers use this only over HTTPS
  next()
})

app.use(cors({ origin: process.env.CORS_ORIGINS?.split(',') ?? '*', credentials: true }))
// Razorpay's webhook is signed over the exact raw bytes, so it must be read before express.json() touches the body.
app.post('/api/v1/payments/razorpay/webhook', express.raw({ type: '*/*', limit: '1mb' }), razorpayWebhook)

app.use(express.json())

app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'ok' })
})

// Separate from the plain liveness check above — this one actually
// round-trips to the database, so it fails honestly if Postgres/DATABASE_URL
// isn't reachable instead of always reporting "ok".
app.get('/api/v1/health/db', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    res.json({ status: 'ok', database: 'connected' })
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unreachable', message: err.message })
  }
})

app.use('/api/v1/auth', authRouter)
app.use('/api/v1/categories', categoryRouter)
app.use('/api/v1/products', productRouter)
app.use('/api/v1/cart', cartRouter)
app.use('/api/v1/addresses', addressRouter)
app.use('/api/v1/checkout', checkoutRouter)
app.use('/api/v1/orders', orderRouter)
app.use('/api/v1/admin/orders', adminOrderRouter)
app.use('/api/v1/admin/push', adminPushRouter)
app.use('/api/v1/wallet', walletRouter)
app.use('/api/v1/admin/wallet', adminWalletRouter)
app.use('/api/v1/referral', referralRouter)
app.use('/api/v1/payments', paymentRouter)
app.use('/api/v1/admin/referrals', adminReferralRouter)
app.use('/api/v1/admin/customers', customerRouter)
app.use('/api/v1/admin/reports', reportRouter)
app.use('/api/v1/admin/inquiries', adminInquiryRouter)
app.use('/api/v1/settings', settingsRouter)
app.use('/api/v1/admin/settings', adminSettingsRouter)
app.use('/api/v1/customizer', customizerRouter)
app.use('/api/v1/custom-designs', customDesignRouter)
app.use('/api/v1/stand-designer', standDesignerRouter)
app.use('/api/v1/stand-designs', standDesignRouter)
app.use('/api/v1/nameplate-designer', nameplateDesignerRouter)
app.use('/api/v1/nameplate-designs', nameplateDesignRouter)
app.use('/api/v1/qr-stand-designer', qrStandDesignerRouter)
app.use('/api/v1/qr-stand-designs', qrStandDesignRouter)
app.use('/api/v1/photo-lamp-designer', photoLampDesignerRouter)
app.use('/api/v1/photo-lamp-designs', photoLampDesignRouter)
app.use('/api/v1/wishlist', wishlistRouter)
app.use('/api/v1/contact', contactRouter)

app.use(notFoundHandler)
app.use(errorHandler)

export default app
