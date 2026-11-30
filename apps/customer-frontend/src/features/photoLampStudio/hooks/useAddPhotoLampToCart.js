import { useState, useCallback } from 'react'
import {
  createPhotoLampDesign,
  uploadPhotoLampImage,
  uploadPhotoLampStl,
  uploadPhotoLampBaseStl,
  uploadPhotoLampPreview,
  addPhotoLampToCart as apiAddPhotoLampToCart,
} from '../api/photoLampDesignApi.js'
import api from '../../../services/api'
import { exportGeometryToBinarySTL } from '../geometry/stlExporter'
import {
  BACKEND_MAX_PHOTO_BYTES,
  CLIENT_MAX_BASE_STL_BYTES,
  CLIENT_MAX_PANEL_STL_BYTES,
  PHOTO_MAX_DIMENSION,
  checkStlSize,
  mapUploadError,
} from '../photoLampRules.js'
import { uploadPreviewNonFatal } from '../photoLampPreview.js'
import {
  buildCreateDesignInput,
  buildDesignConfig,
  buildMeshValidationPayload,
  buildSanitizedPhoto,
  meshOrderPolicy,
  modelledPhotoCount,
  sanitizePrintSettingsForServer,
  selectModelledPhoto,
  signedVolumeCm3,
} from '../photoLampOrder.js'

export const PHASE_LABELS = {
  idle: 'Add Photo Lamp to Cart',
  'uploading-photos': 'Processing & uploading photos...',
  'compiling-stl': 'Compiling 3D mesh...',
  'creating-design': 'Creating design...',
  'uploading-stl': 'Uploading lamp STL...',
  'uploading-base-stl': 'Uploading base STL...',
  'uploading-cap-stl': 'Uploading lamp cap...',
  'uploading-preview': 'Uploading preview...',
  'adding-to-cart': 'Adding to cart...',
  done: 'Added to Cart',
}

// Backend rejects a measured volume outside this range (lithophaneDesignService.js storeStl).
const MIN_SOLID_VOLUME_CM3 = 1
const MAX_SOLID_VOLUME_CM3 = 5000

async function uploadCapStl(designId, buffer, sha256) {
  const headers = { 'Content-Type': 'application/octet-stream' }
  if (sha256) {
    headers['X-STL-SHA256'] = sha256
    headers['X-Content-SHA256'] = sha256
  }
  const res = await api.put(`/photo-lamp-designs/${designId}/cap-stl`, buffer, {
    headers,
    transformRequest: [(body) => body],
    maxBodyLength: Infinity,
  })
  return res.data?.design
}

async function sha256Hex(arrayBuffer) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

function dataUrlToBlob(dataUrl) {
  const arr = dataUrl.split(',')
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png'
  const bstr = atob(arr[1])
  let n = bstr.length
  const u8arr = new Uint8Array(n)
  while (n--) u8arr[n] = bstr.charCodeAt(n)
  return new Blob([u8arr], { type: mime })
}

function reencodeJpeg(blob, maxDimension) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      URL.revokeObjectURL(url)
      let { width, height } = img
      const longest = Math.max(width, height)
      if (longest > maxDimension) {
        const k = maxDimension / longest
        width = Math.round(width * k)
        height = Math.round(height * k)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return resolve(blob)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob((out) => resolve(out || blob), 'image/jpeg', 0.9)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(blob)
    }
    img.src = url
  })
}

// The server accepts up to 15 MB and 8000 px; only shrink photos that would be refused.
async function compressImageBlobIfNeeded(blob, maxBytes = BACKEND_MAX_PHOTO_BYTES * 0.8) {
  if (!blob || blob.size <= maxBytes) return blob
  let out = blob
  for (const dim of [PHOTO_MAX_DIMENSION, 2500, 1600]) {
    out = await reencodeJpeg(blob, dim)
    if (out.size <= maxBytes) return out
  }
  return out
}

export function useAddPhotoLampToCart() {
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
      const {
        title = 'Custom Lithophane Photo Lamp',
        templateId = 'cylinder',
        shape = 'cylinder',
        printSettings,
        baseSettings,
        lightingSettings,
        personalization,
        photos = [],
        activePhotoIndex = 0,
        meshReport,
        meshAcknowledged = false,
        lithophaneGeometry,
        baseGeometry,
        frameGeometry,
        capturePreview,
        quantity = 1,
        shippingMethod,
        note,
      } = payload

      // Only the photo the 3D model is built from is stored, so what is manufactured,
      // charged and recorded always agree.
      const modelled = selectModelledPhoto(photos, activePhotoIndex)
      if (!modelled) {
        throw new Error('Please select at least one photo before adding to cart.')
      }

      const meshPolicy = meshOrderPolicy(meshReport)
      if (meshPolicy.blocked) throw new Error(meshPolicy.notice)
      if (meshPolicy.requiresAcknowledgement && !meshAcknowledged) {
        throw new Error('Please confirm the manual engineering review notice before ordering this lamp.')
      }

      setPhase('uploading-photos')
      const { photo: p } = modelled
      let photoKey = p.photoKey
      let sha256 = p.sha256
      if (!photoKey && (p.dataUrl || p.file || p.blob)) {
        let blob = p.blob || p.file
        if (!blob && p.dataUrl) blob = dataUrlToBlob(p.dataUrl)
        if (blob) {
          blob = await compressImageBlobIfNeeded(blob)
          const uploadRes = await uploadPhotoLampImage(blob, blob.type || 'image/jpeg')
          const photoData = uploadRes?.photo || uploadRes
          photoKey = photoData?.photoKey || uploadRes?.photoKey
          sha256 = photoData?.sha256 || uploadRes?.sha256
        }
      }
      // The single modelled photo always occupies slot 0 (every template has a slot 0).
      const sanitizedPhotos = [buildSanitizedPhoto(p, 0, { photoKey, sha256 })]

      setPhase('compiling-stl')
      if (!lithophaneGeometry) {
        throw new Error('3D geometry is not generated yet. Please wait for the viewer to render.')
      }

      const volumeCm3 = signedVolumeCm3(lithophaneGeometry)
      if (!(volumeCm3 >= MIN_SOLID_VOLUME_CM3) || volumeCm3 > MAX_SOLID_VOLUME_CM3) {
        throw new Error('The 3D model size could not be measured reliably. Please change a setting so the model regenerates, then try again.')
      }

      const panelStlBytes = exportGeometryToBinarySTL(
        lithophaneGeometry,
        `Giftora Photo Lamp - ${templateId}`
      )
      if (!panelStlBytes || panelStlBytes.byteLength < 84) {
        throw new Error('Could not generate binary STL for lithophane panel.')
      }
      const panelProblem = checkStlSize(panelStlBytes.byteLength, {
        label: 'lamp',
        maxBytes: CLIENT_MAX_PANEL_STL_BYTES,
      })
      if (panelProblem) throw new Error(panelProblem)
      const panelSha256 = await sha256Hex(panelStlBytes)
      const panelBlob = new Blob([panelStlBytes], { type: 'application/octet-stream' })

      let baseBlob = null
      let baseSha256 = null
      if (baseGeometry && baseSettings?.enabled !== false) {
        const baseStlBytes = exportGeometryToBinarySTL(
          baseGeometry,
          `Giftora Lamp Base - ${templateId}`
        )
        if (baseStlBytes && baseStlBytes.byteLength >= 84) {
          const baseProblem = checkStlSize(baseStlBytes.byteLength, {
            label: 'base',
            maxBytes: CLIENT_MAX_BASE_STL_BYTES,
          })
          if (baseProblem) throw new Error(baseProblem)
          baseSha256 = await sha256Hex(baseStlBytes)
          baseBlob = new Blob([baseStlBytes], { type: 'application/octet-stream' })
        }
      }

      setPhase('creating-design')
      const designConfig = buildDesignConfig({ printSettings, baseSettings, lightingSettings, personalization })

      const createRes = await createPhotoLampDesign(
        buildCreateDesignInput({
          title,
          templateId,
          shape,
          photos: sanitizedPhotos,
          designConfig,
          printSettings: sanitizePrintSettingsForServer(printSettings),
          baseSettings,
          lightingSettings,
          personalization,
          meshValidation: buildMeshValidationPayload(meshReport),
          photoCount: modelledPhotoCount({ photos, activePhotoIndex }),
          uploadedPhotoCount: photos.length,
        })
      )

      const designId = createRes?.id
      if (!designId) {
        throw new Error('Server did not return a valid design ID.')
      }

      setPhase('uploading-stl')
      await uploadPhotoLampStl(designId, panelBlob, panelSha256)

      if (baseBlob && baseSha256) {
        setPhase('uploading-base-stl')
        await uploadPhotoLampBaseStl(designId, baseBlob, baseSha256)
      }

      // The top cap is part of the lamp but optional for the order: a failure here is reported
      // in the result and must not stop the customer's order.
      let capUploaded = false
      if (frameGeometry) {
        try {
          const capStlBytes = exportGeometryToBinarySTL(frameGeometry, `Giftora Lamp Cap - ${templateId}`)
          if (capStlBytes && capStlBytes.byteLength >= 84 && !checkStlSize(capStlBytes.byteLength, { label: 'cap', maxBytes: CLIENT_MAX_BASE_STL_BYTES })) {
            setPhase('uploading-cap-stl')
            await uploadCapStl(designId, new Blob([capStlBytes], { type: 'application/octet-stream' }), await sha256Hex(capStlBytes))
            capUploaded = true
          }
        } catch (capErr) {
          console.warn('Lamp cap STL upload skipped:', capErr)
        }
      }

      setPhase('uploading-preview')
      // designId is the id the server returned for this design (the existing record when an identical
      // design was ordered before), so the preview always attaches to the right design.
      await uploadPreviewNonFatal({
        designId,
        capturePreview,
        toBlob: dataUrlToBlob,
        upload: uploadPhotoLampPreview,
        onWarn: (message) => console.warn('Lithophane preview:', message),
      })

      setPhase('adding-to-cart')
      const cartRes = await apiAddPhotoLampToCart({
        lithophaneDesignId: designId,
        quantity,
        shippingMethod,
        note,
      })

      if (typeof window !== 'undefined' && cartRes?.cart) {
        window.dispatchEvent(new CustomEvent('giftora:cart-updated', { detail: cartRes.cart }))
      }

      setPhase('done')
      setAdded(true)
      return { designId, cart: cartRes.cart, capUploaded }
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
