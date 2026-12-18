import { useEffect, useState } from 'react'
import api from '../../services/api'

/** Thickness options (with prices) set for charms. Empty means the built-in ones apply. */
export function useCharmThicknesses() {
  const [thicknesses, setThicknesses] = useState([])
  useEffect(() => {
    const controller = new AbortController()
    api
      .get('/settings/customizer/charm-thicknesses', { signal: controller.signal })
      .then(({ data }) => setThicknesses(Array.isArray(data?.thicknesses) ? data.thicknesses.filter((t) => t && typeof t.name === 'string' && Number.isInteger(t.priceCents)) : []))
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return thicknesses
}
