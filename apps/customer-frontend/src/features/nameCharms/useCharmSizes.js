import { useEffect, useState } from 'react'
import api from '../../services/api'

/**
 * Sizes (with prices) the shop owner set for charms. Empty until loaded or when
 * none are set, in which case the page falls back to the built-in charm sizes.
 */
export function useCharmSizes() {
  const [sizes, setSizes] = useState([])
  useEffect(() => {
    const controller = new AbortController()
    api
      .get('/settings/customizer/charm-sizes', { signal: controller.signal })
      .then(({ data }) => setSizes(Array.isArray(data?.sizes) ? data.sizes.filter((s) => s && typeof s.name === 'string' && Number.isInteger(s.priceCents)) : []))
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return sizes
}
