import { useCallback, useEffect, useRef, useState } from 'react'
import { LampGeneratorClient } from '../engine/workerClient'
import { createLampWorker } from '../engine/createLampWorker'
import { buildThicknessSource } from '../engine/browserImage'
import { FullGenerateError, generateFullResult } from '../engine/exportRun'

// Builds the lamp at file detail (for a download or an order) in its own short-lived worker, so the
// live preview keeps running untouched. The last result is kept, so STL, 3MF and the cart reuse one
// build while nothing has changed.

function oneShotGenerate(shapeId, params, grid, onProgress, track) {
  return new Promise((resolve, reject) => {
    const client = new LampGeneratorClient({
      createWorker: createLampWorker,
      debounceMs: 0,
      onProgress,
      onResult: (result) => {
        client.dispose()
        resolve(result)
      },
      onError: (code, message) => {
        client.dispose()
        reject(Object.assign(new Error(message), { code }))
      },
    })
    track({ client, reject })
    client.request(shapeId, params, grid)
  })
}

export function fullLampKey({ shapeId, params, wantedQuality, maxPanelBytes, photo, transform, tone }) {
  return JSON.stringify([
    shapeId,
    params,
    wantedQuality,
    maxPanelBytes ?? null,
    photo ? [photo.id ?? null, photo.name, photo.source?.width, photo.source?.height] : null,
    transform,
    tone,
  ])
}

export function useFullLamp({ photo, transform, tone }) {
  const [state, setState] = useState({ status: 'idle', progress: 0, label: '', error: null })
  const [cached, setCached] = useState(null)
  const activeRef = useRef(null)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      const active = activeRef.current
      if (active) {
        active.client.dispose()
        active.reject(new FullGenerateError('CANCELLED', 'Cancelled.'))
        activeRef.current = null
      }
    }
  }, [])

  const cancel = useCallback(() => {
    const active = activeRef.current
    if (!active) return
    activeRef.current = null
    active.client.dispose()
    active.reject(new FullGenerateError('CANCELLED', 'Cancelled.'))
  }, [])

  // The cached full build for these inputs, or null when it is missing or out of date.
  const current = useCallback(
    (args) => (cached && cached.key === fullLampKey({ ...args, photo, transform, tone }) ? cached.value : null),
    [cached, photo, transform, tone]
  )

  const generate = useCallback(
    async ({ shapeId, params, wantedQuality = 'normal', maxPanelBytes, estimateBytes }) => {
      if (!photo) throw new Error('Add a photo first.')
      const key = fullLampKey({ shapeId, params, wantedQuality, maxPanelBytes, photo, transform, tone })
      if (cached && cached.key === key) return cached.value

      cancel()
      setState({ status: 'generating', progress: 0, label: '', error: null })
      try {
        const value = await generateFullResult(
          {
            makeGrid: (width) => buildThicknessSource(photo, transform, tone, width).grid,
            generate: (id, p, grid, onProgress) =>
              oneShotGenerate(id, p, grid, onProgress, (handle) => {
                activeRef.current = handle
              }),
          },
          shapeId,
          params,
          wantedQuality,
          {
            maxPanelBytes,
            estimateBytes,
            onProgress: (fraction, label) => {
              if (aliveRef.current) setState((s) => ({ ...s, progress: fraction, label }))
            },
          }
        )
        activeRef.current = null
        if (aliveRef.current) {
          setCached({ key, value })
          setState({ status: 'ready', progress: 1, label: '', error: null })
        }
        return value
      } catch (err) {
        activeRef.current = null
        if (aliveRef.current && !(err instanceof FullGenerateError && err.code === 'CANCELLED')) {
          setState({ status: 'error', progress: 0, label: '', error: err })
        }
        throw err
      }
    },
    [photo, transform, tone, cached, cancel]
  )

  return { ...state, generate, current, cancel }
}
