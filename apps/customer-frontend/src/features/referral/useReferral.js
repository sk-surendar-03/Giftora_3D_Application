import { useEffect, useState } from 'react'
import { fetchReferral } from './referralApi.js'

/** Loads the signed-in customer's referral code, numbers and friends list. */
export function useReferral({ enabled = true } = {}) {
  const [state, setState] = useState({ data: null, isLoading: enabled, error: null })

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    fetchReferral(controller.signal)
      .then((data) => setState({ data, isLoading: false, error: null }))
      .catch((error) => {
        if (controller.signal.aborted) return
        setState({ data: null, isLoading: false, error })
      })
    return () => controller.abort()
  }, [enabled])

  return { ...state, isLoading: enabled ? state.isLoading : false }
}
