import { prisma } from '../../config/db.js'
import { HttpError } from '../../utils/httpError.js'
import { getPricingConfig, getCustomizerSizes, getCharmSizes, getCharmThicknesses, getCustomizerThicknesses, getCustomizerNfc, getCustomizerShipping, getStandPricingConfig, getNameplatePricingConfig, getQrStandPricingConfig, getPhotoLampPricingConfig } from '../settings/settingsService.js'
import { TEMPLATES } from "../customizer/designOptions.js"
import { calculateTotalCustomizationPriceCents } from '../settings/pricingCalculator.js'
import { priceForDesign, stlIsAvailable } from '../customizer/designService.js'
import { priceForStand } from '../standDesigner/standDesignOptions.js'
import { priceForNameplate } from '../nameplateDesigner/nameplateDesignOptions.js'
import { priceForQrStand } from '../qrStandDesigner/qrStandDesignOptions.js'
import { stlIsAvailable as qrStandStlIsAvailable } from '../qrStandDesigner/qrStandDesignService.js'
import { priceForLithophane } from '../lithophaneDesigner/lithophaneDesignOptions.js'
import { stlIsAvailable as photoLampStlIsAvailable } from '../lithophaneDesigner/lithophaneDesignService.js'

const CART_ITEM_INCLUDE = { product: true, customDesign: true, standDesign: true, nameplateDesign: true, qrStandDesign: true, lithophaneDesign: true }
const CART_INCLUDE = { items: { include: CART_ITEM_INCLUDE, orderBy: { createdAt: 'asc' } } }

const MAX_CUSTOM_QUANTITY = 10

export async function getOrCreateCart(userId) {
  const existing = await prisma.cart.findUnique({ where: { userId }, include: CART_INCLUDE })
  if (existing) return existing
  return prisma.cart.create({ data: { userId }, include: CART_INCLUDE })
}

// Two cart lines are "the same product" when the choices match. Key order and the shipping method's
// extra details (days, a price saved at another time) must not make them look different.
function normalizeCustomization(c) {
  if (!c || typeof c !== 'object') return null
  const out = {}
  for (const key of Object.keys(c).sort()) {
    const v = c[key]
    out[key] = key === 'shippingMethod' && v && typeof v === 'object' ? { name: v.name } : v
  }
  return out
}

export function sameCustomization(a, b) {
  return JSON.stringify(normalizeCustomization(a)) === JSON.stringify(normalizeCustomization(b))
}

/**
 * Resolve a client-supplied shipping method against the server's configured
 * list. The price ALWAYS comes from the server ΓÇö any price sent by the client
 * is ignored. Returns null if no method was requested, the server's method
 * object otherwise. Throws 400 on an unknown name.
 */
export async function resolveShippingMethod(clientMethod, productMethods = [], loadGlobal = getCustomizerShipping) {
  if (!clientMethod || typeof clientMethod.name !== 'string' || !clientMethod.name.trim()) return null
  // An ordinary product has its own shipping options (set per product in admin): those come first.
  const own = Array.isArray(productMethods) ? productMethods.find((m) => m && m.name === clientMethod.name && Number.isInteger(m.priceCents)) : null
  if (own) return { ...own }
  const { methods } = await loadGlobal()
  const serverMethod = methods.find((m) => m.name === clientMethod.name)
  if (!serverMethod) throw new HttpError(400, `Unknown shipping method: ${clientMethod.name}`)
  return serverMethod
}

export async function addItem(userId, { productId, quantity, customization }) {
  const product = await prisma.product.findUnique({ where: { id: productId } })
  if (!product || !product.isActive) {
    throw new HttpError(404, 'Product not found or unavailable.')
  }

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.itemType === 'PRODUCT' && item.productId === productId && sameCustomization(item.customization, customization))

  if (existingItem) {
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  let unitPriceCents
  const matOpts = Array.isArray(product.materialOptions) ? product.materialOptions : []
  const sizeOpts = Array.isArray(product.sizeOptions) ? product.sizeOptions : []
  const selMat = matOpts.find((m) => m.name === customization?.material)
  if (selMat) {
    unitPriceCents = selMat.priceCents
    const selSize = sizeOpts.find((s) => s.name === customization?.size)
    if (selSize) unitPriceCents += (selSize.additionalCents || 0)
  } else if (customization?.text) {
    const { perCharacterPriceCents, baseCharacters, basePriceCents } = await getPricingConfig()
    unitPriceCents = calculateTotalCustomizationPriceCents(customization.text, customization?.subtitle, perCharacterPriceCents, baseCharacters, basePriceCents)
  } else {
    unitPriceCents = product.priceCents
  }

  // Resolve shipping method against server config ΓÇö never trust client price.
  const resolvedShipping = await resolveShippingMethod(customization?.shippingMethod, product.shippingMethods)
  const safeCustomization = customization ? { ...customization } : {}
  if (resolvedShipping) safeCustomization.shippingMethod = resolvedShipping

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'PRODUCT',
      productId,
      quantity,
      customization: Object.keys(safeCustomization).length > 0 ? safeCustomization : undefined,
      unitPriceCents,
    },
    include: CART_ITEM_INCLUDE,
  })
}

export async function addCustomItem(userId, { customDesignId, quantity, shippingMethod, note }) {
  const design = await prisma.customDesign.findUnique({ where: { id: customDesignId } })
  if (!design || design.userId !== userId) throw new HttpError(404, 'Design not found.')
  if (design.status !== 'READY') throw new HttpError(409, 'This design is not ready yet ΓÇö its STL file has not been uploaded.')
  if (!(await stlIsAvailable(design))) throw new HttpError(409, 'This design\'s file is missing. Please recreate the design.')

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.customDesignId === design.id && (item.customization?.note ?? undefined) === cleanNote)
  if (existingItem) {
    if (existingItem.quantity + quantity > MAX_CUSTOM_QUANTITY) {
      throw new HttpError(400, `You can order at most ${MAX_CUSTOM_QUANTITY} of the same design.`)
    }
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  const [{ perCharacterPriceCents, baseCharacters, basePriceCents }, { sizes: adminSizes }, { sizes: charmSizes }, { thicknesses: adminThicknesses }, { thicknesses: charmThicknesses }, { priceCents: nfcAddOnCents }] =
    await Promise.all([getPricingConfig(), getCustomizerSizes(), getCharmSizes(), getCustomizerThicknesses(), getCharmThicknesses(), getCustomizerNfc()])

  const charPrice = priceForDesign(design.params, perCharacterPriceCents, baseCharacters, basePriceCents)
  const sizePriceCents = (TEMPLATES[design.params.templateId]?.charmOnly ? charmSizes : adminSizes).find((s) => s.name === design.params.size)?.priceCents ?? 0
  const thicknessPriceCents = (TEMPLATES[design.params.templateId]?.charmOnly ? charmThicknesses : adminThicknesses).find((t) => t.name === design.params.thickness)?.priceCents ?? 0
  const nfcPriceCents = design.params.nfcPocketMm ? nfcAddOnCents : 0
  const unitPriceCents = charPrice + sizePriceCents + thicknessPriceCents + nfcPriceCents

  const customizationData = {
    ...(sizePriceCents > 0 ? { sizePriceCents } : {}),
    ...(thicknessPriceCents > 0 ? { thicknessPriceCents } : {}),
    ...(nfcPriceCents > 0 ? { nfcPriceCents } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const resolvedShipping = await resolveShippingMethod(shippingMethod)
  if (resolvedShipping) customizationData.shippingMethod = resolvedShipping

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'CUSTOM_DESIGN',
      customDesignId: design.id,
      quantity,
      unitPriceCents,
      ...(Object.keys(customizationData).length > 0 ? { customization: customizationData } : {}),
    },
    include: CART_ITEM_INCLUDE,
  })
}

export async function addStandItem(userId, { standDesignId, quantity, shippingMethod, note }) {
  const design = await prisma.standDesign.findUnique({ where: { id: standDesignId } })
  if (!design || design.userId !== userId) throw new HttpError(404, 'Stand design not found.')
  if (design.status !== 'READY') throw new HttpError(409, 'This stand design is not ready yet.')

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.standDesignId === design.id && (item.customization?.note ?? undefined) === cleanNote)
  if (existingItem) {
    if (existingItem.quantity + quantity > MAX_CUSTOM_QUANTITY) {
      throw new HttpError(400, `You can order at most ${MAX_CUSTOM_QUANTITY} of the same stand design.`)
    }
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  const customizationData = {
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const resolvedShipping = await resolveShippingMethod(shippingMethod)
  if (resolvedShipping) customizationData.shippingMethod = resolvedShipping

  // Recompute price server-side from stored volume + current admin config.
  // Never trust design.unitPriceCents (it may be stale).
  const standConfig = await getStandPricingConfig()
  const unitPriceCents = priceForStand(design.category, design.solidVolumeCm3 ?? 0, standConfig)

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'STAND_DESIGN',
      standDesignId: design.id,
      quantity,
      unitPriceCents,
      ...(Object.keys(customizationData).length > 0 ? { customization: customizationData } : {}),
    },
    include: CART_ITEM_INCLUDE,
  })
}

export async function addNameplateItem(userId, { nameplateDesignId, quantity, shippingMethod, note }) {
  const design = await prisma.nameplateDesign.findUnique({ where: { id: nameplateDesignId } })
  if (!design || design.userId !== userId) throw new HttpError(404, 'Nameplate design not found.')
  if (design.status !== 'READY') throw new HttpError(409, 'This nameplate design is not ready yet.')

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.nameplateDesignId === design.id && (item.customization?.note ?? undefined) === cleanNote)
  if (existingItem) {
    if (existingItem.quantity + quantity > MAX_CUSTOM_QUANTITY) {
      throw new HttpError(400, `You can order at most ${MAX_CUSTOM_QUANTITY} of the same nameplate design.`)
    }
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  const customizationData = {
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const resolvedShipping = await resolveShippingMethod(shippingMethod)
  if (resolvedShipping) customizationData.shippingMethod = resolvedShipping

  // Recompute price server-side from stored volume + current admin config.
  // Never trust client prices or stale design prices.
  const nameplateConfig = await getNameplatePricingConfig()
  const unitPriceCents = priceForNameplate(design.nameplateType, design.solidVolumeCm3 ?? 0, design.designConfig, nameplateConfig)

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'NAMEPLATE_DESIGN',
      nameplateDesignId: design.id,
      quantity,
      unitPriceCents,
      ...(Object.keys(customizationData).length > 0 ? { customization: customizationData } : {}),
    },
    include: CART_ITEM_INCLUDE,
  })
}

export async function addQrStandItem(userId, { qrStandDesignId, quantity, shippingMethod, note }) {
  const design = await prisma.qrStandDesign.findUnique({ where: { id: qrStandDesignId } })
  if (!design || design.userId !== userId) throw new HttpError(404, 'QR Stand design not found.')
  if (design.status !== 'READY') throw new HttpError(409, 'This QR Stand design is not ready yet.')
  if (!(await qrStandStlIsAvailable(design))) throw new HttpError(409, 'This QR Stand design\'s file is missing. Please recreate the design.')

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.qrStandDesignId === design.id && (item.customization?.note ?? undefined) === cleanNote)
  if (existingItem) {
    if (existingItem.quantity + quantity > MAX_CUSTOM_QUANTITY) {
      throw new HttpError(400, `You can order at most ${MAX_CUSTOM_QUANTITY} of the same QR Stand design.`)
    }
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  const customizationData = {
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const resolvedShipping = await resolveShippingMethod(shippingMethod)
  if (resolvedShipping) customizationData.shippingMethod = resolvedShipping

  // Recompute price server-side from stored volume + current admin config.
  // Never trust client prices or stale design prices.
  const qrStandConfig = await getQrStandPricingConfig()
  const unitPriceCents = priceForQrStand(design.templateId, design.solidVolumeCm3 ?? 0, design.designConfig, qrStandConfig)

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'QR_STAND_DESIGN',
      qrStandDesignId: design.id,
      quantity,
      unitPriceCents,
      ...(Object.keys(customizationData).length > 0 ? { customization: customizationData } : {}),
    },
    include: CART_ITEM_INCLUDE,
  })
}

export async function addPhotoLampItem(userId, { lithophaneDesignId, quantity, shippingMethod, note }) {
  const design = await prisma.lithophaneDesign.findUnique({ where: { id: lithophaneDesignId } })
  if (!design || design.userId !== userId) throw new HttpError(404, 'Lithophane Photo Lamp design not found.')
  if (design.status !== 'READY') throw new HttpError(409, 'This Lithophane Photo Lamp design is not ready yet.')
  if (!(await photoLampStlIsAvailable(design))) throw new HttpError(409, 'This Lithophane Photo Lamp design\'s STL file is missing. Please recreate the design.')

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined

  const cart = await getOrCreateCart(userId)
  const existingItem = cart.items.find((item) => item.lithophaneDesignId === design.id && (item.customization?.note ?? undefined) === cleanNote)
  if (existingItem) {
    if (existingItem.quantity + quantity > MAX_CUSTOM_QUANTITY) {
      throw new HttpError(400, `You can order at most ${MAX_CUSTOM_QUANTITY} of the same Lithophane design.`)
    }
    return prisma.cartItem.update({
      where: { id: existingItem.id },
      data: { quantity: existingItem.quantity + quantity },
      include: CART_ITEM_INCLUDE,
    })
  }

  const customizationData = {
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const resolvedShipping = await resolveShippingMethod(shippingMethod)
  if (resolvedShipping) customizationData.shippingMethod = resolvedShipping

  // Recompute price server-side from stored volume + current admin config.
  // Never trust client prices or stale design prices.
  const photoLampConfig = await getPhotoLampPricingConfig()
  const unitPriceCents = priceForLithophane(design.templateId, design.solidVolumeCm3 ?? 0, design.designConfig, photoLampConfig)

  return prisma.cartItem.create({
    data: {
      cartId: cart.id,
      itemType: 'LITHOPHANE_DESIGN',
      lithophaneDesignId: design.id,
      quantity,
      unitPriceCents,
      ...(Object.keys(customizationData).length > 0 ? { customization: customizationData } : {}),
    },
    include: CART_ITEM_INCLUDE,
  })
}

async function findOwnedItem(userId, itemId) {
  const item = await prisma.cartItem.findUnique({ where: { id: itemId }, include: { cart: true } })
  if (!item || item.cart.userId !== userId) {
    throw new HttpError(404, 'Cart item not found.')
  }
  return item
}

export async function updateItemQuantity(userId, itemId, quantity) {
  await findOwnedItem(userId, itemId)
  return prisma.cartItem.update({ where: { id: itemId }, data: { quantity }, include: CART_ITEM_INCLUDE })
}

export async function removeItem(userId, itemId) {
  await findOwnedItem(userId, itemId)
  await prisma.cartItem.delete({ where: { id: itemId } })
}
