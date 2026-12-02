import { useCallback, useEffect, useState } from 'react'
import { fetchWallet } from './walletApi.js'

/**
 * Loads the signed-in customer's wallet. If it cannot be loaded the page simply carries on without wallet features.
 * `reload()` fetches it again (after converting credits, for example).
 */
export function useWallet({ enabled = true } = {}) {
  const [state, setState] = useState({ data: null, isLoading: enabled, error: null })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    fetchWallet(controller.signal)
      .then((data) => setState({ data, isLoading: false, error: null }))
      .catch((error) => {
        if (controller.signal.aborted) return
        setState({ data: null, isLoading: false, error })
      })
    return () => controller.abort()
  }, [enabled, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { ...state, isLoading: enabled ? state.isLoading : false, reload }
}
