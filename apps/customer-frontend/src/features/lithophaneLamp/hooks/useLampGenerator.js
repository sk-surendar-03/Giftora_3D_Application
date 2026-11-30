import { useEffect, useRef, useState } from 'react'
import { LampGeneratorClient } from '../engine/workerClient'
import { createLampWorker } from '../engine/createLampWorker'

const IDLE = { status: 'idle', progress: 0, label: '', result: null, error: null }

// Runs the generator worker for the chosen shape. `grid` may be null until a photo is ready.
export function useLampGenerator(shapeId, params, grid, enabled = true) {
  const [state, setState] = useState(IDLE)
  const clientRef = useRef(null)

  useEffect(() => {
    const client = new LampGeneratorClient({
      createWorker: createLampWorker,
      debounceMs: 200,
      onStart: () => setState((s) => ({ ...s, status: 'generating', progress: 0, label: '', error: null })),
      onProgress: (fraction, label) => setState((s) => ({ ...s, progress: fraction, label })),
      onResult: (result) => setState({ status: 'ready', progress: 1, label: '', result, error: null }),
      onError: (code, message) =>
        setState((s) => ({ ...s, status: 'error', result: code === 'NOT_IMPLEMENTED' ? null : s.result, error: { code, message } })),
    })
    clientRef.current = client
    return () => {
      client.dispose()
      clientRef.current = null
    }
  }, [])

  useEffect(() => {
    const client = clientRef.current
    if (!client) return
    if (!enabled || !grid) {
      client.cancel()
      setState(IDLE)
      return
    }
    client.request(shapeId, params, grid)
  }, [shapeId, params, grid, enabled])

  return state
}
