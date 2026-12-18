import { prisma } from '../../config/db.js'

const PRICING_KEY = 'customizer_pricing'
const ANNOUNCEMENT_KEY = 'announcement_bar'
const COLORS_KEY = 'customizer_colors'
const SHIPPING_KEY = 'customizer_shipping'
const SIZES_KEY = 'customizer_sizes'
const CHARM_SIZES_KEY = 'customizer_charm_sizes'
const CHARM_THICKNESSES_KEY = 'customizer_charm_thicknesses'
const THICKNESSES_KEY = 'customizer_thicknesses'
const NFC_KEY = 'customizer_nfc'
const STAND_PRICING_KEY = 'stand_pricing'
const NAMEPLATE_PRICING_KEY = 'nameplate_pricing'
const QR_STAND_PRICING_KEY = 'qr_stand_pricing'
const PHOTO_LAMP_PRICING_KEY = 'photo_lamp_pricing'

import {
  DEFAULT_LITHOPHANE_PRICE_PER_CM3_CENTS,
  DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES,
  DEFAULT_LITHOPHANE_ADDON_PRICES,
} from '../lithophaneDesigner/lithophaneDesignOptions.js'

export const DEFAULT_PER_CHARACTER_PRICE_CENTS = 500
export const DEFAULT_BASE_CHARACTERS = 10
export const DEFAULT_BASE_PRICE_CENTS = 0

export const DEFAULT_STAND_PRICE_PER_CM3_CENTS = 100
export const DEFAULT_STAND_CATEGORY_BASE_PRICES = {
  'phone-stand': 50000,
  'pen-holder': 60000,
  'combined': 90000,
  'desk-organizer': 120000,
  'personalized-gift': 80000,
}

export const DEFAULT_NAMEPLATE_PRICE_PER_CM3_CENTS = 120
export const DEFAULT_NAMEPLATE_LED_GLOW_SURCHARGE_CENTS = 15000
export const DEFAULT_NAMEPLATE_LAYERED_BACKING_SURCHARGE_CENTS = 10000
export const DEFAULT_NAMEPLATE_TYPE_BASE_PRICES = {
  'desk': 55000,
  'door': 65000,
  'wall': 75000,
  'kids': 60000,
  'business': 85000,
  'led': 95000,
  'decorative-3d': 50000,
  'wedding': 70000,
  'house-number': 65000,
  'gaming': 60000,
}

export async function getPricingConfig() {
  const row = await prisma.setting.findUnique({ where: { key: PRICING_KEY } })
  const v = row?.value ?? {}
  const perCharacterPriceCents = Number.isInteger(v.perCharacterPriceCents) && v.perCharacterPriceCents >= 0 ? v.perCharacterPriceCents : DEFAULT_PER_CHARACTER_PRICE_CENTS
  const baseCharacters = Number.isInteger(v.baseCharacters) && v.baseCharacters >= 0 ? v.baseCharacters : DEFAULT_BASE_CHARACTERS
  const basePriceCents = Number.isInteger(v.basePriceCents) && v.basePriceCents >= 0 ? v.basePriceCents : DEFAULT_BASE_PRICE_CENTS
  return { perCharacterPriceCents, baseCharacters, basePriceCents }
}

export async function updatePricingConfig({ perCharacterPriceCents, baseCharacters, basePriceCents }) {
  const current = await getPricingConfig()
  const next = {
    perCharacterPriceCents: Number.isInteger(perCharacterPriceCents) && perCharacterPriceCents >= 0 ? perCharacterPriceCents : current.perCharacterPriceCents,
    baseCharacters: Number.isInteger(baseCharacters) && baseCharacters >= 0 ? baseCharacters : current.baseCharacters,
    basePriceCents: Number.isInteger(basePriceCents) && basePriceCents >= 0 ? basePriceCents : current.basePriceCents,
  }
  await prisma.setting.upsert({
    where: { key: PRICING_KEY },
    create: { key: PRICING_KEY, value: next },
    update: { value: next },
  })
  return next
}

export async function getStandPricingConfig() {
  let row = null
  try {
    row = await prisma.setting.findUnique({ where: { key: STAND_PRICING_KEY } })
  } catch {
    row = null
  }
  const v = row?.value ?? {}
  const pricePerCm3Cents = Number.isInteger(v.pricePerCm3Cents) && v.pricePerCm3Cents >= 0 ? v.pricePerCm3Cents : DEFAULT_STAND_PRICE_PER_CM3_CENTS
  const categories = {}
  for (const [id, defaultBase] of Object.entries(DEFAULT_STAND_CATEGORY_BASE_PRICES)) {
    const entry = v.categories?.[id]
    const basePriceCents = entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0 ? entry.basePriceCents : defaultBase
    categories[id] = { basePriceCents }
  }
  return { pricePerCm3Cents, categories }
}

export async function updateStandPricingConfig({ pricePerCm3Cents, categories }) {
  const current = await getStandPricingConfig()
  const next = {
    pricePerCm3Cents: Number.isInteger(pricePerCm3Cents) && pricePerCm3Cents >= 0 ? pricePerCm3Cents : current.pricePerCm3Cents,
    categories: { ...current.categories },
  }
  if (categories && typeof categories === 'object') {
    for (const [id, entry] of Object.entries(categories)) {
      if (DEFAULT_STAND_CATEGORY_BASE_PRICES[id] !== undefined && entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0) {
        next.categories[id] = { basePriceCents: entry.basePriceCents }
      }
    }
  }
  await prisma.setting.upsert({
    where: { key: STAND_PRICING_KEY },
    create: { key: STAND_PRICING_KEY, value: next },
    update: { value: next },
  })
  return next
}

export async function getNameplatePricingConfig() {
  let row = null
  try {
    row = await prisma.setting.findUnique({ where: { key: NAMEPLATE_PRICING_KEY } })
  } catch {
    row = null
  }
  const v = row?.value ?? {}
  const pricePerCm3Cents = Number.isInteger(v.pricePerCm3Cents) && v.pricePerCm3Cents >= 0 ? v.pricePerCm3Cents : DEFAULT_NAMEPLATE_PRICE_PER_CM3_CENTS
  const ledGlowSurchargeCents = Number.isInteger(v.ledGlowSurchargeCents) && v.ledGlowSurchargeCents >= 0 ? v.ledGlowSurchargeCents : DEFAULT_NAMEPLATE_LED_GLOW_SURCHARGE_CENTS
  const layeredBackingSurchargeCents = Number.isInteger(v.layeredBackingSurchargeCents) && v.layeredBackingSurchargeCents >= 0 ? v.layeredBackingSurchargeCents : DEFAULT_NAMEPLATE_LAYERED_BACKING_SURCHARGE_CENTS
  const types = {}
  for (const [id, defaultBase] of Object.entries(DEFAULT_NAMEPLATE_TYPE_BASE_PRICES)) {
    const entry = v.types?.[id]
    const basePriceCents = entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0 ? entry.basePriceCents : defaultBase
    types[id] = { basePriceCents }
  }
  return { pricePerCm3Cents, ledGlowSurchargeCents, layeredBackingSurchargeCents, types }
}

export async function updateNameplatePricingConfig({ pricePerCm3Cents, ledGlowSurchargeCents, layeredBackingSurchargeCents, types }) {
  const current = await getNameplatePricingConfig()
  const next = {
    pricePerCm3Cents: Number.isInteger(pricePerCm3Cents) && pricePerCm3Cents >= 0 ? pricePerCm3Cents : current.pricePerCm3Cents,
    ledGlowSurchargeCents: Number.isInteger(ledGlowSurchargeCents) && ledGlowSurchargeCents >= 0 ? ledGlowSurchargeCents : current.ledGlowSurchargeCents,
    layeredBackingSurchargeCents: Number.isInteger(layeredBackingSurchargeCents) && layeredBackingSurchargeCents >= 0 ? layeredBackingSurchargeCents : current.layeredBackingSurchargeCents,
    types: { ...current.types },
  }
  if (types && typeof types === 'object') {
    for (const [id, entry] of Object.entries(types)) {
      if (DEFAULT_NAMEPLATE_TYPE_BASE_PRICES[id] !== undefined && entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0) {
        next.types[id] = { basePriceCents: entry.basePriceCents }
      }
    }
  }
  await prisma.setting.upsert({
    where: { key: NAMEPLATE_PRICING_KEY },
    create: { key: NAMEPLATE_PRICING_KEY, value: next },
    update: { value: next },
  })
  return next
}

export async function getQrStandPricingConfig() {
  let row = null
  try {
    row = await prisma.setting.findUnique({ where: { key: QR_STAND_PRICING_KEY } })
  } catch {
    row = null
  }
  const v = row?.value ?? {}
  const {
    DEFAULT_QR_STAND_PRICE_PER_CM3_CENTS,
    DEFAULT_QR_STAND_TEMPLATE_BASE_PRICES,
    DEFAULT_QR_STAND_ADDON_PRICES,
  } = await import('../qrStandDesigner/qrStandDesignOptions.js')

  const pricePerCm3Cents =
    Number.isInteger(v.pricePerCm3Cents) && v.pricePerCm3Cents >= 0
      ? v.pricePerCm3Cents
      : DEFAULT_QR_STAND_PRICE_PER_CM3_CENTS

  const templates = {}
  for (const [id, defaultBase] of Object.entries(DEFAULT_QR_STAND_TEMPLATE_BASE_PRICES)) {
    const entry = v.templates?.[id]
    const basePriceCents =
      entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0
        ? entry.basePriceCents
        : defaultBase
    templates[id] = { basePriceCents }
  }

  const addOns = {
    centerLogoSurchargeCents:
      Number.isInteger(v.addOns?.centerLogoSurchargeCents) && v.addOns.centerLogoSurchargeCents >= 0
        ? v.addOns.centerLogoSurchargeCents
        : DEFAULT_QR_STAND_ADDON_PRICES.centerLogoSurchargeCents,
    inlayModeSurchargeCents:
      Number.isInteger(v.addOns?.inlayModeSurchargeCents) && v.addOns.inlayModeSurchargeCents >= 0
        ? v.addOns.inlayModeSurchargeCents
        : DEFAULT_QR_STAND_ADDON_PRICES.inlayModeSurchargeCents,
    multiQrSurchargeCents:
      Number.isInteger(v.addOns?.multiQrSurchargeCents) && v.addOns.multiQrSurchargeCents >= 0
        ? v.addOns.multiQrSurchargeCents
        : DEFAULT_QR_STAND_ADDON_PRICES.multiQrSurchargeCents,
  }

  return { pricePerCm3Cents, templates, addOns }
}

export async function updateQrStandPricingConfig({ pricePerCm3Cents, templates, addOns }) {
  const current = await getQrStandPricingConfig()
  const next = {
    pricePerCm3Cents:
      Number.isInteger(pricePerCm3Cents) && pricePerCm3Cents >= 0
        ? pricePerCm3Cents
        : current.pricePerCm3Cents,
    templates: { ...current.templates },
    addOns: { ...current.addOns },
  }
  if (templates && typeof templates === 'object') {
    for (const [id, entry] of Object.entries(templates)) {
      if (entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0) {
        next.templates[id] = { basePriceCents: entry.basePriceCents }
      }
    }
  }
  if (addOns && typeof addOns === 'object') {
    if (Number.isInteger(addOns.centerLogoSurchargeCents) && addOns.centerLogoSurchargeCents >= 0) {
      next.addOns.centerLogoSurchargeCents = addOns.centerLogoSurchargeCents
    }
    if (Number.isInteger(addOns.inlayModeSurchargeCents) && addOns.inlayModeSurchargeCents >= 0) {
      next.addOns.inlayModeSurchargeCents = addOns.inlayModeSurchargeCents
    }
    if (Number.isInteger(addOns.multiQrSurchargeCents) && addOns.multiQrSurchargeCents >= 0) {
      next.addOns.multiQrSurchargeCents = addOns.multiQrSurchargeCents
    }
  }
  await prisma.setting.upsert({
    where: { key: QR_STAND_PRICING_KEY },
    create: { key: QR_STAND_PRICING_KEY, value: next },
    update: { value: next },
  })
  return next
}

export async function getPhotoLampPricingConfig() {
  let row = null
  try {
    row = await prisma.setting.findUnique({ where: { key: PHOTO_LAMP_PRICING_KEY } })
  } catch {
    row = null
  }
  const v = row?.value ?? {}

  const pricePerCm3Cents =
    Number.isInteger(v.pricePerCm3Cents) && v.pricePerCm3Cents >= 0
      ? v.pricePerCm3Cents
      : DEFAULT_LITHOPHANE_PRICE_PER_CM3_CENTS

  const templates = {}
  for (const [id, defaultBase] of Object.entries(DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES)) {
    const entry = v.templates?.[id]
    const basePriceCents =
      entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0
        ? entry.basePriceCents
        : defaultBase
    templates[id] = { basePriceCents }
  }

  const addOns = {
    ledPuckWarmWhiteCents:
      Number.isInteger(v.addOns?.ledPuckWarmWhiteCents) && v.addOns.ledPuckWarmWhiteCents >= 0
        ? v.addOns.ledPuckWarmWhiteCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.ledPuckWarmWhiteCents,
    ledPuckCoolWhiteCents:
      Number.isInteger(v.addOns?.ledPuckCoolWhiteCents) && v.addOns.ledPuckCoolWhiteCents >= 0
        ? v.addOns.ledPuckCoolWhiteCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.ledPuckCoolWhiteCents,
    ledPuckRgbRemoteCents:
      Number.isInteger(v.addOns?.ledPuckRgbRemoteCents) && v.addOns.ledPuckRgbRemoteCents >= 0
        ? v.addOns.ledPuckRgbRemoteCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.ledPuckRgbRemoteCents,
    woodenBaseSurchargeCents:
      Number.isInteger(v.addOns?.woodenBaseSurchargeCents) && v.addOns.woodenBaseSurchargeCents >= 0
        ? v.addOns.woodenBaseSurchargeCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.woodenBaseSurchargeCents,
    baseEngravingSurchargeCents:
      Number.isInteger(v.addOns?.baseEngravingSurchargeCents) && v.addOns.baseEngravingSurchargeCents >= 0
        ? v.addOns.baseEngravingSurchargeCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.baseEngravingSurchargeCents,
    premiumGiftBoxCents:
      Number.isInteger(v.addOns?.premiumGiftBoxCents) && v.addOns.premiumGiftBoxCents >= 0
        ? v.addOns.premiumGiftBoxCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.premiumGiftBoxCents,
    extraPhotoCents:
      Number.isInteger(v.addOns?.extraPhotoCents) && v.addOns.extraPhotoCents >= 0
        ? v.addOns.extraPhotoCents
        : DEFAULT_LITHOPHANE_ADDON_PRICES.extraPhotoCents,
  }

  return { pricePerCm3Cents, templates, addOns }
}

export async function updatePhotoLampPricingConfig({ pricePerCm3Cents, templates, addOns }) {
  const current = await getPhotoLampPricingConfig()
  const next = {
    pricePerCm3Cents:
      Number.isInteger(pricePerCm3Cents) && pricePerCm3Cents >= 0
        ? pricePerCm3Cents
        : current.pricePerCm3Cents,
    templates: { ...current.templates },
    addOns: { ...current.addOns },
  }
  if (templates && typeof templates === 'object') {
    for (const [id, entry] of Object.entries(templates)) {
      if (entry && Number.isInteger(entry.basePriceCents) && entry.basePriceCents >= 0) {
        next.templates[id] = { basePriceCents: entry.basePriceCents }
      }
    }
  }
  if (addOns && typeof addOns === 'object') {
    for (const key of [
      'ledPuckWarmWhiteCents',
      'ledPuckCoolWhiteCents',
      'ledPuckRgbRemoteCents',
      'woodenBaseSurchargeCents',
      'baseEngravingSurchargeCents',
      'premiumGiftBoxCents',
      'extraPhotoCents',
    ]) {
      if (Number.isInteger(addOns[key]) && addOns[key] >= 0) {
        next.addOns[key] = addOns[key]
      }
    }
  }
  await prisma.setting.upsert({
    where: { key: PHOTO_LAMP_PRICING_KEY },
    create: { key: PHOTO_LAMP_PRICING_KEY, value: next },
    update: { value: next },
  })
  return next
}

export async function getCustomizerColors() {
  const row = await prisma.setting.findUnique({ where: { key: COLORS_KEY } })
  const colors = Array.isArray(row?.value?.colors) ? row.value.colors : []
  return { colors }
}

export async function updateCustomizerColors({ colors }) {
  const safe = Array.isArray(colors) ? colors.filter((c) => c && typeof c.name === 'string' && typeof c.hex === 'string') : []
  await prisma.setting.upsert({
    where: { key: COLORS_KEY },
    create: { key: COLORS_KEY, value: { colors: safe } },
    update: { value: { colors: safe } },
  })
  return { colors: safe }
}

export async function getCustomizerShipping() {
  const row = await prisma.setting.findUnique({ where: { key: SHIPPING_KEY } })
  const methods = Array.isArray(row?.value?.methods) ? row.value.methods : []
  return { methods }
}

export async function updateCustomizerShipping({ methods }) {
  const safe = Array.isArray(methods) ? methods.filter((m) => m && typeof m.name === 'string' && Number.isInteger(m.priceCents) && m.priceCents >= 0) : []
  await prisma.setting.upsert({
    where: { key: SHIPPING_KEY },
    create: { key: SHIPPING_KEY, value: { methods: safe } },
    update: { value: { methods: safe } },
  })
  return { methods: safe }
}

export async function getCustomizerSizes() {
  const row = await prisma.setting.findUnique({ where: { key: SIZES_KEY } })
  const sizes = Array.isArray(row?.value?.sizes) ? row.value.sizes : []
  return { sizes }
}

export async function updateCustomizerSizes({ sizes }) {
  const safe = Array.isArray(sizes) ? sizes.filter((s) => s && typeof s.name === 'string' && Number.isInteger(s.priceCents) && s.priceCents >= 0) : []
  await prisma.setting.upsert({
    where: { key: SIZES_KEY },
    create: { key: SIZES_KEY, value: { sizes: safe } },
    update: { value: { sizes: safe } },
  })
  return { sizes: safe }
}

// Sizes for the Initial & Name Charms page. Kept apart from the Name Keychain
// sizes so each page can be priced on its own. Empty means "use the built-in
// charm sizes at no extra charge".
export async function getCharmSizes() {
  const row = await prisma.setting.findUnique({ where: { key: CHARM_SIZES_KEY } })
  const sizes = Array.isArray(row?.value?.sizes) ? row.value.sizes : []
  return { sizes }
}

export async function updateCharmSizes({ sizes }) {
  const safe = Array.isArray(sizes) ? sizes.filter((s) => s && typeof s.name === 'string' && s.name.trim() && Number.isInteger(s.priceCents) && s.priceCents >= 0).map((s) => ({ name: s.name.trim(), priceCents: s.priceCents })) : []
  await prisma.setting.upsert({
    where: { key: CHARM_SIZES_KEY },
    create: { key: CHARM_SIZES_KEY, value: { sizes: safe } },
    update: { value: { sizes: safe } },
  })
  return { sizes: safe }
}

// Thickness options (with prices) for the Initial & Name Charms page, kept apart
// from the Name Keychain ones. Empty means the built-in thicknesses at no charge.
export async function getCharmThicknesses() {
  const row = await prisma.setting.findUnique({ where: { key: CHARM_THICKNESSES_KEY } })
  const thicknesses = Array.isArray(row?.value?.thicknesses) ? row.value.thicknesses : []
  return { thicknesses }
}

export async function updateCharmThicknesses({ thicknesses }) {
  const safe = Array.isArray(thicknesses)
    ? thicknesses
        .filter((t) => t && typeof t.name === 'string' && t.name.trim() && Number.isInteger(t.priceCents) && t.priceCents >= 0)
        .map((t) => ({
          name: t.name.trim(),
          priceCents: t.priceCents,
          ...(typeof t.mm === 'number' && t.mm > 0 ? { mm: t.mm } : {}),
          ...(typeof t.displayValue === 'number' && t.displayValue > 0 ? { displayValue: t.displayValue } : {}),
          ...(typeof t.displayUnit === 'string' ? { displayUnit: t.displayUnit } : {}),
        }))
    : []
  await prisma.setting.upsert({
    where: { key: CHARM_THICKNESSES_KEY },
    create: { key: CHARM_THICKNESSES_KEY, value: { thicknesses: safe } },
    update: { value: { thicknesses: safe } },
  })
  return { thicknesses: safe }
}

export async function getCustomizerThicknesses() {
  const row = await prisma.setting.findUnique({ where: { key: THICKNESSES_KEY } })
  const thicknesses = Array.isArray(row?.value?.thicknesses) ? row.value.thicknesses : []
  return { thicknesses }
}

export async function updateCustomizerThicknesses({ thicknesses }) {
  const safe = Array.isArray(thicknesses)
    ? thicknesses
        .filter((t) => t && typeof t.name === 'string' && Number.isInteger(t.priceCents) && t.priceCents >= 0)
        .map((t) => ({
          name: t.name,
          priceCents: t.priceCents,
          ...(typeof t.mm === 'number' && t.mm > 0 ? { mm: t.mm } : {}),
          ...(typeof t.displayValue === 'number' && t.displayValue > 0 ? { displayValue: t.displayValue } : {}),
          ...(typeof t.displayUnit === 'string' ? { displayUnit: t.displayUnit } : {}),
        }))
    : []
  await prisma.setting.upsert({
    where: { key: THICKNESSES_KEY },
    create: { key: THICKNESSES_KEY, value: { thicknesses: safe } },
    update: { value: { thicknesses: safe } },
  })
  return { thicknesses: safe }
}

/** The add-on price for an NFC sticker pocket, in paise. 0 until the admin sets one. */
export async function getCustomizerNfc() {
  const row = await prisma.setting.findUnique({ where: { key: NFC_KEY } })
  const priceCents = Number.isInteger(row?.value?.priceCents) && row.value.priceCents >= 0 ? row.value.priceCents : 0
  return { priceCents }
}

export async function updateCustomizerNfc({ priceCents }) {
  const safe = Number.isInteger(priceCents) && priceCents >= 0 ? priceCents : 0
  await prisma.setting.upsert({
    where: { key: NFC_KEY },
    create: { key: NFC_KEY, value: { priceCents: safe } },
    update: { value: { priceCents: safe } },
  })
  return { priceCents: safe }
}

export async function getAnnouncementConfig() {
  const row = await prisma.setting.findUnique({ where: { key: ANNOUNCEMENT_KEY } })
  const text = typeof row?.value?.text === 'string' ? row.value.text : ''
  const enabled = typeof row?.value?.enabled === 'boolean' ? row.value.enabled : false
  return { text, enabled }
}

export async function updateAnnouncementConfig({ text, enabled }) {
  const current = await getAnnouncementConfig()
  const safeText = text !== undefined ? (typeof text === 'string' ? text.trim() : '') : current.text
  const safeEnabled = enabled !== undefined ? Boolean(enabled) : current.enabled

  await prisma.setting.upsert({
    where: { key: ANNOUNCEMENT_KEY },
    create: { key: ANNOUNCEMENT_KEY, value: { text: safeText, enabled: safeEnabled } },
    update: { value: { text: safeText, enabled: safeEnabled } },
  })
  return { text: safeText, enabled: safeEnabled }
}
