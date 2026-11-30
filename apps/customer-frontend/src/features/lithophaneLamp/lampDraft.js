// Keeps the lamp the customer is designing while they sign in, then gives it back.
// It lives in sessionStorage (this tab only, gone when the tab closes) and holds the shape, the
// settings and a small working copy of the photo. The photo never leaves the browser.
import { LAMP_SHAPE_IDS } from './lampOrder.js'

export const LAMP_DRAFT_KEY = 'giftora.lampCreator.draft.v1'
export const LAMP_DRAFT_MAX_AGE_MS = 60 * 60 * 1000
// A draft larger than this is stored without the photo rather than risk filling the browser quota.
export const LAMP_DRAFT_MAX_PHOTO_CHARS = 1_500_000

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** storage must offer getItem / setItem / removeItem. Returns true when something was saved. */
export function saveLampDraft(storage, draft, now = Date.now()) {
  try {
    if (!storage || !draft || !LAMP_SHAPE_IDS.includes(draft.shapeId)) return false
    const photo =
      draft.photo && typeof draft.photo.dataUrl === 'string' && draft.photo.dataUrl.length <= LAMP_DRAFT_MAX_PHOTO_CHARS
        ? { name: String(draft.photo.name || 'photo.jpg').slice(0, 120), dataUrl: draft.photo.dataUrl }
        : null
    storage.setItem(
      LAMP_DRAFT_KEY,
      JSON.stringify({
        v: 1,
        savedAt: now,
        shapeId: draft.shapeId,
        params: isObject(draft.params) ? draft.params : {},
        tone: isObject(draft.tone) ? draft.tone : null,
        transform: isObject(draft.transform) ? draft.transform : null,
        photo,
      })
    )
    return true
  } catch {
    return false
  }
}

/** The saved draft, or null when there is none, it is too old, or it is damaged. */
export function loadLampDraft(storage, now = Date.now()) {
  try {
    if (!storage) return null
    const raw = storage.getItem(LAMP_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!isObject(parsed) || parsed.v !== 1) return null
    if (!LAMP_SHAPE_IDS.includes(parsed.shapeId)) return null
    if (typeof parsed.savedAt !== 'number' || now - parsed.savedAt > LAMP_DRAFT_MAX_AGE_MS || parsed.savedAt > now + 60_000) return null
    const photo =
      isObject(parsed.photo) && typeof parsed.photo.dataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(parsed.photo.dataUrl)
        ? { name: String(parsed.photo.name || 'photo.jpg'), dataUrl: parsed.photo.dataUrl }
        : null
    return {
      shapeId: parsed.shapeId,
      params: isObject(parsed.params) ? parsed.params : {},
      tone: isObject(parsed.tone) ? parsed.tone : null,
      transform: isObject(parsed.transform) ? parsed.transform : null,
      photo,
    }
  } catch {
    return null
  }
}

export function clearLampDraft(storage) {
  try {
    storage?.removeItem(LAMP_DRAFT_KEY)
  } catch {
    // nothing to clear
  }
}
