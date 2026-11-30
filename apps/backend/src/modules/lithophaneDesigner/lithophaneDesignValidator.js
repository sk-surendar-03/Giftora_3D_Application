import { createHash } from 'node:crypto'
import { HttpError } from '../../utils/httpError.js'
import {
  LITHOPHANE_TEMPLATES,
  VALID_BASE_TYPES,
  VALID_PUCK_TYPES,
  VALID_TEMPLATE_IDS,
} from './lithophaneDesignOptions.js'

function bad(msg) {
  return new HttpError(400, msg)
}

function sha256Hex(str) {
  return createHash('sha256').update(str).digest('hex')
}

const TEMPLATE_MAP = new Map(LITHOPHANE_TEMPLATES.map((t) => [t.id, t]))

// Mirrors the browser's ImageAdjustmentSettings (photoLampStudio
// geometry/imageProcessor.ts getDefaultAdjustments + types/lithophane.ts).
export const PHOTO_ADJUSTMENT_DEFAULTS = Object.freeze({
  brightness: 0,
  contrast: 15,
  gamma: 1.0,
  sharpness: 20,
  grayscale: true,
  invertTones: false,
  denoise: false,
  rotation: 0,
  flipH: false,
  flipV: false,
  cropAspect: 'free',
  zoom: 1.0,
  panX: 0,
  panY: 0,
})

const NUMERIC_ADJUSTMENTS = {
  brightness: [-100, 100],
  contrast: [-100, 100],
  gamma: [0.5, 2.5],
  sharpness: [0, 100],
  zoom: [1, 3],
  panX: [-100, 100],
  panY: [-100, 100],
}
const BOOLEAN_ADJUSTMENTS = ['grayscale', 'invertTones', 'denoise', 'flipH', 'flipV']
const VALID_ROTATIONS = new Set([0, 90, 180, 270])
const VALID_CROP_ASPECTS = new Set(['free', '1:1', '4:3', '16:9', '3:4', '9:16'])

const PRINT_ENUMS = {
  samplingResolution: new Set(['low', 'medium', 'high', 'ultra']),
  seamPosition: new Set(['back', 'side', 'auto']),
}
const PRINT_RANGES = {
  smoothingRadius: [0, 3],
  borderWidthMm: [0, 20],
  frameThicknessMm: [0, 20],
  curveAngleDeg: [30, 360],
}

const MESH_STATUSES = new Set(['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID'])
const MESH_COUNT_KEYS = ['openEdgeCount', 'nonManifoldEdgeCount', 'degenerateTriangleCount', 'triangleCount']
const MAX_MESH_COUNT = 100_000_000
const MAX_MESH_ISSUES = 25
const MAX_PHOTO_SLOTS = 8

const round3 = (n) => Math.round(n * 1000) / 1000

// ─── Lithophane Lamp Creator ("lamp_*" templates) ───────────────────────────
// The creator processes the photo in the browser and sends only the generated 3D files,
// so no original photo is uploaded or stored. The design is identified by the lamp block
// below; imageDigest (a SHA-256 of the edited image the browser used) keeps two different
// photos with identical settings from sharing one design.
const LAMP_PARAM_KEY = /^[A-Za-z][A-Za-z0-9]{0,39}$/
// A choice name (select value), e.g. 'raised', 'magnets'.
const LAMP_PARAM_TEXT = /^[A-Za-z0-9_.-]{0,30}$/
// Base/lid text the customer types onto the lamp (Giftora text customisation, 2026-11-30): any
// printable character incl. letters with accents, but no control/newline-smuggling bytes beyond
// an actual line break, which the lid text alone allows (it is a multi-line field in the browser).
const LAMP_FREE_TEXT = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/
// Keys stored as free text rather than a short choice name; capped at the browser's own limits
// (lithophaneLamp/lithobox/shapes/box/params.ts: baseText maxLength 40, topText maxLength 200).
const LAMP_FREE_TEXT_KEYS = { baseText: 40, topText: 200 }
const MAX_LAMP_PARAMS = 40
const LAMP_NUMBER_LIMIT = 100000
// Known keys get tight ranges (mirror the browser registry); unknown keys only get the generic limits.
const LAMP_KNOWN_PARAM_RANGES = {
  // Wider than the browser registry (thinnest 0.3-3 mm, thickest 1.5-8 mm) on purpose: the server only
  // rejects nonsense; a test in the customer frontend fails if the registry ever outgrows these.
  minThicknessMm: [0.2, 5],
  maxThicknessMm: [0.8, 10],
  widthMm: [10, 400],
  heightMm: [10, 400],
  diameterMm: [10, 400],
  depthMm: [1, 400],
  wallThicknessMm: [0.4, 10],
  baseHeightMm: [0, 100],
  lidHeightMm: [0, 60],
}
const LAMP_TONE_RANGES = {
  brightness: [-100, 100],
  contrast: [-100, 100],
  exposureStops: [-3, 3],
  gamma: [0.3, 3],
  zoom: [0.5, 4],
  panX: [-100, 100],
  panY: [-100, 100],
  rotationDeg: [-360, 360],
}
const LAMP_TONE_FLAGS = ['invert', 'flipH', 'flipV']

export const LAMP_IMAGE_DEFAULTS = Object.freeze({
  brightness: 0,
  contrast: 0,
  exposureStops: 0,
  gamma: 1,
  zoom: 1,
  panX: 0,
  panY: 0,
  rotationDeg: 0,
  invert: false,
  flipH: false,
  flipV: false,
  cropAspect: 'free',
})

function normalizeLampBlock(raw, templateMeta) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw bad('Lamp creator designs need a "lamp" block describing the shape and settings.')
  }
  if (raw.shapeId !== templateMeta.shapeId) {
    throw bad(`lamp.shapeId must be "${templateMeta.shapeId}" for template "${templateMeta.id}".`)
  }

  const rawParams = raw.params
  if (!rawParams || typeof rawParams !== 'object' || Array.isArray(rawParams)) {
    throw bad('lamp.params must be an object.')
  }
  const entries = Object.entries(rawParams)
  if (entries.length > MAX_LAMP_PARAMS) throw bad(`lamp.params can have at most ${MAX_LAMP_PARAMS} entries.`)
  const params = {}
  for (const [key, value] of entries) {
    if (!LAMP_PARAM_KEY.test(key)) throw bad(`lamp.params has an invalid name "${String(key).slice(0, 40)}".`)
    if (typeof value === 'number') {
      const range = LAMP_KNOWN_PARAM_RANGES[key] ?? [-LAMP_NUMBER_LIMIT, LAMP_NUMBER_LIMIT]
      if (!Number.isFinite(value) || value < range[0] || value > range[1]) {
        throw bad(`lamp.params "${key}" must be a number between ${range[0]} and ${range[1]}.`)
      }
      params[key] = round3(value)
    } else if (typeof value === 'boolean') {
      params[key] = value
    } else if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(LAMP_FREE_TEXT_KEYS, key)) {
      const limit = LAMP_FREE_TEXT_KEYS[key]
      if (value.length > limit) throw bad(`lamp.params "${key}" must be at most ${limit} characters.`)
      if (!LAMP_FREE_TEXT.test(value)) throw bad(`lamp.params "${key}" has an unsupported character.`)
      params[key] = value
    } else if (typeof value === 'string' && LAMP_PARAM_TEXT.test(value)) {
      params[key] = value
    } else {
      throw bad(`lamp.params "${key}" must be a number, true/false or a short choice name.`)
    }
  }
  if (
    typeof params.minThicknessMm === 'number' &&
    typeof params.maxThicknessMm === 'number' &&
    params.maxThicknessMm < params.minThicknessMm + 0.2
  ) {
    throw bad('lamp.params "maxThicknessMm" must be thicker than "minThicknessMm".')
  }

  const rawImage = raw.image && typeof raw.image === 'object' && !Array.isArray(raw.image) ? raw.image : {}
  const image = {}
  for (const [key, [min, max]] of Object.entries(LAMP_TONE_RANGES)) {
    const value = rawImage[key]
    if (value === undefined || value === null) {
      image[key] = LAMP_IMAGE_DEFAULTS[key]
      continue
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw bad(`lamp.image "${key}" must be a number between ${min} and ${max}.`)
    }
    image[key] = round3(value)
  }
  for (const key of LAMP_TONE_FLAGS) {
    const value = rawImage[key]
    if (value === undefined || value === null) {
      image[key] = LAMP_IMAGE_DEFAULTS[key]
      continue
    }
    if (typeof value !== 'boolean') throw bad(`lamp.image "${key}" must be true or false.`)
    image[key] = value
  }
  if (rawImage.cropAspect === undefined || rawImage.cropAspect === null) {
    image.cropAspect = LAMP_IMAGE_DEFAULTS.cropAspect
  } else {
    if (!VALID_CROP_ASPECTS.has(rawImage.cropAspect)) {
      throw bad(`lamp.image "cropAspect" must be one of ${Array.from(VALID_CROP_ASPECTS).join(', ')}.`)
    }
    image.cropAspect = rawImage.cropAspect
  }

  const imageDigest = typeof raw.imageDigest === 'string' ? raw.imageDigest.trim().toLowerCase() : ''
  if (!/^[a-f0-9]{64}$/.test(imageDigest)) {
    throw bad('lamp.imageDigest must be the SHA-256 (64 hex characters) of the edited image.')
  }

  const out = { shapeId: raw.shapeId, params, image, imageDigest }
  if (raw.generatorVersion !== undefined && raw.generatorVersion !== null) {
    if (typeof raw.generatorVersion !== 'string' || !/^[A-Za-z0-9._-]{1,20}$/.test(raw.generatorVersion)) {
      throw bad('lamp.generatorVersion must be a short version string.')
    }
    out.generatorVersion = raw.generatorVersion
  }
  return out
}

function normalizePhotoAdjustments(raw, slot) {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad(`Photo slot ${slot}: adjustments must be an object.`)

  const out = {}
  for (const [key, [min, max]] of Object.entries(NUMERIC_ADJUSTMENTS)) {
    const value = raw[key]
    if (value === undefined || value === null) {
      out[key] = PHOTO_ADJUSTMENT_DEFAULTS[key]
      continue
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(`Photo slot ${slot}: adjustment "${key}" must be a number.`)
    if (value < min || value > max) throw bad(`Photo slot ${slot}: adjustment "${key}" must be between ${min} and ${max}.`)
    out[key] = round3(value)
  }

  for (const key of BOOLEAN_ADJUSTMENTS) {
    // "invert" is the key older clients sent for "invertTones".
    const value = raw[key] !== undefined && raw[key] !== null ? raw[key] : key === 'invertTones' ? raw.invert : undefined
    if (value === undefined || value === null) {
      out[key] = PHOTO_ADJUSTMENT_DEFAULTS[key]
      continue
    }
    if (typeof value !== 'boolean') throw bad(`Photo slot ${slot}: adjustment "${key}" must be true or false.`)
    out[key] = value
  }

  if (raw.rotation === undefined || raw.rotation === null) {
    out.rotation = PHOTO_ADJUSTMENT_DEFAULTS.rotation
  } else {
    if (!VALID_ROTATIONS.has(raw.rotation)) throw bad(`Photo slot ${slot}: adjustment "rotation" must be 0, 90, 180 or 270.`)
    out.rotation = raw.rotation
  }

  if (raw.cropAspect === undefined || raw.cropAspect === null) {
    out.cropAspect = PHOTO_ADJUSTMENT_DEFAULTS.cropAspect
  } else {
    if (!VALID_CROP_ASPECTS.has(raw.cropAspect)) throw bad(`Photo slot ${slot}: adjustment "cropAspect" must be one of ${Array.from(VALID_CROP_ASPECTS).join(', ')}.`)
    out.cropAspect = raw.cropAspect
  }

  return out
}

function normalizePhotoCrop(raw, slot, width, height) {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad(`Photo slot ${slot}: crop must be an object.`)
  const crop = {}
  for (const key of ['x', 'y', 'width', 'height']) {
    const value = raw[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw bad(`Photo slot ${slot}: crop "${key}" must be a non-negative number.`)
    }
    crop[key] = Math.round(value)
  }
  if (crop.width < 1 || crop.height < 1) throw bad(`Photo slot ${slot}: crop width and height must be at least 1.`)
  if (width && crop.x + crop.width > width) throw bad(`Photo slot ${slot}: crop extends beyond the photo width.`)
  if (height && crop.y + crop.height > height) throw bad(`Photo slot ${slot}: crop extends beyond the photo height.`)
  return crop
}

function normalizePrintSettings(...sources) {
  const out = {}
  for (const raw of sources) {
    if (!raw || typeof raw !== 'object') continue
    for (const [key, allowed] of Object.entries(PRINT_ENUMS)) {
      if (raw[key] === undefined || raw[key] === null) continue
      if (!allowed.has(raw[key])) throw bad(`Print setting "${key}" must be one of ${Array.from(allowed).join(', ')}.`)
      out[key] = raw[key]
    }
    for (const [key, [min, max]] of Object.entries(PRINT_RANGES)) {
      if (raw[key] === undefined || raw[key] === null) continue
      if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key]) || raw[key] < min || raw[key] > max) {
        throw bad(`Print setting "${key}" must be a number between ${min} and ${max}.`)
      }
      out[key] = round3(raw[key])
    }
    if (raw.generatorVersion !== undefined && raw.generatorVersion !== null) {
      if (typeof raw.generatorVersion !== 'string' || !/^[A-Za-z0-9._-]{1,20}$/.test(raw.generatorVersion)) {
        throw bad('Print setting "generatorVersion" must be a short version string.')
      }
      out.generatorVersion = raw.generatorVersion
    }
  }
  return out
}

/**
 * Validates the optional browser-reported mesh check. It is recorded for the
 * admin team but is never treated as proof: the server measures the uploaded
 * STL itself (see meshTopology.js).
 */
export function validateMeshValidationInput(raw, { requiresManualReview } = {}) {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('meshValidation must be an object.')
  if (!MESH_STATUSES.has(raw.status)) {
    throw bad('meshValidation.status must be VALID, WARNING, NEEDS_REVIEW or INVALID.')
  }
  const out = { status: raw.status }
  for (const key of MESH_COUNT_KEYS) {
    const value = raw[key]
    if (!Number.isInteger(value) || value < 0 || value > MAX_MESH_COUNT) {
      throw bad(`meshValidation.${key} must be a non-negative whole number.`)
    }
    out[key] = value
  }

  const flag = raw.requiresManualReview ?? requiresManualReview
  if (flag !== undefined && flag !== null && typeof flag !== 'boolean') {
    throw bad('requiresManualReview must be true or false.')
  }
  out.requiresManualReview = flag === true

  const rawIssues = raw.issues
  if (rawIssues !== undefined && rawIssues !== null) {
    if (!Array.isArray(rawIssues)) throw bad('meshValidation.issues must be a list.')
    out.issues = rawIssues.slice(0, MAX_MESH_ISSUES).map((issue, index) => {
      if (typeof issue === 'string') return issue.slice(0, 300)
      if (!issue || typeof issue !== 'object' || Array.isArray(issue)) {
        throw bad(`meshValidation.issues[${index}] must be text or an object.`)
      }
      const clean = {}
      for (const key of ['code', 'severity', 'message']) {
        if (typeof issue[key] === 'string') clean[key] = issue[key].slice(0, 300)
      }
      if (Number.isInteger(issue.count) && issue.count >= 0 && issue.count <= MAX_MESH_COUNT) clean.count = issue.count
      return clean
    })
  }
  out.source = 'client-reported'
  return out
}

/**
 * The number of photos actually incorporated into the generated model drives
 * the extra-photo fee. The server cannot read photos out of a mesh, so it
 * derives the count from what it can check: per-photo "modelled" flags and the
 * declared photoCount must agree, fit the template and the uploaded slots, and
 * the stored flags are the single source for pricing. Unused photos are kept
 * for information only and are never charged.
 */
function resolveModelledPhotos(cleanPhotos, rawPhotos, declaredCount, templateMeta) {
  const flagged = rawPhotos.map((p) => p.modelled)
  const usesFlags = flagged.some((f) => f !== undefined && f !== null)
  if (usesFlags && flagged.some((f) => f !== undefined && f !== null && typeof f !== 'boolean')) {
    throw bad('Each photo "modelled" flag must be true or false.')
  }

  if (declaredCount !== undefined && declaredCount !== null) {
    if (!Number.isInteger(declaredCount) || declaredCount < 1 || declaredCount > MAX_PHOTO_SLOTS) {
      throw bad('photoCount must be a whole number of at least 1.')
    }
  }

  let modelledSlots
  if (usesFlags) {
    modelledSlots = new Set(cleanPhotos.filter((_, i) => flagged[i] === true).map((p) => p.slotIndex))
    if (declaredCount !== undefined && declaredCount !== null && declaredCount !== modelledSlots.size) {
      throw bad(
        `photoCount (${declaredCount}) does not match the number of photos marked as modelled (${modelledSlots.size}).`
      )
    }
  } else {
    const wanted = declaredCount ?? 1
    const ordered = [...cleanPhotos].sort((a, b) => a.slotIndex - b.slotIndex)
    modelledSlots = new Set(ordered.slice(0, wanted).map((p) => p.slotIndex))
    if (wanted > cleanPhotos.length) {
      throw bad(`photoCount (${wanted}) is larger than the number of uploaded photos (${cleanPhotos.length}).`)
    }
  }

  if (modelledSlots.size < 1) throw bad('At least one photo must be incorporated into the lamp model.')
  if (modelledSlots.size > templateMeta.photoCount) {
    throw bad(`Template "${templateMeta.id}" can incorporate at most ${templateMeta.photoCount} photo(s).`)
  }
  return modelledSlots
}

export function validateLithophaneDesignInput(input, { userId } = {}) {
  if (!input || typeof input !== 'object') {
    throw bad('Input body must be an object.')
  }

  // 1. Title validation
  const rawTitle = typeof input.title === 'string' ? input.title.trim() : ''
  const title = (rawTitle || 'Lithophane Photo Lamp').slice(0, 100)

  // 2. Template archetype validation
  const templateId = String(input.templateId || '').trim().toLowerCase()
  if (!VALID_TEMPLATE_IDS.has(templateId)) {
    throw bad(`Invalid templateId "${templateId}". Supported: ${Array.from(VALID_TEMPLATE_IDS).join(', ')}`)
  }
  const templateMeta = TEMPLATE_MAP.get(templateId)
  const isLamp = templateMeta.family === 'lamp-creator'

  // 3. Photo keys validation
  const rawPhotos = Array.isArray(input.photoKeys)
    ? input.photoKeys
    : Array.isArray(input.photos)
    ? input.photos
    : []
  if (rawPhotos.length === 0 && !isLamp) {
    throw bad('At least one uploaded photo is required for the Lithophane Photo Lamp.')
  }
  if (rawPhotos.length > templateMeta.photoCount) {
    throw bad(`Template "${templateId}" supports at most ${templateMeta.photoCount} photo(s).`)
  }

  const seenSlots = new Set()
  const cleanPhotoKeys = rawPhotos.map((p, idx) => {
    if (!p || typeof p !== 'object') throw bad(`Invalid photo at index ${idx}.`)
    const photoKey = String(p.photoKey || '').trim()
    if (!photoKey || !photoKey.startsWith('photo-lamp-photos/')) {
      throw bad(`Invalid or missing storage photoKey for photo slot ${idx}.`)
    }
    // A customer may only reference photos they uploaded themselves.
    if (userId && !photoKey.startsWith(`photo-lamp-photos/${userId}/`)) {
      throw bad(`Photo slot ${idx} does not belong to your account.`)
    }
    const sha256 = typeof p.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(p.sha256) ? p.sha256.toLowerCase() : null
    const slotIndex = Number.isInteger(p.slotIndex) && p.slotIndex >= 0 ? p.slotIndex : idx
    if (slotIndex >= templateMeta.photoCount) {
      throw bad(`Photo slot ${slotIndex} is out of range for template "${templateId}" (${templateMeta.photoCount} slot(s)).`)
    }
    if (seenSlots.has(slotIndex)) throw bad(`Photo slot ${slotIndex} was sent more than once.`)
    seenSlots.add(slotIndex)

    const width = Number.isInteger(p.width) && p.width > 0 ? p.width : undefined
    const height = Number.isInteger(p.height) && p.height > 0 ? p.height : undefined
    const aspectRatio =
      typeof p.aspectRatio === 'number' && Number.isFinite(p.aspectRatio) && p.aspectRatio > 0.05 && p.aspectRatio < 20
        ? Math.round(p.aspectRatio * 10000) / 10000
        : undefined
    return {
      slotIndex,
      photoKey,
      sha256,
      width,
      height,
      ...(aspectRatio !== undefined ? { aspectRatio } : {}),
      crop: normalizePhotoCrop(p.crop, slotIndex, width, height),
      adjustments: normalizePhotoAdjustments(p.adjustments, slotIndex),
    }
  })

  // 4. Design Configuration validation
  const cfg = input.designConfig && typeof input.designConfig === 'object' ? input.designConfig : {}
  const dims = cfg.dimensions && typeof cfg.dimensions === 'object' ? cfg.dimensions : {}

  // Lamp creator designs carry their real, already range-checked values in lamp.params; the legacy
  // clamps below would silently change them, so they are not applied to those designs.
  const lamp = isLamp ? normalizeLampBlock(cfg.lamp ?? input.lamp, templateMeta) : null
  const lp = lamp?.params ?? {}
  const heightMm = isLamp
    ? Number(lp.heightMm) || Number(dims.heightMm) || templateMeta.defaultDimensions.heightMm || 100
    : Math.max(50, Math.min(300, Number(dims.heightMm) || templateMeta.defaultDimensions.heightMm || 120))
  const diameterMm = isLamp
    ? Number(lp.diameterMm) || undefined
    : dims.diameterMm ? Math.max(40, Math.min(250, Number(dims.diameterMm))) : undefined
  const widthMm = isLamp
    ? Number(lp.widthMm) || undefined
    : dims.widthMm ? Math.max(40, Math.min(250, Number(dims.widthMm))) : undefined
  const depthMm = dims.depthMm ? Math.max(2, Math.min(100, Number(dims.depthMm))) : undefined
  const minThicknessMm = isLamp
    ? Number(lp.minThicknessMm) || 0.8
    : Math.max(0.6, Math.min(2.0, Number(dims.minThicknessMm) || 0.8))
  const maxThicknessMm = isLamp
    ? Number(lp.maxThicknessMm) || 3.2
    : Math.max(minThicknessMm + 0.4, Math.min(5.0, Number(dims.maxThicknessMm) || 3.2))

  const cleanDimensions = {
    heightMm,
    minThicknessMm,
    maxThicknessMm,
    ...(diameterMm !== undefined ? { diameterMm } : {}),
    ...(widthMm !== undefined ? { widthMm } : {}),
    ...(depthMm !== undefined ? { depthMm } : {}),
    ...(dims.arcAngleDeg ? { arcAngleDeg: Math.max(30, Math.min(360, Number(dims.arcAngleDeg))) } : {}),
  }

  // Base options
  const baseCfg = cfg.base && typeof cfg.base === 'object' ? cfg.base : {}
  const baseType = VALID_BASE_TYPES.has(baseCfg.type) ? baseCfg.type : 'printed'
  const fitToleranceMm = Math.max(0.2, Math.min(1.2, Number(baseCfg.fitToleranceMm) || 0.4))
  const cleanBase = {
    type: baseType,
    fitToleranceMm,
    profile: typeof baseCfg.profile === 'string' ? baseCfg.profile.slice(0, 30) : 'default',
  }

  // Lighting options
  const lightingCfg = cfg.lighting && typeof cfg.lighting === 'object' ? cfg.lighting : {}
  const puckType = VALID_PUCK_TYPES.has(lightingCfg.puckType) ? lightingCfg.puckType : 'warm_white'
  const cleanLighting = { puckType }

  // Personalization options
  const persCfg = cfg.personalization && typeof cfg.personalization === 'object' ? cfg.personalization : {}
  const engravedText = typeof persCfg.engravedText === 'string' ? persCfg.engravedText.trim().slice(0, 100) : ''
  const font = typeof persCfg.font === 'string' ? persCfg.font.trim().slice(0, 50) : 'Cinzel'
  const cleanPersonalization = engravedText ? { engravedText, font } : {}

  // Packaging options
  const pkgCfg = cfg.packaging && typeof cfg.packaging === 'object' ? cfg.packaging : {}
  const cleanPackaging = {
    premiumGiftBox: Boolean(pkgCfg.premiumGiftBox),
  }

  // Resolution and print settings change the generated mesh, so they are part
  // of the design's identity. Browsers send them as top-level printSettings.
  const cleanPrint = normalizePrintSettings(input.printSettings, cfg.print)

  // Photos incorporated into the model (priced) versus merely uploaded.
  // A lamp creator design is built from one photo that never leaves the browser: it is always one
  // modelled photo (no extra-photo fee) and nothing is uploaded.
  const modelledSlots = isLamp
    ? new Set([0])
    : resolveModelledPhotos(cleanPhotoKeys, rawPhotos, input.photoCount ?? cfg.photoCount, templateMeta)
  const markedPhotoKeys = cleanPhotoKeys.map((p) => ({ ...p, modelled: modelledSlots.has(p.slotIndex) }))

  const canonicalConfig = {
    dimensions: cleanDimensions,
    base: cleanBase,
    lighting: cleanLighting,
    ...(Object.keys(cleanPersonalization).length > 0 ? { personalization: cleanPersonalization } : {}),
    packaging: cleanPackaging,
    ...(Object.keys(cleanPrint).length > 0 ? { print: cleanPrint } : {}),
    modelledPhotoCount: modelledSlots.size,
    uploadedPhotoCount: markedPhotoKeys.length,
    ...(lamp ? { lamp } : {}),
  }

  // 5. Deterministic paramsHash (meshValidation is a derived report, not identity)
  const canonicalPayload = JSON.stringify({
    templateId,
    photos: markedPhotoKeys.map((p) => ({
      slot: p.slotIndex,
      key: p.photoKey,
      sha: p.sha256,
      crop: p.crop,
      adj: p.adjustments,
      mod: p.modelled,
    })),
    config: canonicalConfig,
  })
  const paramsHash = sha256Hex(canonicalPayload)

  const meshValidation = validateMeshValidationInput(input.meshValidation ?? cfg.meshValidation, {
    requiresManualReview: input.requiresManualReview,
  })

  return {
    title,
    templateId,
    photoKeys: markedPhotoKeys,
    designConfig: canonicalConfig,
    meshValidation,
    paramsHash,
  }
}
