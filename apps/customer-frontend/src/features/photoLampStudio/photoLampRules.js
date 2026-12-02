// Upload limits and user-facing error messages for the Photo Lamp flow.
// Pure module: no DOM, no network, safe to unit-test in node.

// Backend limits (apps/backend/src/modules/lithophaneDesigner/lithophaneDesignRoutes.js and
// apps/backend/src/modules/customizer/stlValidator.js). Keep the client caps below these.
export const BACKEND_MAX_STL_BYTES = 50 * 1024 * 1024
export const BACKEND_MAX_BASE_STL_BYTES = 25 * 1024 * 1024
export const BACKEND_MAX_TRIANGLES = 1_000_000
export const BACKEND_MAX_PHOTO_BYTES = 15 * 1024 * 1024
export const BACKEND_MAX_PHOTO_DIMENSION = 8000

export const CLIENT_MAX_PANEL_STL_BYTES = 30 * 1024 * 1024
// A phone builds, checks and uploads the whole file in one tab: keep it small enough that the tab does not run out of memory.
export const PHONE_MAX_PANEL_STL_BYTES = 12 * 1024 * 1024
export const CLIENT_MAX_BASE_STL_BYTES = 20 * 1024 * 1024
export const CLIENT_MAX_TRIANGLES = 990_000

export const STL_HEADER_BYTES = 84
export const STL_TRIANGLE_BYTES = 50

export const PHOTO_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const PHOTO_MAX_FILE_BYTES = 15 * 1024 * 1024
export const PHOTO_MIN_DIMENSION = 200
export const PHOTO_MAX_DIMENSION = 4000

const MB = 1024 * 1024
const formatMb = (bytes) => (bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)

export function stlTriangleCount(byteLength) {
  return Math.max(0, Math.floor((byteLength - STL_HEADER_BYTES) / STL_TRIANGLE_BYTES))
}

/** Returns a user-facing message when a binary STL would be rejected, otherwise null. */
export function checkStlSize(byteLength, { label = 'lamp', maxBytes = CLIENT_MAX_PANEL_STL_BYTES } = {}) {
  if (byteLength > maxBytes) {
    return `The ${label} 3D file is ${formatMb(byteLength)} MB, above our ${formatMb(maxBytes)} MB upload limit. Lower the detail in the Size settings and try again.`
  }
  const triangles = stlTriangleCount(byteLength)
  if (triangles > CLIENT_MAX_TRIANGLES) {
    return `The ${label} 3D model has ${triangles.toLocaleString('en-US')} triangles, above our ${BACKEND_MAX_TRIANGLES.toLocaleString('en-US')} limit. Lower the detail in the Size settings and try again.`
  }
  return null
}

/** Returns a message when the picked file should be refused before reading it, otherwise null. */
export function validatePhotoFileMeta({ type, size, name } = {}) {
  const ext = String(name || '').toLowerCase().split('.').pop()
  const typeOk = PHOTO_ALLOWED_TYPES.includes(type) || (!type && ['jpg', 'jpeg', 'png', 'webp'].includes(ext))
  if (!typeOk) return 'Please choose a JPG, PNG or WebP photo.'
  if (!(size > 0)) return 'That file is empty. Please choose another photo.'
  if (size > PHOTO_MAX_FILE_BYTES) {
    return `That photo is ${formatMb(size)} MB. The largest we accept is ${formatMb(PHOTO_MAX_FILE_BYTES)} MB.`
  }
  return null
}

/** Returns a message when the decoded photo is too small to use, otherwise null. */
export function validatePhotoDimensions(width, height) {
  if (!(width > 0 && height > 0)) return 'We could not read that photo. Please try another one.'
  if (Math.min(width, height) < PHOTO_MIN_DIMENSION) {
    return `That photo is too small (${width} x ${height}px). Please use one at least ${PHOTO_MIN_DIMENSION}px on its shortest side.`
  }
  return null
}

/** Scales (width, height) down so the longest side is at most maxDimension. */
export function fitWithin(width, height, maxDimension = PHOTO_MAX_DIMENSION) {
  const longest = Math.max(width, height)
  if (longest <= maxDimension) return { width, height, scaled: false }
  const k = maxDimension / longest
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scaled: true }
}

function serverMessage(data) {
  if (!data) return null
  if (typeof data === 'string') return data.trim().startsWith('<') || data.trim().startsWith('{') ? null : data
  if (typeof data.error === 'string') return data.error
  if (typeof data.error?.message === 'string') return data.error.message
  if (typeof data.message === 'string') return data.message
  return null
}

/** Maps any upload/cart failure to a short readable sentence. Never returns raw JSON. */
export function mapUploadError(err) {
  const status = err?.response?.status
  const message = serverMessage(err?.response?.data)

  if (status === 413) return 'The upload was too large. Use a smaller photo or lower the detail in the Size settings.'
  if (status === 401 || status === 403) return 'Please sign in again to add this lamp to your cart.'
  if (status === 409) return 'This design was already saved with different files. Change any setting and try again.'
  if (status === 429) return 'Too many uploads. Please wait a minute and try again.'
  if (status >= 500) return 'Our server had a problem. Please try again in a moment.'
  if ((status === 400 || status === 422) && message) return message

  const code = err?.code
  const text = typeof err?.message === 'string' ? err.message : ''
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(text)) {
    return 'The upload timed out. Check your connection and try again.'
  }
  if (!err?.response && (code === 'ERR_NETWORK' || /network error/i.test(text))) {
    return 'Network problem. Check your connection and try again.'
  }
  if (message) return message
  if (text && !/^[\[{]/.test(text.trim()) && !/^Request failed with status code/i.test(text)) return text
  return 'Something went wrong adding the Photo Lamp to your cart. Please try again.'
}
