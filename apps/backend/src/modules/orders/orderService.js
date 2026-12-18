import { notifyNewOrder } from '../push/pushService.js'
import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import { generateOrderNumber } from './orderNumber.js'
import { parsePagination, buildMeta } from '../../utils/pagination.js'
import { stlIsAvailable, toPublicDesign } from '../customizer/designService.js'
import { stlIsAvailable as standStlIsAvailable, toPublicStandDesign } from '../standDesigner/standDesignService.js'
import { stlIsAvailable as nameplateStlIsAvailable, toPublicNameplateDesign } from '../nameplateDesigner/nameplateDesignService.js'
import { stlIsAvailable as qrStandStlIsAvailable, toPublicQrStandDesign } from '../qrStandDesigner/qrStandDesignService.js'
import { stlIsAvailable as photoLampStlIsAvailable, toPublicLithophaneDesign } from '../lithophaneDesigner/lithophaneDesignService.js'
import { getPricingConfig, getCustomizerSizes, getCharmSizes, getCharmThicknesses, getCustomizerThicknesses, getCustomizerNfc, getCustomizerShipping, getStandPricingConfig, getNameplatePricingConfig, getQrStandPricingConfig, getPhotoLampPricingConfig } from '../settings/settingsService.js'
import { TEMPLATES } from "../customizer/designOptions.js"
import { calculateTotalCustomizationPriceCents } from '../settings/pricingCalculator.js'
import { priceForDesign } from '../customizer/designService.js'
import { priceForStand } from '../standDesigner/standDesignOptions.js'
import { priceForNameplate } from '../nameplateDesigner/nameplateDesignOptions.js'
import { priceForQrStand } from '../qrStandDesigner/qrStandDesignOptions.js'
import { priceForLithophane } from '../lithophaneDesigner/lithophaneDesignOptions.js'
import { resolveTrackingUrl } from './carrierTracking.js'
import { planOrderWallet, recordOrderWallet, settleOrderOnStatusChange } from '../wallet/walletService.js'
import { considerOrderForReferral, settleReferralOnStatusChange } from '../referral/referralService.js'
import { onOrderCancelledOrRefunded } from '../payments/paymentService.js'

const CART_INCLUDE = { items: { include: { product: true, customDesign: true, standDesign: true, nameplateDesign: true, qrStandDesign: true, lithophaneDesign: true }, orderBy: { createdAt: 'asc' } } }
const ORDER_INCLUDE = { items: { include: { customDesign: true, standDesign: true, nameplateDesign: true, qrStandDesign: true, lithophaneDesign: true } }, payment: { select: { status: true, provider: true, method: true, amountCents: true, refundedCents: true, paidAt: true, failureReason: true } } }

/**
 * Shapes an order for the API: each custom-design line carries a `design`
 * summary, each stand line a `stand` summary, and each nameplate line a `nameplate` summary (never storage keys).
 * `admin` additionally exposes the stored file's metadata and parameters.
 */
export function serializeOrder(order, { admin = false } = {}) {
  if (!order) return order
  return {
    ...order,
    items: order.items.map(({ customDesign, standDesign, nameplateDesign, qrStandDesign, lithophaneDesign, ...item }) => ({
      ...item,
      ...(customDesign !== undefined ? { design: toPublicDesign(customDesign, { admin }) } : {}),
      ...(standDesign !== undefined ? { stand: toPublicStandDesign(standDesign, { admin }) } : {}),
      ...(nameplateDesign !== undefined ? { nameplate: toPublicNameplateDesign(nameplateDesign, { admin }) } : {}),
      ...(qrStandDesign !== undefined ? { qrStand: toPublicQrStandDesign(qrStandDesign, { admin }) } : {}),
      ...(lithophaneDesign !== undefined ? { lithophane: toPublicLithophaneDesign(lithophaneDesign, { admin }) } : {}),
    })),
  }
}

function addressSnapshotFrom(address) {
  return {
    fullName: address.fullName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
  }
}

// Orders this process has just created (a repeated request that returns an existing order is not in here).
const justCreated = new WeakSet()

/** Creates the order; the admins' phones are told about a new one (best effort, never delays or fails the order). */
export async function createOrder(userId, input) {
  const order = await createOrderCore(userId, input)
  if (justCreated.has(order)) {
    justCreated.delete(order)
    prisma.user
      .findUnique({ where: { id: userId }, select: { name: true } })
      .catch(() => null)
      .then((user) => notifyNewOrder({ ...order, user: user ?? undefined }))
      .catch(() => {})
  }
  return order
}

async function createOrderCore(userId, { addressId, idempotencyKey, customerNote, useWallet = false }) {
  if (idempotencyKey) {
    const existing = await prisma.order.findUnique({ where: { idempotencyKey }, include: ORDER_INCLUDE })
    if (existing) {
      // A repeated submission with the same key (double-click, a retried
      // network request, etc.) returns the order that was already created
      // instead of creating a second one.
      if (existing.userId !== userId) throw new HttpError(409, 'This order request has already been used.')
      return serializeOrder(existing)
    }
  }

  const address = await prisma.address.findUnique({ where: { id: addressId } })
  if (!address || address.userId !== userId) {
    throw new HttpError(404, 'Address not found.')
  }

  // Everything that reads the cart/products and then writes the order +
  // clears the cart happens inside one transaction: if any validation
  // fails or the write fails partway, nothing is committed ΓÇö the cart is
  // never cleared without a real, persisted order existing, and no order
  // is left referencing items that were never actually removed.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const cart = await tx.cart.findUnique({ where: { userId }, include: CART_INCLUDE })
        if (!cart || cart.items.length === 0) {
          throw new HttpError(400, 'Your cart is empty.')
        }

        // A catalog line is unavailable once its product is deactivated; a
        // custom design once its STL is no longer stored; a stand design once
        // its STL is missing too.
        const unavailable = []
        for (const item of cart.items) {
          if (item.itemType === 'CUSTOM_DESIGN') {
            if (!(await stlIsAvailable(item.customDesign))) unavailable.push({ name: item.customDesign.title })
          } else if (item.itemType === 'STAND_DESIGN') {
            if (!(await standStlIsAvailable(item.standDesign))) unavailable.push({ name: item.standDesign.title })
          } else if (item.itemType === 'NAMEPLATE_DESIGN') {
            if (!(await nameplateStlIsAvailable(item.nameplateDesign))) unavailable.push({ name: item.nameplateDesign.title })
          } else if (item.itemType === 'QR_STAND_DESIGN') {
            if (!(await qrStandStlIsAvailable(item.qrStandDesign))) unavailable.push({ name: item.qrStandDesign.title })
          } else if (item.itemType === 'LITHOPHANE_DESIGN') {
            if (!(await photoLampStlIsAvailable(item.lithophaneDesign))) unavailable.push({ name: item.lithophaneDesign.title })
          } else if (!item.product?.isActive) {
            unavailable.push({ name: item.product?.name ?? 'An item' })
          }
        }
        if (unavailable.length > 0) {
          throw new HttpError(409, `${unavailable.map((i) => i.name).join(', ')} ${unavailable.length > 1 ? 'are' : 'is'} no longer available. Please remove ${unavailable.length > 1 ? 'them' : 'it'} from your cart before placing this order.`)
        }

        // Recompute every price from current admin config — never trust the
        // cart snapshot alone. If any price has changed since the item was
        // added to the cart, refuse the order so the customer can refresh
        // checkout instead of being silently charged a different amount.
        const [{ perCharacterPriceCents, baseCharacters, basePriceCents }, { sizes: adminSizes }, { thicknesses: adminThicknesses }, standPricingConfig, nameplatePricingConfig, qrStandPricingConfig, photoLampPricingConfig, { methods: shippingMethods }] =
          await Promise.all([
            getPricingConfig(),
            getCustomizerSizes(),
            getCustomizerThicknesses(),
            getStandPricingConfig(),
            getNameplatePricingConfig(),
            getQrStandPricingConfig(),
            getPhotoLampPricingConfig(),
            getCustomizerShipping(),
          ])

        const { priceCents: nfcAddOnCents } = await getCustomizerNfc()
        const { sizes: charmSizes } = await getCharmSizes()
        const { thicknesses: charmThicknesses } = await getCharmThicknesses()
        const recomputedPrices = new Map()
        const priceChangedItems = []
        for (const item of cart.items) {
          let currentUnitPriceCents
          if (item.itemType === 'CUSTOM_DESIGN') {
            const charPrice = priceForDesign(item.customDesign.params, perCharacterPriceCents, baseCharacters, basePriceCents)
            const sizePriceCents = (TEMPLATES[item.customDesign.params.templateId]?.charmOnly ? charmSizes : adminSizes).find((s) => s.name === item.customDesign.params.size)?.priceCents ?? 0
            const thicknessPriceCents = (TEMPLATES[item.customDesign.params.templateId]?.charmOnly ? charmThicknesses : adminThicknesses).find((t) => t.name === item.customDesign.params.thickness)?.priceCents ?? 0
            const nfcPriceCents = item.customDesign.params.nfcPocketMm ? nfcAddOnCents : 0
            currentUnitPriceCents = charPrice + sizePriceCents + thicknessPriceCents + nfcPriceCents
          } else if (item.itemType === 'STAND_DESIGN') {
            currentUnitPriceCents = priceForStand(item.standDesign.category, item.standDesign.solidVolumeCm3 ?? 0, standPricingConfig)
          } else if (item.itemType === 'NAMEPLATE_DESIGN') {
            currentUnitPriceCents = priceForNameplate(item.nameplateDesign.nameplateType, item.nameplateDesign.solidVolumeCm3 ?? 0, item.nameplateDesign.designConfig, nameplatePricingConfig)
          } else if (item.itemType === 'QR_STAND_DESIGN') {
            currentUnitPriceCents = priceForQrStand(item.qrStandDesign.templateId, item.qrStandDesign.solidVolumeCm3 ?? 0, item.qrStandDesign.designConfig, qrStandPricingConfig)
          } else if (item.itemType === 'LITHOPHANE_DESIGN') {
            currentUnitPriceCents = priceForLithophane(item.lithophaneDesign.templateId, item.lithophaneDesign.solidVolumeCm3 ?? 0, item.lithophaneDesign.designConfig, photoLampPricingConfig)
          } else {
            const matOpts = Array.isArray(item.product?.materialOptions) ? item.product.materialOptions : []
            const sizeOpts = Array.isArray(item.product?.sizeOptions) ? item.product.sizeOptions : []
            const selMat = matOpts.find((m) => m.name === item.customization?.material)
            if (selMat) {
              currentUnitPriceCents = selMat.priceCents
              const selSize = sizeOpts.find((s) => s.name === item.customization?.size)
              if (selSize) currentUnitPriceCents += (selSize.additionalCents || 0)
            } else if (item.customization?.text) {
              currentUnitPriceCents = calculateTotalCustomizationPriceCents(item.customization.text, item.customization?.subtitle, perCharacterPriceCents, baseCharacters, basePriceCents)
            } else {
              currentUnitPriceCents = item.product?.priceCents ?? 0
            }
          }
          recomputedPrices.set(item.id, currentUnitPriceCents)
          if (currentUnitPriceCents !== item.unitPriceCents) {
            priceChangedItems.push(item.customDesign?.title || item.standDesign?.title || item.nameplateDesign?.title || item.qrStandDesign?.title || item.lithophaneDesign?.title || item.product?.name || 'An item')
          }
        }

        if (priceChangedItems.length > 0) {
          throw new HttpError(409, `Prices have changed for: ${priceChangedItems.join(', ')}. Please refresh your cart and checkout before placing this order.`)
        }

        // Recompute shipping from server config
        const shippingCents = cart.items.reduce((sum, item) => {
          const selMethod = item.customization?.shippingMethod
          if (selMethod && typeof selMethod.name === 'string') {
            const serverMethod = shippingMethods.find((m) => m.name === selMethod.name)
            return sum + (serverMethod ? serverMethod.priceCents : (typeof selMethod.priceCents === 'number' ? selMethod.priceCents : 0))
          }
          if (item.itemType === 'PRODUCT' && item.product?.shippingCents > 0) {
            return sum + item.product.shippingCents * item.quantity
          }
          return sum
        }, 0)

        const subtotalCents = cart.items.reduce((sum, item) => sum + (recomputedPrices.get(item.id) ?? item.unitPriceCents) * item.quantity, 0)
        const totalCents = subtotalCents + shippingCents

        // Wallet money used (if the customer asked) and the credits this order will earn (locked until delivery).
        const wallet = await planOrderWallet(tx, userId, { subtotalCents, totalCents, useWallet })

        const order = await tx.order.create({
          data: {
            walletCents: wallet.walletCents,
            creditsEarned: wallet.creditsEarned,
            creditsStatus: wallet.creditsStatus,
            orderNumber: generateOrderNumber(),
            idempotencyKey: idempotencyKey ?? null,
            userId,
            addressId: address.id,
            shippingAddress: addressSnapshotFrom(address),
            customerNote: customerNote ?? null,
            subtotalCents,
            shippingCents,
            totalCents,
            items: {
              create: cart.items.map((item) => {
                const currentPrice = recomputedPrices.get(item.id) ?? item.unitPriceCents
                if (item.itemType === 'CUSTOM_DESIGN') {
                  return {
                    // Standalone design: no product. The design title is the
                    // name snapshot and the validated params are snapshotted
                    // on the line; the STL stays linked via customDesignId.
                    itemType: 'CUSTOM_DESIGN',
                    customDesignId: item.customDesignId,
                    productName: item.customDesign.title,
                    productSlug: null,
                    productImage: null,
                    quantity: item.quantity,
                    customization: { ...item.customDesign.params, ...(item.customization ?? {}) },
                    unitPriceCents: currentPrice,
                  }
                }
                if (item.itemType === 'STAND_DESIGN') {
                  return {
                    // Standalone stand: same shape as a custom design line,
                    // with the stand's own config snapshotted on the line.
                    itemType: 'STAND_DESIGN',
                    standDesignId: item.standDesignId,
                    productName: item.standDesign.title,
                    productSlug: null,
                    productImage: null,
                    quantity: item.quantity,
                    customization: { ...item.standDesign.designConfig, ...(item.customization ?? {}) },
                    unitPriceCents: currentPrice,
                  }
                }
                if (item.itemType === 'NAMEPLATE_DESIGN') {
                  return {
                    itemType: 'NAMEPLATE_DESIGN',
                    nameplateDesignId: item.nameplateDesignId,
                    productName: item.nameplateDesign.title,
                    productSlug: null,
                    productImage: null,
                    quantity: item.quantity,
                    customization: { ...item.nameplateDesign.designConfig, ...(item.customization ?? {}) },
                    unitPriceCents: currentPrice,
                  }
                }
                if (item.itemType === 'QR_STAND_DESIGN') {
                  return {
                    itemType: 'QR_STAND_DESIGN',
                    qrStandDesignId: item.qrStandDesignId,
                    productName: item.qrStandDesign.title,
                    productSlug: null,
                    productImage: null,
                    quantity: item.quantity,
                    customization: { ...item.qrStandDesign.designConfig, ...(item.customization ?? {}) },
                    unitPriceCents: currentPrice,
                  }
                }
                if (item.itemType === 'LITHOPHANE_DESIGN') {
                  return {
                    itemType: 'LITHOPHANE_DESIGN',
                    lithophaneDesignId: item.lithophaneDesignId,
                    productName: item.lithophaneDesign.title,
                    productSlug: null,
                    productImage: null,
                    quantity: item.quantity,
                    customization: { ...item.lithophaneDesign.designConfig, ...(item.customization ?? {}) },
                    unitPriceCents: currentPrice,
                  }
                }
                return {
                  itemType: 'PRODUCT',
                  productId: item.productId,
                  productName: item.product.name,
                  productSlug: item.product.slug,
                  productImage: item.product.images?.[0] ?? null,
                  quantity: item.quantity,
                  customization: item.customization ?? undefined,
                  unitPriceCents: currentPrice,
                }
              }),
            },
          },
          include: ORDER_INCLUDE,
        })

        // Take the wallet money and lock the credits in the same transaction (a failure undoes the whole order).
        await recordOrderWallet(tx, order)

        // A referred friend's first order may qualify for the referral reward (never blocks the order).
        try {
          await considerOrderForReferral(tx, order)
        } catch (err) {
          console.error('[referral] could not check a new order -', err?.message || err)
        }

        // Clear the cart only now that the order has actually been created
        // (same transaction ΓÇö both commit together or neither does).
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } })

        const created = serializeOrder(order)
        justCreated.add(created)
        return created
      })
    } catch (err) {
      if (err.code === 'P2002' && err.meta?.target?.includes?.('orderNumber')) {
        // Astronomically unlikely collision on the random order number ΓÇö
        // retry with a freshly generated one rather than failing the order.
        continue
      }
      if (err.code === 'P2002' && err.meta?.target?.includes?.('idempotencyKey')) {
        // Lost a race with a concurrent identical request ΓÇö return the
        // order the other request just created instead of erroring.
        const existing = await prisma.order.findUnique({ where: { idempotencyKey }, include: ORDER_INCLUDE })
        if (existing) return serializeOrder(existing)
      }
      throw err
    }
  }

  throw new HttpError(500, 'Could not create the order. Please try again.')
}

export async function listOrders(userId) {
  const orders = await prisma.order.findMany({ where: { userId }, include: ORDER_INCLUDE, orderBy: { createdAt: 'desc' } })
  return orders.map((order) => serializeOrder(order))
}

export async function getOrder(userId, orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE })
  if (!order || order.userId !== userId) {
    throw new HttpError(404, 'Order not found.')
  }
  return serializeOrder(order)
}

// The admin list only needs each line's type (no design join); the detail and
// status-update responses include the full design record (admin view).
const USER_SELECT = { select: { id: true, name: true, email: true } }
const ADMIN_ORDER_LIST_INCLUDE = { items: true, user: USER_SELECT }
const ADMIN_ORDER_INCLUDE = { items: { include: { customDesign: true, standDesign: true, nameplateDesign: true, qrStandDesign: true } }, user: USER_SELECT, payment: true }

/**
 * Unlike `listOrders`/`getOrder` above (scoped to the calling customer),
 * these three are for the admin order-management screens and deliberately
 * have no `userId` filter ΓÇö an admin can see and manage every customer's
 * orders. Access to these functions must only ever be reached through a
 * route gated by `authorize('ADMIN')` (see adminOrderRoutes.js).
 */
export async function listOrdersForAdmin({ page, pageSize, search, status, type, from, to }) {
  const pagination = parsePagination({ page, pageSize })

  const where = {
    ...(status ? { status } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
    // Orders containing at least one line of the given kind (PRODUCT,
    // CUSTOM_DESIGN or STAND_DESIGN).
    ...(type ? { items: { some: { itemType: type } } } : {}),
    // No `mode: 'insensitive'` (Postgres-only) ΓÇö MySQL's default collation
    // is already case-insensitive.
    ...(search
      ? {
          OR: [
            { orderNumber: { contains: search } },
            { user: { name: { contains: search } } },
            { user: { email: { contains: search } } },
            // Also matches product names and custom design titles (which
            // contain the customer's text).
            { items: { some: { productName: { contains: search } } } },
          ],
        }
      : {}),
  }

  const [orders, total] = await Promise.all([
    prisma.order.findMany({ where, include: ADMIN_ORDER_LIST_INCLUDE, orderBy: { createdAt: 'desc' }, skip: pagination.skip, take: pagination.take }),
    prisma.order.count({ where }),
  ])

  return { orders: orders.map((order) => serializeOrder(order, { admin: true })), meta: buildMeta(pagination, total) }
}

export async function getOrderForAdmin(orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ADMIN_ORDER_INCLUDE })
  if (!order) throw new HttpError(404, 'Order not found.')
  return serializeOrder(order, { admin: true })
}

// The allowed order-processing workflow. A terminal status (CANCELLED,
// REFUNDED) has no further transitions. Anything not listed as a valid
// "next" status for the order's current status is rejected ΓÇö this is the
// backend validation the requirements ask for, not just accepting any enum
// value.
//
// In stores without online payment gateway webhooks (e.g. cash on delivery,
// manual invoice, or admin-managed fulfillment), an order placed by a customer
// starts in PENDING and can transition directly to PAID (payment confirmed) or
// PROCESSING (manufacturing / production started), or CANCELLED.
const ALLOWED_TRANSITIONS = {
  PENDING: ['PAID', 'PROCESSING', 'CANCELLED'],
  PAID: ['PROCESSING', 'CANCELLED', 'REFUNDED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
}

export async function updateOrderStatus(orderId, input) {
  const order = await prisma.order.findUnique({ where: { id: orderId } })
  if (!order) throw new HttpError(404, 'Order not found.')

  const isLegacy = typeof input === 'string'
  const nextStatus = isLegacy ? input : input?.status
  const shippingCarrier = !isLegacy ? input?.shippingCarrier : undefined
  const trackingNumber = !isLegacy ? input?.trackingNumber : undefined
  const trackingUrl = !isLegacy ? input?.trackingUrl : undefined

  const data = {}

  if (nextStatus !== undefined && nextStatus !== order.status) {
    if (!ALLOWED_TRANSITIONS[order.status]?.includes(nextStatus)) {
      throw new HttpError(400, `Cannot change an order from ${order.status} to ${nextStatus}.`)
    }
    data.status = nextStatus
  }

  if (shippingCarrier !== undefined) {
    data.shippingCarrier = typeof shippingCarrier === 'string' && shippingCarrier.trim() ? shippingCarrier.trim() : null
  }

  if (trackingNumber !== undefined) {
    data.trackingNumber = typeof trackingNumber === 'string' && trackingNumber.trim() ? trackingNumber.trim() : null
  }

  if (trackingUrl !== undefined) {
    if (typeof trackingUrl === 'string' && trackingUrl.trim()) {
      const trimmedUrl = trackingUrl.trim()
      if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
        throw new HttpError(400, 'Tracking URL must be a valid http or https URL.')
      }
      data.trackingUrl = trimmedUrl
    } else {
      data.trackingUrl = null
    }
  }

  // Auto-generate canonical carrier URL if trackingUrl is not explicitly set
  const effectiveCarrier = data.shippingCarrier !== undefined ? data.shippingCarrier : order.shippingCarrier
  const effectiveTrackingNum = data.trackingNumber !== undefined ? data.trackingNumber : order.trackingNumber
  const effectiveTrackingUrl = data.trackingUrl !== undefined ? data.trackingUrl : order.trackingUrl

  if (!effectiveTrackingUrl && effectiveCarrier && effectiveTrackingNum) {
    const autoUrl = resolveTrackingUrl(effectiveCarrier, effectiveTrackingNum)
    if (autoUrl) {
      data.trackingUrl = autoUrl
    }
  }

  if (isLegacy && nextStatus === order.status) {
    throw new HttpError(400, `This order is already ${nextStatus}.`)
  }

  if (Object.keys(data).length === 0) {
    const existing = await prisma.order.findUnique({ where: { id: orderId }, include: ADMIN_ORDER_INCLUDE })
    return serializeOrder(existing, { admin: true })
  }

  // The status change and its credit / wallet effects commit together or not at all.
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.order.update({
      where: { id: orderId },
      data,
      include: ADMIN_ORDER_INCLUDE,
    })
    if (data.status) {
      await settleOrderOnStatusChange(tx, order, data.status)
      await settleReferralOnStatusChange(tx, order, data.status)
    }
    return result
  })

  // A cancelled or refunded order: money paid online goes back to the customer's bank (recorded on the payment, never throws).
  if (data.status === 'CANCELLED' || data.status === 'REFUNDED') await onOrderCancelledOrRefunded(orderId)

  return serializeOrder(updated, { admin: true })
}
