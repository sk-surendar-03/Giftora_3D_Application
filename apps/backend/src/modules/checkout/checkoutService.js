import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import { getOrCreateCart } from '../cart/cartService.js'
import { getPricingConfig, getCustomizerSizes, getCharmSizes, getCharmThicknesses, getCustomizerThicknesses, getCustomizerNfc, getCustomizerShipping, getStandPricingConfig, getNameplatePricingConfig, getQrStandPricingConfig, getPhotoLampPricingConfig } from '../settings/settingsService.js'
import { TEMPLATES } from "../customizer/designOptions.js"
import { calculateTotalCustomizationPriceCents } from '../settings/pricingCalculator.js'
import { priceForDesign, stlIsAvailable, toPublicDesign } from '../customizer/designService.js'
import { stlIsAvailable as standStlIsAvailable, toPublicDesign as toPublicStandDesign } from '../standDesigner/standDesignService.js'
import { priceForStand } from '../standDesigner/standDesignOptions.js'
import { stlIsAvailable as nameplateStlIsAvailable, toPublicNameplateDesign } from '../nameplateDesigner/nameplateDesignService.js'
import { priceForNameplate } from '../nameplateDesigner/nameplateDesignOptions.js'
import { stlIsAvailable as qrStandStlIsAvailable, toPublicQrStandDesign } from '../qrStandDesigner/qrStandDesignService.js'
import { priceForQrStand } from '../qrStandDesigner/qrStandDesignOptions.js'
import { stlIsAvailable as photoLampStlIsAvailable, toPublicLithophaneDesign } from '../lithophaneDesigner/lithophaneDesignService.js'
import { priceForLithophane } from '../lithophaneDesigner/lithophaneDesignOptions.js'

export async function reviewCheckout(userId, addressId) {
  const cart = await getOrCreateCart(userId)

  if (cart.items.length === 0) {
    throw new HttpError(400, 'Your cart is empty.')
  }

  const address = await prisma.address.findUnique({ where: { id: addressId } })
  if (!address || address.userId !== userId) {
    throw new HttpError(404, 'Address not found.')
  }

  const [{ perCharacterPriceCents, baseCharacters, basePriceCents }, { sizes: adminSizes }, { thicknesses: adminThicknesses }, standPricingConfig, nameplatePricingConfig, qrStandPricingConfig, photoLampPricingConfig, { methods: shippingMethods }] =
    await Promise.all([getPricingConfig(), getCustomizerSizes(), getCustomizerThicknesses(), getStandPricingConfig(), getNameplatePricingConfig(), getQrStandPricingConfig(), getPhotoLampPricingConfig(), getCustomizerShipping()])
  const { priceCents: nfcAddOnCents } = await getCustomizerNfc()
  const { sizes: charmSizes } = await getCharmSizes()
  const { thicknesses: charmThicknesses } = await getCharmThicknesses()

  let subtotalCents = 0
  const items = []
  for (const item of cart.items) {
    const isCustom = item.itemType === 'CUSTOM_DESIGN'
    const isStand = item.itemType === 'STAND_DESIGN'
    const isNameplate = item.itemType === 'NAMEPLATE_DESIGN'
    const isQrStand = item.itemType === 'QR_STAND_DESIGN'
    const isLithophane = item.itemType === 'LITHOPHANE_DESIGN'
    const design = item.customDesign
    const standDesign = item.standDesign
    const nameplateDesign = item.nameplateDesign
    const qrStandDesign = item.qrStandDesign
    const lithophaneDesign = item.lithophaneDesign
    const product = item.product

    let available, currentUnitPriceCents, title, productSnapshot, designSnapshot, standDesignSnapshot, nameplateDesignSnapshot, qrStandDesignSnapshot, lithophaneDesignSnapshot

    if (isLithophane) {
      // ─── LITHOPHANE_DESIGN ────────────────────────────────────────────
      available = lithophaneDesign ? await photoLampStlIsAvailable(lithophaneDesign) : false
      currentUnitPriceCents = priceForLithophane(
        lithophaneDesign?.templateId,
        lithophaneDesign?.solidVolumeCm3 ?? 0,
        lithophaneDesign?.designConfig ?? {},
        photoLampPricingConfig
      )
      title = lithophaneDesign?.title ?? 'Lithophane Photo Lamp'
      productSnapshot = null
      designSnapshot = null
      standDesignSnapshot = null
      nameplateDesignSnapshot = null
      qrStandDesignSnapshot = null
      lithophaneDesignSnapshot = lithophaneDesign ? toPublicLithophaneDesign(lithophaneDesign) : null
    } else if (isQrStand) {
      // ─── QR_STAND_DESIGN ──────────────────────────────────────────────
      available = qrStandDesign ? await qrStandStlIsAvailable(qrStandDesign) : false
      currentUnitPriceCents = priceForQrStand(
        qrStandDesign?.templateId,
        qrStandDesign?.solidVolumeCm3 ?? 0,
        qrStandDesign?.designConfig ?? {},
        qrStandPricingConfig
      )
      title = qrStandDesign?.title ?? 'QR Stand design'
      productSnapshot = null
      designSnapshot = null
      standDesignSnapshot = null
      nameplateDesignSnapshot = null
      qrStandDesignSnapshot = qrStandDesign ? toPublicQrStandDesign(qrStandDesign) : null
      lithophaneDesignSnapshot = null
    } else if (isNameplate) {
      // ─── NAMEPLATE_DESIGN ─────────────────────────────────────────────
      available = nameplateDesign ? await nameplateStlIsAvailable(nameplateDesign) : false
      currentUnitPriceCents = priceForNameplate(
        nameplateDesign?.nameplateType,
        nameplateDesign?.solidVolumeCm3 ?? 0,
        nameplateDesign?.designConfig ?? {},
        nameplatePricingConfig
      )
      title = nameplateDesign?.title ?? 'Nameplate design'
      productSnapshot = null
      designSnapshot = null
      standDesignSnapshot = null
      nameplateDesignSnapshot = nameplateDesign ? toPublicNameplateDesign(nameplateDesign) : null
      qrStandDesignSnapshot = null
      lithophaneDesignSnapshot = null
    } else if (isStand) {
      // ─── STAND_DESIGN ─────────────────────────────────────────────────
      available = standDesign ? await standStlIsAvailable(standDesign) : false
      const charPrice = priceForStand(standDesign?.category, standDesign?.solidVolumeCm3 ?? 0, standPricingConfig)
      currentUnitPriceCents = charPrice
      title = standDesign?.title ?? 'Stand design'
      productSnapshot = null
      designSnapshot = null
      standDesignSnapshot = standDesign ? toPublicStandDesign(standDesign) : null
      nameplateDesignSnapshot = null
      qrStandDesignSnapshot = null
      lithophaneDesignSnapshot = null
    } else if (isCustom) {
      // ─── CUSTOM_DESIGN ────────────────────────────────────────────────
      available = await stlIsAvailable(design)
      const charPrice = priceForDesign(design.params, perCharacterPriceCents, baseCharacters, basePriceCents)
      const sizePriceCents = (TEMPLATES[design.params.templateId]?.charmOnly ? charmSizes : adminSizes).find((s) => s.name === design.params.size)?.priceCents ?? 0
      const thicknessPriceCents = (TEMPLATES[design.params.templateId]?.charmOnly ? charmThicknesses : adminThicknesses).find((t) => t.name === design.params.thickness)?.priceCents ?? 0
      const nfcPriceCents = design.params.nfcPocketMm ? nfcAddOnCents : 0
      currentUnitPriceCents = charPrice + sizePriceCents + thicknessPriceCents + nfcPriceCents
      title = design.title
      productSnapshot = null
      designSnapshot = toPublicDesign(design)
      standDesignSnapshot = null
      nameplateDesignSnapshot = null
      qrStandDesignSnapshot = null
      lithophaneDesignSnapshot = null
    } else {
      // ─── PRODUCT ──────────────────────────────────────────────────────
      available = product?.isActive ?? false
      const matOpts = Array.isArray(product?.materialOptions) ? product.materialOptions : []
      const sizeOpts = Array.isArray(product?.sizeOptions) ? product.sizeOptions : []
      const selMat = matOpts.find((m) => m.name === item.customization?.material)
      if (selMat) {
        currentUnitPriceCents = selMat.priceCents
        const selSize = sizeOpts.find((s) => s.name === item.customization?.size)
        if (selSize) currentUnitPriceCents += (selSize.additionalCents || 0)
      } else if (item.customization?.text) {
        currentUnitPriceCents = calculateTotalCustomizationPriceCents(item.customization.text, item.customization?.subtitle, perCharacterPriceCents, baseCharacters, basePriceCents)
      } else {
        currentUnitPriceCents = product?.priceCents ?? 0
      }
      title = product?.name ?? 'Product'
      productSnapshot = product
        ? { id: product.id, slug: product.slug, name: product.name, images: product.images, shippingCents: product.shippingCents ?? 0 }
        : null
      designSnapshot = null
      standDesignSnapshot = null
      nameplateDesignSnapshot = null
      qrStandDesignSnapshot = null
      lithophaneDesignSnapshot = null
    }

    const priceChanged = currentUnitPriceCents !== item.unitPriceCents
    const lineTotalCents = available ? currentUnitPriceCents * item.quantity : 0
    if (available) subtotalCents += lineTotalCents

    items.push({
      id: item.id,
      itemType: item.itemType,
      productId: item.productId,
      title,
      product: productSnapshot,
      design: designSnapshot,
      stand: standDesignSnapshot,
      standDesign: standDesignSnapshot,
      nameplate: nameplateDesignSnapshot,
      nameplateDesign: nameplateDesignSnapshot,
      qrStand: qrStandDesignSnapshot,
      qrStandDesign: qrStandDesignSnapshot,
      lithophane: lithophaneDesignSnapshot,
      lithophaneDesign: lithophaneDesignSnapshot,
      quantity: item.quantity,
      customization: item.customization,
      cartUnitPriceCents: item.unitPriceCents,
      currentUnitPriceCents,
      lineTotalCents,
      available,
      priceChanged,
    })
  }

  const issues = []
  for (const item of items) {
    if (!item.available) {
      issues.push({ itemId: item.id, code: 'unavailable', blocking: true, message: `${item.title} is no longer available and must be removed from your cart.` })
    } else if (item.priceChanged) {
      issues.push({
        itemId: item.id,
        code: 'price-changed',
        blocking: false,
        message: `${item.title}'s price has changed from ${(item.cartUnitPriceCents / 100).toFixed(2)} to ${(item.currentUnitPriceCents / 100).toFixed(2)}.`,
      })
    }
  }

  const hasBlockingIssues = issues.some((issue) => issue.blocking)

  let shippingCents = 0
  for (const item of cart.items) {
    const selMethod = item.customization?.shippingMethod
    if (selMethod && typeof selMethod.name === 'string') {
      // Re-resolve against server config ΓÇö never trust stored price
      const serverMethod = shippingMethods.find((m) => m.name === selMethod.name)
      if (serverMethod) {
        shippingCents += serverMethod.priceCents
      } else if (typeof selMethod.priceCents === 'number') {
        shippingCents += selMethod.priceCents
      }
    } else if (item.itemType === 'PRODUCT' && item.product?.shippingCents > 0) {
      shippingCents += item.product.shippingCents
    }
  }
  const totalCents = subtotalCents + shippingCents

  return {
    items,
    address,
    subtotalCents,
    shippingCents,
    totalCents,
    issues,
    canConfirm: !hasBlockingIssues,
  }
}
