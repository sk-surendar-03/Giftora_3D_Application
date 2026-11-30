// Cart preview decision logic. Pure (no DOM, no React) so it can be unit tested in node.

// The backend stores the preview as image/png and rejects bodies over 2 MB
// (lithophaneDesignRoutes.js MAX_PREVIEW_BYTES).
export const PREVIEW_MAX_BYTES = 2 * 1024 * 1024
export const PREVIEW_MAX_DIMENSION = 1024
export const PREVIEW_CAPTURE_TIMEOUT_MS = 3000

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,'

// Cheap fingerprint of a (possibly very long) string: length plus a sample of its characters.
function fingerprint(value) {
  if (typeof value !== 'string') return ''
  const len = value.length
  if (len <= 96) return `${len}:${value}`
  const step = Math.max(1, Math.floor(len / 64))
  let sample = ''
  for (let i = 0; i < len; i += step) sample += value[i]
  return `${len}:${value.slice(0, 32)}:${sample}:${value.slice(-32)}`
}

// Everything that changes what the 3D viewer shows. A snapshot is only reusable while this is unchanged.
export function previewDesignSignature({
  shape,
  photos = [],
  activePhotoIndex = 0,
  printSettings,
  baseSettings,
  lightingSettings,
  personalization,
} = {}) {
  const photo = photos[activePhotoIndex] || photos[0] || null
  return JSON.stringify({
    shape: shape ?? null,
    photo: photo
      ? {
          id: photo.id ?? null,
          key: photo.photoKey ?? null,
          src: fingerprint(photo.dataUrl),
          adjustments: photo.adjustments ?? null,
        }
      : null,
    printSettings: printSettings ?? null,
    baseSettings: baseSettings ?? null,
    lightingSettings: lightingSettings ?? null,
    personalization: personalization ?? null,
  })
}

export function isUsablePreviewDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_DATA_URL_PREFIX)) return false
  const base64Length = dataUrl.length - PNG_DATA_URL_PREFIX.length
  if (base64Length <= 0) return false
  return Math.floor((base64Length * 3) / 4) <= PREVIEW_MAX_BYTES
}

export function withTimeout(promise, ms, fallback = null) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  return Promise.race([Promise.resolve(promise).catch(() => fallback), timeout]).finally(() => clearTimeout(timer))
}

// The preview step of Add to Cart. A preview is nice to have, never a reason to fail the order:
// every failure (nothing captured, unusable image, upload error) is reported and swallowed.
export async function uploadPreviewNonFatal({ designId, capturePreview, toBlob, upload, onWarn = () => {} }) {
  try {
    if (typeof capturePreview !== 'function') return { uploaded: false, reason: 'no-capture' }
    const dataUrl = await capturePreview()
    if (!dataUrl) return { uploaded: false, reason: 'no-preview' }
    if (!isUsablePreviewDataUrl(dataUrl)) {
      onWarn('Preview skipped: not a PNG within the 2 MB limit.')
      return { uploaded: false, reason: 'unusable' }
    }
    const blob = toBlob(dataUrl)
    if (!blob) return { uploaded: false, reason: 'no-blob' }
    await upload(designId, blob)
    return { uploaded: true, reason: null }
  } catch (err) {
    onWarn(`Preview upload skipped: ${err?.message || err}`)
    return { uploaded: false, reason: 'error' }
  }
}

// Decides which preview goes with the order. Never throws and never blocks the order:
// returns a PNG data URL, or null when the order should continue without a preview.
//  - a manual snapshot taken for the current design is reused
//  - otherwise (none, or stale) a fresh frame is captured from the live viewer
//  - a stale snapshot is never attached to a different design
export async function resolvePreviewDataUrl({
  snapshot,
  snapshotSignature,
  currentSignature,
  capture,
  timeoutMs = PREVIEW_CAPTURE_TIMEOUT_MS,
  onWarn = () => {},
}) {
  if (snapshot && snapshotSignature != null && snapshotSignature === currentSignature) {
    if (isUsablePreviewDataUrl(snapshot)) return snapshot
    onWarn('Manual snapshot is not a usable PNG; capturing a fresh preview.')
  }

  if (typeof capture !== 'function') {
    onWarn('No preview capture function available; continuing without a preview.')
    return null
  }

  try {
    const fresh = await withTimeout(capture(), timeoutMs, null)
    if (isUsablePreviewDataUrl(fresh)) return fresh
    onWarn(fresh ? 'Captured preview was not a usable PNG (type or size); continuing without a preview.' : 'Preview capture returned nothing (viewer not ready, WebGL lost or timed out); continuing without a preview.')
  } catch (err) {
    onWarn(`Preview capture failed: ${err?.message || err}`)
  }
  return null
}
