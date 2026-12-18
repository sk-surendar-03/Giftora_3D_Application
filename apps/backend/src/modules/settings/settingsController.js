import { HttpError } from '../../utils/httpError.js'
import {
  getPricingConfig,
  updatePricingConfig,
  getAnnouncementConfig,
  updateAnnouncementConfig,
  getCustomizerColors,
  updateCustomizerColors,
  getCustomizerShipping,
  updateCustomizerShipping,
  getCustomizerSizes,
  updateCustomizerSizes,
  getCustomizerThicknesses,
  updateCustomizerThicknesses,
  getCustomizerNfc,
  getCharmSizes,
  getCharmThicknesses,
  updateCharmThicknesses,
  updateCharmSizes,
  updateCustomizerNfc,
  getStandPricingConfig,
  updateStandPricingConfig,
  getNameplatePricingConfig,
  updateNameplatePricingConfig,
  getQrStandPricingConfig,
  updateQrStandPricingConfig,
  getPhotoLampPricingConfig,
  updatePhotoLampPricingConfig,
} from './settingsService.js'

export async function getPricing(req, res) {
  res.json({ pricing: await getPricingConfig() })
}

export async function updatePricing(req, res) {
  const { perCharacterPriceCents, baseCharacters, basePriceCents } = req.body ?? {}
  if (perCharacterPriceCents !== undefined && (!Number.isInteger(perCharacterPriceCents) || perCharacterPriceCents < 0)) {
    throw new HttpError(400, 'perCharacterPriceCents must be a non-negative whole number.')
  }
  if (baseCharacters !== undefined && (!Number.isInteger(baseCharacters) || baseCharacters < 0)) {
    throw new HttpError(400, 'baseCharacters must be a non-negative whole number.')
  }
  if (basePriceCents !== undefined && (!Number.isInteger(basePriceCents) || basePriceCents < 0)) {
    throw new HttpError(400, 'basePriceCents must be a non-negative whole number.')
  }
  res.json({ pricing: await updatePricingConfig({ perCharacterPriceCents, baseCharacters, basePriceCents }) })
}

export async function getAnnouncement(req, res) {
  res.json({ announcement: await getAnnouncementConfig() })
}

export async function updateAnnouncement(req, res) {
  const { text, enabled } = req.body ?? {}
  if (text !== undefined && typeof text !== 'string') {
    throw new HttpError(400, 'text must be a string.')
  }
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    throw new HttpError(400, 'enabled must be a boolean.')
  }
  const announcement = await updateAnnouncementConfig({ text, enabled })
  res.json({ announcement })
}

export async function getColors(req, res) {
  res.json(await getCustomizerColors())
}

export async function updateColors(req, res) {
  const { colors } = req.body ?? {}
  if (!Array.isArray(colors)) throw new HttpError(400, 'colors must be an array.')
  res.json(await updateCustomizerColors({ colors }))
}

export async function getShipping(req, res) {
  res.json(await getCustomizerShipping())
}

export async function updateShipping(req, res) {
  const { methods } = req.body ?? {}
  if (!Array.isArray(methods)) throw new HttpError(400, 'methods must be an array.')
  res.json(await updateCustomizerShipping({ methods }))
}

export async function getSizes(req, res) {
  res.json(await getCustomizerSizes())
}

export async function updateSizes(req, res) {
  const { sizes } = req.body ?? {}
  if (!Array.isArray(sizes)) throw new HttpError(400, 'sizes must be an array.')
  res.json(await updateCustomizerSizes({ sizes }))
}

export async function getThicknesses(req, res) {
  res.json(await getCustomizerThicknesses())
}

export async function updateThicknesses(req, res) {
  const { thicknesses } = req.body ?? {}
  if (!Array.isArray(thicknesses)) throw new HttpError(400, 'thicknesses must be an array.')
  res.json(await updateCustomizerThicknesses({ thicknesses }))
}

export async function getCharmThicknessesHandler(req, res) {
  res.json(await getCharmThicknesses())
}

export async function updateCharmThicknessesHandler(req, res) {
  const { thicknesses } = req.body ?? {}
  if (!Array.isArray(thicknesses)) throw new HttpError(400, 'thicknesses must be a list.')
  for (const t of thicknesses) {
    if (!t || typeof t.name !== 'string' || !t.name.trim()) throw new HttpError(400, 'Each thickness needs a name.')
    if (!Number.isInteger(t.priceCents) || t.priceCents < 0) throw new HttpError(400, 'Each thickness needs a whole-number price in paise, zero or more.')
  }
  res.json(await updateCharmThicknesses({ thicknesses }))
}

export async function getCharmSizesHandler(req, res) {
  res.json(await getCharmSizes())
}

export async function updateCharmSizesHandler(req, res) {
  const { sizes } = req.body ?? {}
  if (!Array.isArray(sizes)) throw new HttpError(400, 'sizes must be a list.')
  for (const s of sizes) {
    if (!s || typeof s.name !== 'string' || !/\d(\.\d+)?\s*cm/i.test(s.name)) throw new HttpError(400, 'Each size needs a name that includes its size in cm, for example "Medium (5.5 cm)".')
    if (!Number.isInteger(s.priceCents) || s.priceCents < 0) throw new HttpError(400, 'Each size needs a whole-number price in paise, zero or more.')
  }
  res.json(await updateCharmSizes({ sizes }))
}

export async function getNfc(req, res) {
  res.json(await getCustomizerNfc())
}

export async function updateNfc(req, res) {
  const { priceCents } = req.body ?? {}
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new HttpError(400, 'priceCents must be a whole number of paise, zero or more.')
  res.json(await updateCustomizerNfc({ priceCents }))
}

export async function getStandPricing(req, res) {
  res.json({ standPricing: await getStandPricingConfig() })
}

export async function updateStandPricing(req, res) {
  const { pricePerCm3Cents, categories } = req.body ?? {}
  if (pricePerCm3Cents !== undefined && (!Number.isInteger(pricePerCm3Cents) || pricePerCm3Cents < 0)) {
    throw new HttpError(400, 'pricePerCm3Cents must be a non-negative whole number.')
  }
  if (categories !== undefined && (typeof categories !== 'object' || categories === null || Array.isArray(categories))) {
    throw new HttpError(400, 'categories must be an object.')
  }
  res.json({ standPricing: await updateStandPricingConfig({ pricePerCm3Cents, categories }) })
}

export async function getNameplatePricing(req, res) {
  res.json({ nameplatePricing: await getNameplatePricingConfig() })
}

export async function updateNameplatePricing(req, res) {
  const { pricePerCm3Cents, ledGlowSurchargeCents, layeredBackingSurchargeCents, types } = req.body ?? {}
  if (pricePerCm3Cents !== undefined && (!Number.isInteger(pricePerCm3Cents) || pricePerCm3Cents < 0)) {
    throw new HttpError(400, 'pricePerCm3Cents must be a non-negative whole number.')
  }
  if (ledGlowSurchargeCents !== undefined && (!Number.isInteger(ledGlowSurchargeCents) || ledGlowSurchargeCents < 0)) {
    throw new HttpError(400, 'ledGlowSurchargeCents must be a non-negative whole number.')
  }
  if (layeredBackingSurchargeCents !== undefined && (!Number.isInteger(layeredBackingSurchargeCents) || layeredBackingSurchargeCents < 0)) {
    throw new HttpError(400, 'layeredBackingSurchargeCents must be a non-negative whole number.')
  }
  if (types !== undefined && (typeof types !== 'object' || types === null || Array.isArray(types))) {
    throw new HttpError(400, 'types must be an object.')
  }
  res.json({
    nameplatePricing: await updateNameplatePricingConfig({
      pricePerCm3Cents,
      ledGlowSurchargeCents,
      layeredBackingSurchargeCents,
      types,
    }),
  })
}

export async function getQrStandPricing(req, res) {
  const pricing = await getQrStandPricingConfig()
  res.json({ qrStandPricing: pricing, pricing })
}

export async function updateQrStandPricing(req, res) {
  const { pricePerCm3Cents, templates, addOns } = req.body ?? {}
  if (pricePerCm3Cents !== undefined && (!Number.isInteger(pricePerCm3Cents) || pricePerCm3Cents < 0)) {
    throw new HttpError(400, 'pricePerCm3Cents must be a non-negative whole number.')
  }
  if (templates !== undefined && (typeof templates !== 'object' || templates === null || Array.isArray(templates))) {
    throw new HttpError(400, 'templates must be an object.')
  }
  if (templates) {
    for (const [id, entry] of Object.entries(templates)) {
      if (entry?.basePriceCents !== undefined && (!Number.isInteger(entry.basePriceCents) || entry.basePriceCents < 0)) {
        throw new HttpError(400, `Template ${id} basePriceCents must be a non-negative whole number.`)
      }
    }
  }
  if (addOns !== undefined && (typeof addOns !== 'object' || addOns === null || Array.isArray(addOns))) {
    throw new HttpError(400, 'addOns must be an object.')
  }
  if (addOns) {
    if (addOns.centerLogoSurchargeCents !== undefined && (!Number.isInteger(addOns.centerLogoSurchargeCents) || addOns.centerLogoSurchargeCents < 0)) {
      throw new HttpError(400, 'centerLogoSurchargeCents must be a non-negative whole number.')
    }
    if (addOns.inlayModeSurchargeCents !== undefined && (!Number.isInteger(addOns.inlayModeSurchargeCents) || addOns.inlayModeSurchargeCents < 0)) {
      throw new HttpError(400, 'inlayModeSurchargeCents must be a non-negative whole number.')
    }
    if (addOns.multiQrSurchargeCents !== undefined && (!Number.isInteger(addOns.multiQrSurchargeCents) || addOns.multiQrSurchargeCents < 0)) {
      throw new HttpError(400, 'multiQrSurchargeCents must be a non-negative whole number.')
    }
  }
  const updated = await updateQrStandPricingConfig({ pricePerCm3Cents, templates, addOns })
  res.json({ qrStandPricing: updated, pricing: updated })
}

export async function getPhotoLampPricing(req, res) {
  const pricing = await getPhotoLampPricingConfig()
  res.json({ photoLampPricing: pricing, pricing })
}

export async function updatePhotoLampPricing(req, res) {
  const { pricePerCm3Cents, templates, addOns } = req.body ?? {}
  if (pricePerCm3Cents !== undefined && (!Number.isInteger(pricePerCm3Cents) || pricePerCm3Cents < 0)) {
    throw new HttpError(400, 'pricePerCm3Cents must be a non-negative whole number.')
  }
  if (templates !== undefined && (typeof templates !== 'object' || templates === null || Array.isArray(templates))) {
    throw new HttpError(400, 'templates must be an object.')
  }
  if (templates) {
    for (const [id, entry] of Object.entries(templates)) {
      if (entry?.basePriceCents !== undefined && (!Number.isInteger(entry.basePriceCents) || entry.basePriceCents < 0)) {
        throw new HttpError(400, `Template ${id} basePriceCents must be a non-negative whole number.`)
      }
    }
  }
  if (addOns !== undefined && (typeof addOns !== 'object' || addOns === null || Array.isArray(addOns))) {
    throw new HttpError(400, 'addOns must be an object.')
  }
  if (addOns) {
    for (const key of [
      'ledPuckWarmWhiteCents',
      'ledPuckCoolWhiteCents',
      'ledPuckRgbRemoteCents',
      'woodenBaseSurchargeCents',
      'baseEngravingSurchargeCents',
      'premiumGiftBoxCents',
      'extraPhotoCents',
    ]) {
      if (addOns[key] !== undefined && (!Number.isInteger(addOns[key]) || addOns[key] < 0)) {
        throw new HttpError(400, `${key} must be a non-negative whole number.`)
      }
    }
  }
  const updated = await updatePhotoLampPricingConfig({ pricePerCm3Cents, templates, addOns })
  res.json({ photoLampPricing: updated, pricing: updated })
}

