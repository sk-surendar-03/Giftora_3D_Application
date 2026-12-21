import { useEffect, useState } from 'react'
import api from '../../services/api'
import { calculateTotalCustomizationPriceCents } from '../pricing/pricingCalculator.js'

// "From ₹…" prices for the 3D product cards on the home page, read from the admin pricing settings so they always match
// what checkout charges. A studio's price is its cheapest base price (the final price adds material volume and add-ons).
// If a price cannot be read, the card shows no price at all.
const lowest = (map, keep = () => true) => {
  const prices = Object.entries(map ?? {})
    .filter(([id]) => keep(id))
    .map(([, v]) => (typeof v === 'number' ? v : v?.basePriceCents))
    .filter((n) => Number.isFinite(n) && n > 0)
  return prices.length ? Math.min(...prices) : null
}

const get = (url, signal) => api.get(url, { signal }).then((r) => r.data)

export const formatFrom = (cents) => `From ₹${Math.round(cents / 100).toLocaleString('en-IN')}`

export default function useStartingPrices() {
  const [prices, setPrices] = useState({})

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.allSettled([
      get('/settings/pricing', signal),
      get('/settings/nameplate-pricing', signal),
      get('/settings/qr-stand-pricing', signal),
      get('/settings/photo-lamp-pricing', signal),
      get('/settings/customizer/charm-sizes', signal),
      get('/settings/customizer/charm-thicknesses', signal),
    ]).then(([keychain, nameplate, qr, lamp, charmSizes, charmThicknesses]) => {
      if (signal.aborted) return
      const next = {}
      if (keychain.status === 'fulfilled' && keychain.value?.pricing) {
        const { perCharacterPriceCents, baseCharacters, basePriceCents } = keychain.value.pricing
        const cents = calculateTotalCustomizationPriceCents('A', '', perCharacterPriceCents, baseCharacters, basePriceCents)
        if (cents > 0) next['name-keychain'] = cents
        // Charms: the same name price plus the cheapest charm size and thickness (zero when none are set).
        if (cents > 0) {
          const cheapest = (result, key) => {
            const prices = result.status === 'fulfilled' && Array.isArray(result.value?.[key]) ? result.value[key].map((o) => o?.priceCents).filter(Number.isFinite) : []
            return prices.length ? Math.min(...prices) : 0
          }
          next['name-charms'] = cents + cheapest(charmSizes, 'sizes') + cheapest(charmThicknesses, 'thicknesses')
        }
      }
      if (nameplate.status === 'fulfilled') {
        const cents = lowest(nameplate.value?.nameplatePricing?.types)
        if (cents) next.nameplate = cents
      }
      if (qr.status === 'fulfilled') {
        const cents = lowest((qr.value?.pricing ?? qr.value?.qrStandPricing)?.templates)
        if (cents) next['qr-stand'] = cents
      }
      if (lamp.status === 'fulfilled') {
        // the Lithophane Lamp Creator's shapes are the lamp_* templates
        const cents = lowest((lamp.value?.pricing ?? lamp.value?.photoLampPricing)?.templates, (id) => id.startsWith('lamp_'))
        if (cents) next['photo-lamp'] = cents
      }
      setPrices(next)
    })
    return () => controller.abort()
  }, [])

  return prices
}
