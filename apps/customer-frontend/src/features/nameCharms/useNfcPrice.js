import { useEffect, useState } from 'react'
import api from '../../services/api'

/** The admin-set add-on price (paise) for the NFC sticker pocket; 0 if unset or unavailable. */
export function useNfcPrice() {
  const [priceCents, setPriceCents] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api
      .get('/settings/customizer/nfc', { signal: controller.signal })
      .then(({ data }) => setPriceCents(Number.isInteger(data?.priceCents) && data.priceCents > 0 ? data.priceCents : 0))
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return priceCents
}
