import { useEffect, useState } from 'react'
import api from '../../services/api'

let cached

/** The charm page's options (its own templates, plus fonts, materials, sizes), fetched once per page load. */
export function useCharmOptions() {
  const [state, setState] = useState(() => ({ data: cached ?? null, isLoading: !cached, error: null }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (cached) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState({ data: null, isLoading: true, error: null })
      api
        .get('/customizer/options', { params: { page: 'name-charms' }, signal: controller.signal })
        .then(({ data }) => {
          cached = data.options
          setState({ data: data.options, isLoading: false, error: null })
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setState({ data: null, isLoading: false, error })
        })
    }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])

  return { ...state, retry: () => setAttempt((n) => n + 1) }
}
