// The lamp designer's saved draft (the header "Drafts" menu and the draft bar). It lives in this
// browser's localStorage through customizerDraft/draftManager.js, product type 'lamp'. It holds the
// shape, the settings, the tone and the photo edits, and a small JPEG copy of the photo when that is
// small enough. The photo never leaves the browser. Pure functions, no DOM.

// A photo copy larger than this (decoded, about 600 KB) is left out of the draft rather than risk the browser quota.
export const LAMP_DRAFT_PHOTO_MAX_BYTES = 600 * 1024

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const PHOTO_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]*)$/

/** Decoded size of a base64 data URL in bytes (0 when it is not one). */
export function dataUrlBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return 0
  const i = dataUrl.indexOf(',')
  if (i < 0) return 0
  const b64 = dataUrl.slice(i + 1)
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad)
}

/** The photo as it may be stored, or null when it is missing, not an image data URL, or too big. */
export function draftPhoto(photo) {
  if (!isObject(photo) || typeof photo.dataUrl !== 'string') return null
  if (!PHOTO_URL.test(photo.dataUrl)) return null
  if (dataUrlBytes(photo.dataUrl) > LAMP_DRAFT_PHOTO_MAX_BYTES) return null
  return { name: String(photo.name || 'photo.jpg').slice(0, 120), dataUrl: photo.dataUrl }
}

/** The object saved as the draft. `title` is what the Drafts menu shows. */
export function buildLampDraftData({ shapeId, params, tone, transform, photo, title }) {
  return {
    shapeId: String(shapeId || ''),
    title: typeof title === 'string' ? title.slice(0, 60) : '',
    params: isObject(params) ? params : {},
    tone: isObject(tone) ? tone : null,
    transform: isObject(transform) ? transform : null,
    photo: draftPhoto(photo),
  }
}

/**
 * A stored draft turned into what the page can apply, or null when it is unusable.
 * A shape that is not launched falls back to the first launched one (and its own default settings).
 */
export function sanitizeLampDraft(data, enabledShapes) {
  if (!isObject(data) || !Array.isArray(enabledShapes) || enabledShapes.length === 0) return null
  const known = enabledShapes.includes(data.shapeId)
  return {
    shapeId: known ? data.shapeId : enabledShapes[0],
    // settings of a shape that is not launched do not apply to the fallback shape
    params: known && isObject(data.params) ? { ...data.params } : {},
    tone: isObject(data.tone) ? { ...data.tone } : null,
    transform: isObject(data.transform) ? { ...data.transform } : null,
    photo: draftPhoto(data.photo),
  }
}
