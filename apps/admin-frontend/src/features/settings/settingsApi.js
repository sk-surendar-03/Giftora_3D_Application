import api from '../../services/api'

export async function fetchPricing() {
  const { data } = await api.get('/settings/pricing')
  return data.pricing
}

export async function updatePricing({ perCharacterPriceCents, baseCharacters, basePriceCents }) {
  const { data } = await api.patch('/admin/settings/pricing', { perCharacterPriceCents, baseCharacters, basePriceCents })
  return data.pricing
}

export async function fetchAnnouncement() {
  const { data } = await api.get('/settings/announcement')
  return data.announcement
}

export async function updateAnnouncement({ text, enabled }) {
  const { data } = await api.patch('/admin/settings/announcement', { text, enabled })
  return data.announcement
}

export async function fetchCustomizerColors() {
  const { data } = await api.get('/settings/customizer/colors')
  return data.colors
}

export async function updateCustomizerColors(colors) {
  const { data } = await api.patch('/admin/settings/customizer/colors', { colors })
  return data.colors
}

export async function fetchCustomizerShipping() {
  const { data } = await api.get('/settings/customizer/shipping')
  return data.methods
}

export async function updateCustomizerShipping(methods) {
  const { data } = await api.patch('/admin/settings/customizer/shipping', { methods })
  return data.methods
}

export async function fetchCustomizerSizes() {
  const { data } = await api.get('/settings/customizer/sizes')
  return data.sizes
}

export async function updateCustomizerSizes(sizes) {
  const { data } = await api.patch('/admin/settings/customizer/sizes', { sizes })
  return data.sizes
}

export async function fetchCustomizerThicknesses() {
  const { data } = await api.get('/settings/customizer/thicknesses')
  return data.thicknesses
}

export async function updateCustomizerThicknesses(thicknesses) {
  const { data } = await api.patch('/admin/settings/customizer/thicknesses', { thicknesses })
  return data.thicknesses
}

/** Sizes (with prices) for the Initial & Name Charms page. */
export async function fetchCharmSizes() {
  const { data } = await api.get('/settings/customizer/charm-sizes')
  return data.sizes
}

export async function updateCharmSizes(sizes) {
  const { data } = await api.patch('/admin/settings/customizer/charm-sizes', { sizes })
  return data.sizes
}

export async function fetchCharmThicknesses() {
  const { data } = await api.get('/settings/customizer/charm-thicknesses')
  return data.thicknesses
}

export async function updateCharmThicknesses(thicknesses) {
  const { data } = await api.patch('/admin/settings/customizer/charm-thicknesses', { thicknesses })
  return data.thicknesses
}

/** Add-on price (in paise) for the NFC sticker pocket. */
export async function fetchCustomizerNfcPrice() {
  const { data } = await api.get('/settings/customizer/nfc')
  return data.priceCents
}

export async function updateCustomizerNfcPrice(priceCents) {
  const { data } = await api.patch('/admin/settings/customizer/nfc', { priceCents })
  return data.priceCents
}

export async function fetchStandPricing() {
  const { data } = await api.get('/settings/stand-pricing')
  return data.standPricing
}

export async function updateStandPricing({ pricePerCm3Cents, categories }) {
  const { data } = await api.patch('/admin/settings/stand-pricing', { pricePerCm3Cents, categories })
  return data.standPricing
}

export async function fetchNameplatePricing() {
  const { data } = await api.get('/settings/nameplate-pricing')
  return data.nameplatePricing
}

export async function updateNameplatePricing({ pricePerCm3Cents, ledGlowSurchargeCents, layeredBackingSurchargeCents, types }) {
  const { data } = await api.patch('/admin/settings/nameplate-pricing', {
    pricePerCm3Cents,
    ledGlowSurchargeCents,
    layeredBackingSurchargeCents,
    types,
  })
  return data.nameplatePricing
}

export async function fetchQrStandPricing() {
  const { data } = await api.get('/settings/qr-stand-pricing')
  return data.qrStandPricing ?? data.pricing
}

export async function updateQrStandPricing({ pricePerCm3Cents, templates, addOns }) {
  const { data } = await api.patch('/admin/settings/qr-stand-pricing', {
    pricePerCm3Cents,
    templates,
    addOns,
  })
  return data.qrStandPricing ?? data.pricing
}

export async function fetchPhotoLampPricing() {
  const { data } = await api.get('/settings/photo-lamp-pricing')
  return data.photoLampPricing ?? data.pricing
}

export async function updatePhotoLampPricing({ pricePerCm3Cents, templates, addOns }) {
  const { data } = await api.patch('/admin/settings/photo-lamp-pricing', {
    pricePerCm3Cents,
    templates,
    addOns,
  })
  return data.photoLampPricing ?? data.pricing
}


