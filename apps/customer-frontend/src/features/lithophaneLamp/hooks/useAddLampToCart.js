import { useState, useCallback } from 'react'
import api from '../../../services/api'
import {
  createPhotoLampDesign,
  uploadPhotoLampStl,
  uploadPhotoLampBaseStl,
  uploadPhotoLampPreview,
  addPhotoLampToCart,
} from '../../photoLampStudio/api/photoLampDesignApi.js'
import { mapUploadError } from '../../photoLampStudio/photoLampRules.js'
import { buildBinaryStl } from '../engine/export'
import { validateLampMesh } from '../lampValidation'
import { LAMP_PHASES, submitLampOrder } from '../lampCartFlow.js'

export { LAMP_PHASES as PHASE_LABELS }

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function dataUrlToBlob(dataUrl) {
  const arr = dataUrl.split(',')
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png'
  const bytes = atob(arr[1])
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes.charCodeAt(i)
  return new Blob([out], { type: mime })
}

// The existing cap route also carries a lamp's lid / frame file.
async function uploadCapStl(designId, blob, sha256) {
  const headers = { 'Content-Type': 'application/octet-stream' }
  if (sha256) {
    headers['X-STL-SHA256'] = sha256
    headers['X-Content-SHA256'] = sha256
  }
  const res = await api.put(`/photo-lamp-designs/${designId}/cap-stl`, blob, {
    headers,
    transformRequest: [(body) => body],
    maxBodyLength: Infinity,
  })
  return res.data?.design
}

/**
 * Adds a generated Lithophane Lamp Creator design to the existing cart.
 *
 * addToCart({ shapeId, title, params, tone, transform, imageDigest, lighting, parts,
 *             capturePreview, meshAcknowledged, quantity, shippingMethod, note })
 *   parts   - LampResult.parts from the generator
 *   imageDigest - computeImageDigest(thicknessGrid) from ../lampOrder.js
 * Resolves with { designId, cart, capUploaded, previewUploaded, meshStatus }; rejects with the original
 * error after setting a readable `error` message.
 */
export function useAddLampToCart() {
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState(null)
  const [added, setAdded] = useState(false)

  const clearAdded = useCallback(() => {
    setAdded(false)
    setError(null)
    setPhase('idle')
  }, [])

  const addToCart = useCallback(async (payload) => {
    setError(null)
    setAdded(false)
    try {
      const result = await submitLampOrder(
        {
          validate: validateLampMesh,
          buildStl: buildBinaryStl,
          sha256Hex,
          toBlob: dataUrlToBlob,
          setPhase,
          onWarn: (message) => console.warn('Lithophane lamp:', message),
          api: {
            createDesign: createPhotoLampDesign,
            uploadPanel: uploadPhotoLampStl,
            uploadBase: uploadPhotoLampBaseStl,
            uploadCap: uploadCapStl,
            uploadPreview: uploadPhotoLampPreview,
            addToCart: addPhotoLampToCart,
          },
        },
        payload
      )
      if (typeof window !== 'undefined' && result.cart) {
        window.dispatchEvent(new CustomEvent('giftora:cart-updated', { detail: result.cart }))
      }
      setAdded(true)
      return result
    } catch (err) {
      setError(mapUploadError(err))
      setPhase('idle')
      throw err
    }
  }, [])

  return {
    addToCart,
    phase,
    error,
    added,
    busy: phase !== 'idle' && phase !== 'done',
    clearAdded,
  }
}
